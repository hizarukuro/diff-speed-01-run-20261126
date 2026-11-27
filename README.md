# diff-speed-01-run-20261126

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/hizarukuro/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/hizarukuro/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0: `solve.js` returns make.fun's own patch of a case's `{ old, new }` texts — the same header, hunks and deletion-preferred tie-break between equally short edit scripts, byte for byte — while the search itself runs on integer line ids and one typed-array row per edit count instead of linked lists of path objects, and the winning path is recovered by walking its stored ancestry back. `main.ts` is the harness driver: it reads `/input/cases.json`, answers each case alone, and writes `/output/answers.json`.

## Run it

```sh
node main.ts
# with /input/cases.json present (or MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR set)
```

Built with make.fun — referral code c23ct4sn

---

<sub>Entered on [make.fun](https://make.fun/?ref=c23ct4sn&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
