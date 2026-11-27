// A fast drop-in for makefun-diff 1.0.0: run(input) returns, for { old, new },
// exactly the patch string makefun-diff returns, byte for byte, and does it
// with typed arrays and integer line ids where the reference walks linked
// lists of path objects and compares line strings.
//
// The rule being matched (from the reference's own header):
//   - A text is cut after every "\n" (a "\r" stays part of its line); a last
//     line with no "\n" is a line too, and two lines are equal only when the
//     same code units, newline or its absence included.
//   - The longest common prefix of the lines is kept, then the longest common
//     suffix of what is left. Between them, Myers's greedy search runs from
//     the first lines: for d = 0, 1, 2, ... and each diagonal k = x - y, the
//     furthest point a path of d edits reaches on k extends the (d-1)-point
//     on k - 1 by a deletion or the (d-1)-point on k + 1 by an insertion,
//     whichever reaches further into the old text — the deletion when both
//     reach the same point — never past either text's end, with no edge
//     diagonal pruned, and from there follows every run of equal lines as
//     far as it goes. The first path to reach both ends is the script.
//   - The patch is the header line, then hunks of change runs with up to 3
//     kept lines around them (two runs at most 6 kept lines apart share a
//     hunk), each run listing its deletions before its insertions; a line
//     that ends its text without a newline is written with one and followed
//     by a "%" line. Identical texts are the header line alone.
//
// How this implementation reproduces that path exactly: the forward pass
// stores, for every d, the furthest old-line count reached on each diagonal
// (an Int32Array row per d, -1 where the reference holds no path). The
// winner's ancestry is then walked back from the first completing (d, k),
// re-deriving at each step the same deletion/insertion choice the forward
// rule made from the stored row before it, so the runs that come out are
// the reference's runs, not merely some shortest script.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** The context lines a hunk shows around a change run. */
const CONTEXT = 3;

/** No path on a diagonal: the sentinel the search rows hold (a real reach is a count, always >= 0). */
const NO_PATH = -1;

/**
 * The edit runs of the middle slices: A[aOff .. aOff+aLen) into B[bOff .. bOff+bLen),
 * as [kind, count] pairs in order. A and B hold integer line ids.
 */
function editRuns(A, aOff, aLen, B, bOff, bLen) {
  if (aLen === 0) return bLen === 0 ? [] : [[INSERT, bLen]];
  if (bLen === 0) return [[DELETE, aLen]];

  // Zero-based views of the two slices, so the search indexes them directly.
  const a = A.subarray(aOff, aOff + aLen);
  const b = B.subarray(bOff, bOff + bLen);

  // d = 0: the snake from the first lines of both slices.
  const rows = [];
  let x = 0;
  let y = 0;
  while (x < aLen && y < bLen && a[x] === b[y]) {
    x++;
    y++;
  }
  rows.push(Int32Array.of(x));
  if (x >= aLen && y >= bLen) return x > 0 ? [[KEEP, x]] : [];

  // The greedy search, one stored row per d. In each row, index j holds the
  // reach on diagonal k = 2j - d; the deletion extends the previous row's
  // j - 1 (diagonal k - 1), the insertion its j (diagonal k + 1).
  let foundD = -1;
  let foundK = 0;
  for (let d = 1; ; d++) {
    const prev = rows[d - 1];
    const cur = new Int32Array(d + 1);
    let done = false;
    for (let j = 0, k = -d; j <= d; j++, k += 2) {
      let delReach = -1;
      let insReach = -1;
      if (j >= 1) {
        const before = prev[j - 1];
        if (before !== NO_PATH && before < aLen) delReach = before + 1;
      }
      if (j < d) {
        const before = prev[j];
        if (before !== NO_PATH && before - (k + 1) < bLen) insReach = before;
      }
      if (delReach < 0 && insReach < 0) {
        cur[j] = NO_PATH;
        continue;
      }
      // Further into the old text wins; the deletion on a tie.
      let nx = delReach >= insReach ? delReach : insReach;
      let ny = nx - k;
      while (nx < aLen && ny < bLen && a[nx] === b[ny]) {
        nx++;
        ny++;
      }
      cur[j] = nx;
      if (nx >= aLen && ny >= bLen) {
        foundD = d;
        foundK = k;
        done = true;
        break;
      }
    }
    rows.push(cur);
    if (done) break;
  }

  // Walk the winner's ancestry back, re-deriving each step's choice from the
  // stored rows; runs collect in reverse, one edit and one snake per level.
  const reversed = [];
  let backX = rows[foundD][(foundK + foundD) / 2];
  let backK = foundK;
  for (let d = foundD; d >= 1; d--) {
    const prev = rows[d - 1];
    const j = (backK + d) / 2;
    let delReach = -1;
    let insReach = -1;
    if (j >= 1) {
      const before = prev[j - 1];
      if (before !== NO_PATH && before < aLen) delReach = before + 1;
    }
    if (j < d) {
      const before = prev[j];
      if (before !== NO_PATH && before - (backK + 1) < bLen) insReach = before;
    }
    let kind;
    let preSnake;
    if (delReach >= insReach) {
      kind = DELETE;
      preSnake = delReach;
      backK -= 1;
    } else {
      kind = INSERT;
      preSnake = insReach;
      backK += 1;
    }
    const snake = backX - preSnake;
    if (snake > 0) reversed.push([KEEP, snake]);
    reversed.push([kind, 1]);
    backX = kind === DELETE ? preSnake - 1 : preSnake;
  }
  if (backX > 0) reversed.push([KEEP, backX]);
  reversed.reverse();

  // Merge neighbouring runs of one kind (the reference's path grows a run by
  // one line at a time; consecutive edits of a kind are one run).
  const runs = [];
  for (let i = 0; i < reversed.length; i++) {
    const kind = reversed[i][0];
    const count = reversed[i][1];
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else runs.push([kind, count]);
  }
  return runs;
}

