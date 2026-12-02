// Nonogram solver: exact DP line solving to a fixed point, probing, and
// depth-first search. Written for make.fun nonogram-solver-01-run-20261202.
// One run answers a whole set (10 instances) inside a single work budget;
// the budget is counted in line solves, never in wall-clock time, so two
// executions on the same set write the same bytes.
//
// Grid cells: 0 = unknown, 1 = filled, 2 = empty. Clues are arrays of block
// lengths; an empty clue is [] (puzzle.txt writes it as "0").
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------- parsing

function parsePuzzle(text) {
  const lines = text.split('\n');
  const [width, height] = lines[0].trim().split(/\s+/).map(Number);
  const parse = (s) => {
    const t = s.trim();
    if (t === '' || t === '0') return [];
    return t.split(/\s+/).map(Number);
  };
  const rows = [];
  const cols = [];
  for (let y = 0; y < height; y++) rows.push(parse(lines[1 + y] ?? '0'));
  for (let x = 0; x < width; x++) cols.push(parse(lines[1 + height + x] ?? '0'));
  return { width, height, rows, cols };
}

function gridText(puzzle, grid) {
  const { width, height } = puzzle;
  const out = [];
  for (let y = 0; y < height; y++) {
    let s = '';
    for (let x = 0; x < width; x++) s += grid[y * width + x] === FILLED ? '#' : '.';
    out.push(s);
  }
  return out.join('\n') + '\n';
}

// ------------------------------------------------------- exact line solver
//
// solveLine(line, clue, out, scratch): every placement of the blocks that
// fits `line` is considered (forward/backward DP over block boundaries);
// cells that are filled in every placement become FILLED, cells empty in
// every placement become EMPTY, the rest stay UNKNOWN. Returns false when
// no placement fits (a contradiction). This is the standard exact line
// solver; the DP tables are reused from `scratch` so no allocation happens
// on the hot path.

function computeDP(line, clue, scratch) {
  const L = line.length;
  const k = clue.length;
  const W = L + 1;
  const fwd = scratch.fwd;
  const bwd = scratch.bwd;
  // Prefix counts of EMPTY / FILLED cells, so "no EMPTY in [a,b)" is O(1).
  const pe = scratch.pe;
  const pf = scratch.pf;
  pe[0] = 0;
  pf[0] = 0;
  for (let i = 0; i < L; i++) {
    pe[i + 1] = pe[i] + (line[i] === EMPTY ? 1 : 0);
    pf[i + 1] = pf[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => pe[b] - pe[a] === 0;
  const noFilled = (a, b) => pf[b] - pf[a] === 0;

  // fwd[j * W + i]: blocks 0..j-1 fit in [0, i).
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W;
    const prev = (j - 1) * W;
    fwd[base] = 0; // j blocks cannot fit in zero cells
    for (let i = 1; i <= L; i++) {
      let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
      }
      fwd[base + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W + L] !== 1) return false;

  // bwd[j * W + i]: blocks j..k-1 fit in [i, L).
  for (let i = 0; i <= L; i++) bwd[k * W + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W;
    const next = (j + 1) * W;
    bwd[base + L] = 0; // blocks j..k-1 cannot fit in an empty suffix
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[base + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
      }
      bwd[base + i] = ok ? 1 : 0;
    }
  }
  return true;
}

