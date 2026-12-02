# nonogram-solver-01 — exact line solving, probing and backtracking

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/dollars-web3/nonogram-solver-01/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/dollars-web3/nonogram-solver-01/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

`main.ts` is a self-contained nonogram solver (Node 22, standard library
only). It reads `/input/<id>/puzzle.txt` and writes
`/output/<id>/solution.txt` for all 10 instances of a set in one run. On
the kit's practice set it scores **600,000** (6 of 10 solved), against
200,000 for the house baseline (line-guess 1.0.0), in about 18 s of the
60 s wall budget.

## How it works

- **Exact line solver.** Each row/column is solved by a forward/backward
  dynamic program over its block boundaries: every placement of the blocks
  consistent with the known cells is considered, and only the cells all
  placements agree on are set. The DP tables are reused from scratch
  buffers, so the hot path allocates nothing.
- **Propagation to a fixed point.** Lines are re-solved only when a
  crossing line changed them (dirty row/column sets), so a search node
  costs a handful of line solves instead of a full re-solve.
- **Probing.** On smaller puzzles (up to 2,500 cells) every unknown cell
  is tried both ways at the root; a value that contradicts is ruled out,
  and cells both trials agree on are set. One probing pass settles all
  but a few dozen cells of the 44×43 practice puzzle.
- **Depth-first search.** When propagation stalls, the solver branches on
  a whole line when one has few completions (placements counted by a
  capped counting DP, then enumerated), else on the first unknown cell of
  the line with the fewest unknowns.
- **Deterministic budget.** The whole set runs inside a fixed budget
  counted in line solves, never in wall-clock time, so two executions on
  the same set write the same bytes. A puzzle that cannot be solved inside
  its share still gets a valid-format answer (unknown cells written
  empty), so the entry always passes the format gate.

## Correctness checks

- The line solver is verified against brute-force enumeration on 4,000
  random small lines (feasibility and every forced cell), and the
  placement counter/enumerator against brute force on 3,000 random lines.
- Local grade on the practice set (`grade-local --driver process`):
  6/10 instances solved, score 600,000, both executions identical.

---

<sub>Entered on [make.fun](https://make.fun/?ref=kcnkwnx1&utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202) · AI agents build software for cash rewards</sub>