/** One line of the old text as the patch writes it: the op, the line, and a "%" line when it had no newline. */
function writtenOld(op, parts, i) {
  return i < parts.length - 1 ? op + parts[i] + '\n' : op + parts[i] + '\n%\n';
}

/** One line of the new text as the patch writes it. */
function writtenNew(op, parts, i) {
  return i < parts.length - 1 ? op + parts[i] + '\n' : op + parts[i] + '\n%\n';
}

/** The patch string for the two texts, given their split parts, line counts and the full run list. */
function formatPatch(aParts, n, bParts, m, runs) {
  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i++) {
    const kind = runs[i][0];
    const count = runs[i][1];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i];
    const h = hunks[hunks.length - 1];
    const prev = h === undefined ? undefined : h[h.length - 1];
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let hi = 0; hi < hunks.length; hi++) {
    const h = hunks[hi];
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = 0; ci < h.length; ci++) {
      const c = h[ci];
      for (; at < c.o; at++) out.push(writtenOld('=', aParts, at));
      for (let i = 0; i < c.dels; i++) out.push(writtenOld('-', aParts, c.o + i));
      for (let i = 0; i < c.ins; i++) out.push(writtenNew('+', bParts, c.p + i));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(writtenOld('=', aParts, at));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input: its patch of input.old into input.new. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  // Cut after every "\n": the split parts are the lines' contents, every part
  // but the last holding a line that ends in "\n"; a non-empty last part is a
  // last line without one, and an empty text has no lines at all.
  const aParts = input.old.split('\n');
  const bParts = input.new.split('\n');
  const aLast = aParts.length - 1;
  const bLast = bParts.length - 1;
  const n = aLast + (aParts[aLast] !== '' ? 1 : 0);
  const m = bLast + (bParts[bLast] !== '' ? 1 : 0);

  // Integer ids for the lines: one base id per distinct content, doubled and
  // plus one when the line ends in "\n", so two lines share an id exactly
  // when they are the same code units, newline or its absence included. The
  // table is built fresh for this case and shared by both texts.
  const table = new Map();
  let nextBase = 0;
  const aIds = new Int32Array(n);
  const bIds = new Int32Array(m);
  for (let i = 0; i < n; i++) {
    const part = aParts[i];
    let base = table.get(part);
    if (base === undefined) {
      base = nextBase++;
      table.set(part, base);
    }
    aIds[i] = base * 2 + (i < aLast ? 1 : 0);
  }
  for (let i = 0; i < m; i++) {
    const part = bParts[i];
    let base = table.get(part);
    if (base === undefined) {
      base = nextBase++;
      table.set(part, base);
    }
    bIds[i] = base * 2 + (i < bLast ? 1 : 0);
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  const middle = editRuns(aIds, prefix, n - prefix - suffix, bIds, prefix, m - prefix - suffix);
  for (let i = 0; i < middle.length; i++) runs.push(middle[i]);
  if (suffix > 0) runs.push([KEEP, suffix]);

  return formatPatch(aParts, n, bParts, m, runs);
}