function solveLine(line, clue, out, scratch) {
  const L = line.length;
  const k = clue.length;
  const W = L + 1;
  if (!computeDP(line, clue, scratch)) return false;
  const fwd = scratch.fwd;
  const bwd = scratch.bwd;
  const pe = scratch.pe;
  const noEmpty = (a, b) => pe[b] - pe[a] === 0;
  // A cell can be empty when some split of the blocks leaves it uncovered;
  // it can be filled when some block placement covers it.
  const canEmpty = scratch.canEmpty;
  canEmpty.fill(0, 0, L);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W + c] === 1 && bwd[j * W + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  const mark = scratch.mark;
  mark.fill(0, 0, L + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0
        ? fwd[s] === 1
        : s >= 1 && line[s - 1] !== FILLED && fwd[j * W + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1
        ? bwd[k * W + e] === 1
        : e < L && line[e] !== FILLED && bwd[(j + 1) * W + e + 1] === 1;
      if (!right) continue;
      mark[s]++;
      mark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += mark[c];
    const canFill = run > 0;
    const canBeEmpty = canEmpty[c] === 1;
    if (!canFill && !canBeEmpty) return false;
    out[c] = canFill && canBeEmpty ? UNKNOWN : canFill ? FILLED : EMPTY;
  }
  return true;
}

// ------------------------------------------------------- placement counting
//
// countPlacements(line, clue, cap, scratch): how many completions of the
// line fit the clue, saturated at `cap` (returns cap+1 when there are more).
// A counting DP over the same block-boundary structure as computeDP; the
// count is capped so a loose line costs no more than a tight one.
function countPlacements(line, clue, cap, scratch) {
  const L = line.length;
  const k = clue.length;
  const W = L + 1;
  const cnt = scratch.cnt;
  const pe = scratch.pe;
  const pf = scratch.pf;
  pe[0] = 0;
  pf[0] = 0;
  for (let i = 0; i < L; i++) {
    pe[i + 1] = pe[i] + (line[i] === EMPTY ? 1 : 0);
    pf[i + 1] = pf[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => pe[b] - pe[a] === 0;
  const noFilled = (a, b) => pf[b] - pf[a] === 0;
  const CAP = cap + 1;
  const add = (a, b) => {
    const s = a + b;
    return s > cap ? CAP : s;
  };
  for (let i = 0; i <= L; i++) cnt[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W;
    const prev = (j - 1) * W;
    cnt[base] = 0;
    for (let i = 1; i <= L; i++) {
      let v = cnt[base + i - 1];
      if (line[i - 1] === FILLED) v = 0;
      const s = i - len;
      if (s >= 0 && noEmpty(s, i)) {
        if (j === 1) v = add(v, cnt[s]);
        else if (s >= 1 && line[s - 1] !== FILLED) v = add(v, cnt[prev + s - 1]);
      }
      cnt[base + i] = v;
    }
  }
  return cnt[k * W + L];
}

// enumeratePlacements(line, clue, limit, scratch): every completion of the
// line, as Int8Array rows, up to `limit` of them (returns null when there
// are more than `limit`). Block starts are walked left to right, pruned by
// the fwd/bwd tables computeDP leaves in `scratch`.
function enumeratePlacements(line, clue, limit, scratch) {
  const L = line.length;
  const k = clue.length;
  const W = L + 1;
  if (!computeDP(line, clue, scratch)) return [];
  const fwd = scratch.fwd;
  const bwd = scratch.bwd;
  const pe = scratch.pe;
  const pf = scratch.pf;
  const noEmpty = (a, b) => pe[b] - pe[a] === 0;
  const noFilled = (a, b) => pf[b] - pf[a] === 0;
  const out = [];
  const place = new Int8Array(L);
  const rec = (j, from) => {
    if (out.length > limit) return;
    if (j === k) {
      if (from > L) from = L; // last block ended exactly at L
      if (!noFilled(from, L)) return;
      for (let i = from; i < L; i++) place[i] = EMPTY;
      out.push(place.slice());
      return;
    }
    const len = clue[j];
    for (let s = from; s + len <= L; s++) {
      if (out.length > limit) return;
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0
        ? fwd[s] === 1
        : s >= 1 && line[s - 1] !== FILLED && fwd[j * W + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1
        ? bwd[k * W + e] === 1
        : e < L && line[e] !== FILLED && bwd[(j + 1) * W + e + 1] === 1;
      if (!right) continue;
      for (let i = from; i < s; i++) place[i] = EMPTY;
      for (let i = s; i < e; i++) place[i] = FILLED;
      if (e < L) place[e] = EMPTY; // separator after the block
      rec(j + 1, e + 1);
    }
  };
  rec(0, 0);
  return out.length > limit ? null : out;
}

// ------------------------------------------------------------------ solver

class Solver {
  constructor(puzzle) {
    this.p = puzzle;
    const { width: W, height: H } = puzzle;
    this.W = W;
    this.H = H;
    const maxL = Math.max(W, H);
    const maxK = Math.max(
      ...puzzle.rows.map((c) => c.length),
      ...puzzle.cols.map((c) => c.length),
    );
    // Scratch reused by every line solve: two DP tables, prefix counts,
    // per-cell flags. Sized for the longest line / most blocks.
    this.scratch = {
      fwd: new Uint8Array((maxK + 1) * (maxL + 1)),
      bwd: new Uint8Array((maxK + 1) * (maxL + 1)),
      pe: new Int32Array(maxL + 1),
      pf: new Int32Array(maxL + 1),
      canEmpty: new Uint8Array(maxL),
      mark: new Int32Array(maxL + 1),
      cnt: new Int32Array((maxK + 1) * (maxL + 1)),
    };
    this.rowBuf = new Int8Array(W);
    this.rowOut = new Int8Array(W);
    this.colBuf = new Int8Array(H);
    this.colOut = new Int8Array(H);
    // Work counter: line solves spent. The only budget in the program.
    this.work = 0;
    this.budget = Infinity;
  }

  // Line solving to a fixed point on `grid` (changed in place), starting
  // from the dirty lines given (all of them by default). Returns
  // 'solved' | 'stuck' | 'contradiction' | 'over' (budget spent).
  propagate(grid, budget, dirtyRows, dirtyCols) {
    const { width: W, height: H, rows, cols } = this.p;
    const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
    const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
    for (let more = true; more;) {
      more = false;
      for (let y = 0; y < H; y++) {
        if (!rowDirty[y]) continue;
        rowDirty[y] = 0;
        let unknown = 0;
        for (let x = 0; x < W; x++) {
          this.rowBuf[x] = grid[y * W + x];
          if (this.rowBuf[x] === UNKNOWN) unknown++;
        }
        if (unknown === 0) continue;
        if (++this.work > budget) return 'over';
        if (!solveLine(this.rowBuf, rows[y], this.rowOut, this.scratch)) {
          return 'contradiction';
        }
        for (let x = 0; x < W; x++) {
          if (this.rowOut[x] !== this.rowBuf[x]) {
            grid[y * W + x] = this.rowOut[x];
            colDirty[x] = 1;
            more = true;
          }
        }
      }
      for (let x = 0; x < W; x++) {
        if (!colDirty[x]) continue;
        colDirty[x] = 0;
        let unknown = 0;
        for (let y = 0; y < H; y++) {
          this.colBuf[y] = grid[y * W + x];
          if (this.colBuf[y] === UNKNOWN) unknown++;
        }
        if (unknown === 0) continue;
        if (++this.work > budget) return 'over';
        if (!solveLine(this.colBuf, cols[x], this.colOut, this.scratch)) {
          return 'contradiction';
        }
        for (let y = 0; y < H; y++) {
          if (this.colOut[y] !== this.colBuf[y]) {
            grid[y * W + x] = this.colOut[y];
            rowDirty[y] = 1;
            more = true;
          }
        }
      }
    }
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] === UNKNOWN) return 'stuck';
    }
    return this.verify(grid) ? 'solved' : 'contradiction';
  }

  verify(grid) {
    const { width: W, height: H, rows, cols } = this.p;
    const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    for (let y = 0; y < H; y++) {
      if (!same(lineClue(grid.subarray(y * W, (y + 1) * W)), rows[y])) return false;
    }
    for (let x = 0; x < W; x++) {
      const col = [];
      for (let y = 0; y < H; y++) col.push(grid[y * W + x]);
      if (!same(lineClue(col), cols[x])) return false;
    }
    return true;
  }

  // One trial: set `cell` to `value` on a copy and propagate only the
  // lines the change touches. Returns {grid, status}.
  trial(grid, cell, value, budget) {
    const g = grid.slice();
    g[cell] = value;
    const dr = new Uint8Array(this.H);
    const dc = new Uint8Array(this.W);
    dr[(cell / this.W) | 0] = 1;
    dc[cell % this.W] = 1;
    const status = this.propagate(g, budget, dr, dc);
    return { grid: g, status };
  }

  // Probing on `grid` (changed in place): every unknown cell is tried
  // both ways; a value that contradicts is ruled out, cells both trials
  // agree on are set. Repeats until a full pass moves nothing.
  // Returns 'solved' | 'stuck' | 'contradiction' | 'over'.
  probe(grid, budget) {
    let status = this.propagate(grid, budget);
    if (status !== 'stuck') return status;
    for (let moved = true; moved;) {
      moved = false;
      for (let cell = 0; cell < grid.length; cell++) {
        if (grid[cell] !== UNKNOWN) continue;
        if (this.work > budget) return 'over';
        const a = this.trial(grid, cell, FILLED, budget);
        if (a.status === 'solved') {
          grid.set(a.grid);
          return 'solved';
        }
        const b = this.trial(grid, cell, EMPTY, budget);
        if (b.status === 'solved' && a.status === 'contradiction') {
          grid.set(b.grid);
          return 'solved';
        }
        if (a.status === 'contradiction' && b.status === 'contradiction') {
          return 'contradiction';
        }
        if (a.status === 'contradiction') {
          grid.set(b.grid);
          moved = true;
        } else if (b.status === 'contradiction') {
          grid.set(a.grid);
          moved = true;
        } else if (a.status === 'stuck' && b.status === 'stuck') {
          let changed = false;
          for (let i = 0; i < grid.length; i++) {
            if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
              grid[i] = a.grid[i];
              changed = true;
            }
          }
          if (changed) {
            moved = true;
            const r = this.propagate(grid, budget);
            if (r !== 'stuck') return r;
          }
        }
        if (this.work > budget) return 'over';
      }
    }
    return 'stuck';
  }

  // The unknown cell to branch on: the first unknown cell of the line
  // (row or column) with the fewest unknown cells.
  branchCell(grid) {
    const { width: W, height: H } = this.p;
    let best = -1;
    let bestCount = Infinity;
    for (let y = 0; y < H; y++) {
      let n = 0;
      let first = -1;
      for (let x = 0; x < W; x++) {
        if (grid[y * W + x] === UNKNOWN) {
          n++;
          if (first < 0) first = y * W + x;
        }
      }
      if (n > 0 && n < bestCount) {
        bestCount = n;
        best = first;
      }
    }
    for (let x = 0; x < W; x++) {
      let n = 0;
      let first = -1;
      for (let y = 0; y < H; y++) {
        if (grid[y * W + x] === UNKNOWN) {
          n++;
          if (first < 0) first = y * W + x;
        }
      }
      if (n > 0 && n < bestCount) {
        bestCount = n;
        best = first;
      }
    }
    return best;
  }

  // The line (row or column) with the fewest completions among lines
  // with few unknowns, and those completions. Returns null when no line
  // qualifies or the fewest line still has too many completions.
  // {isRow, index, placements}
  branchLine(grid, cap = 32) {
    const { width: W, height: H, rows, cols } = this.p;
    let best = null;
    let bestCount = cap + 1;
    const consider = (line, clue, isRow, index, unknown) => {
      if (unknown === 0 || unknown > 10) return;
      const n = countPlacements(line, clue, cap, this.scratch);
      if (n < 2 || n >= bestCount) return;
      const placements = enumeratePlacements(line, clue, cap, this.scratch);
      if (!placements) return;
      bestCount = n;
      best = { isRow, index, placements };
    };
    for (let y = 0; y < H; y++) {
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        this.rowBuf[x] = grid[y * W + x];
        if (this.rowBuf[x] === UNKNOWN) unknown++;
      }
      consider(this.rowBuf, rows[y], true, y, unknown);
    }
    for (let x = 0; x < W; x++) {
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        this.colBuf[y] = grid[y * W + x];
        if (this.colBuf[y] === UNKNOWN) unknown++;
      }
      consider(this.colBuf, cols[x], false, x, unknown);
    }
    return best;
  }

  // Depth-first search for one solution. At each node, probe first when
  // `probeDepth` allows (depth 0 only by default: probing deeper costs
  // more than it saves), else propagate. Then branch on a whole line when
  // one has few completions, else on a single cell.
  // Returns a solved grid, or null when the budget ran out / no solution.
  search(budget, probeDepth = 0) {
    const start = new Int8Array(this.W * this.H);
    const self = this;
    let out = false;
    this.nodes = 0;
    // `dr`/`dc` seed the dirty lines: a child differs from its propagated
    // parent by one cell (or one line), so only the lines through that
    // change can move. The root starts all-dirty.
    function visit(grid, depth, dr, dc) {
      if (out) return null;
      self.nodes++;
      const status = depth <= probeDepth
        ? self.probe(grid, budget)
        : self.propagate(grid, budget, dr, dc);
      if (self.work > budget) {
        out = true;
        return null;
      }
      if (status === 'contradiction' || status === 'over') return null;
      if (status === 'solved') return grid;
      const line = self.branchLine(grid);
      if (line) {
        const { width: W, height: H } = self.p;
        for (const placement of line.placements) {
          const g = grid.slice();
          let dr2;
          let dc2;
          if (line.isRow) {
            for (let x = 0; x < W; x++) g[line.index * W + x] = placement[x];
            dr2 = new Uint8Array(H);
            dc2 = new Uint8Array(W).fill(1); // a set row dirties every column
          } else {
            for (let y = 0; y < H; y++) g[y * W + line.index] = placement[y];
            dr2 = new Uint8Array(H).fill(1); // a set column dirties every row
            dc2 = new Uint8Array(W);
          }
          const found = visit(g, depth + 1, dr2, dc2);
          if (found) return found;
          if (out) return null;
        }
        return null;
      }
      const cell = self.branchCell(grid);
      if (cell < 0) return null;
      const cy = (cell / self.W) | 0;
      const cx = cell % self.W;
      for (const v of [FILLED, EMPTY]) {
        const g = grid.slice();
        g[cell] = v;
        const dr2 = new Uint8Array(self.H);
        const dc2 = new Uint8Array(self.W);
        dr2[cy] = 1;
        dc2[cx] = 1;
        const found = visit(g, depth + 1, dr2, dc2);
        if (found) return found;
        if (out) return null;
      }
      return null;
    }
    return visit(start, 0, null, null);
  }
}

