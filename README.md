[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Loireweast/diff-speed-01-run-20261126-entry/rank.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Loireweast/diff-speed-01-run-20261126-entry/reward.svg)](https://make.fun/c/diff-speed-01-run-20261126)

# Same Patch, Less Clock — a faster makefun-diff

A faster drop-in for makefun-diff 1.0.0, the house baseline of the
[diff-speed-01-run-20261126](https://make.fun/c/diff-speed-01-run-20261126) bounty.
It returns exactly makefun-diff's patch for every input — same lines, same hunks,
same bytes — and does it with less CPU time.

## How it works

- **Faithful port, then speed.** The edit script is Myers's greedy search with
  make.fun's own rules: the common prefix, then the common suffix, then the
  search from the first lines, keeping on each diagonal the path reaching
  furthest into the old text, the deletion winning when a deletion and an
  insertion reach the same point, no edge-diagonal pruning, every run of equal
  lines followed as far as it goes. The patch is built the same way: 3 kept
  lines of context, hunks merged at most 6 kept lines apart, `%` after a
  final line with no newline.
- **Lines interned to integers.** Each distinct line gets one integer id, so the
  search compares ints instead of strings — the same answers, far fewer cycles.
- **Flat typed-array search.** The furthest-x values live in `Int32Array`s, one
  per search depth, instead of the reference's per-step path objects, and the
  backtrack walks that history to rebuild the exact same edit script.

## Files

- `solve.js` — the entry: `run(input)` returns makefun-diff's patch of
  `{ old, new }` as one string. Dependency-free ES module.
- `main.ts` — the driver the harness runs: reads `/input/cases.json`, answers
  each case with `run`, writes `/output/answers.json`.

## Verified

- Practice set: 4/4 cases byte-identical to makefun-diff 1.0.0, and ~3x the
  speed of the house baseline on the same machine.
- 400 randomized small cases and 30 large cases (2k–5k lines, up to 20%
  mutation) all byte-identical to the reference, including empty texts,
  identical texts, missing trailing newlines, and `\r` inside lines.

## License

MIT. See [LICENSE](LICENSE).