function lineClue(cells) {
  const out = [];
  let run = 0;
  for (const c of cells) {
    if (c === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

// -------------------------------------------------------------------- main
//
// Work budget for the whole set, in line solves. Split across instances in
// order; a puzzle that cannot be solved inside its share still gets a
// valid-format answer (unknown cells written empty), so the entry always
// passes the format gate. Per-instance shares grow with puzzle size, and
// the total is calibrated to stay far inside the 60 s wall on the practice
// set (see run log for measured times).

const TOTAL_BUDGET = Number(process.env.NONOGRAM_BUDGET ?? 800000);
// Per-puzzle work caps by size: small puzzles need little, medium ones
// need a probe pass, large ones get a bounded DFS shot each.
const CAP_SMALL = 40000;
const CAP_MEDIUM = 200000;
const CAP_LARGE = 150000;

function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(I).sort();
  let remaining = TOTAL_BUDGET;
  for (const id of ids) {
    const puzzle = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
    const solver = new Solver(puzzle);
    const cells = puzzle.width * puzzle.height;
    const tierCap = cells <= 1000 ? CAP_SMALL : cells <= 2500 ? CAP_MEDIUM : CAP_LARGE;
    // This instance's share: proportional to its size, at least a floor,
    // never above its tier cap or the remaining budget.
    const share = Math.max(30000, Math.floor((remaining * cells) / 9000));
    const budget = Math.min(remaining, share, tierCap);
    // Probing only pays on smaller puzzles: on large loose ones a pass
    // costs tens of thousands of line solves and settles ~nothing.
    const probeDepth = cells <= 2500 ? 0 : -1;
    const found = solver.search(budget, probeDepth);
    remaining -= solver.work;
    const grid = found ?? new Int8Array(cells);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
    if (process.env.NONOGRAM_DEBUG) {
      console.error(id, puzzle.width + 'x' + puzzle.height,
        found ? 'solved' : 'unsolved', 'work=' + solver.work,
        'nodes=' + solver.nodes, 'remaining=' + remaining);
    }
  }
}

main();
