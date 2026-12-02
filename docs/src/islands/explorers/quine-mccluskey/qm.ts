/**
 * Quine-McCluskey minimisation, following Unique_Algorithms/Quine-McCluskey/kmap_solver.py: the
 * grouping table (columns of cubes merged when they differ in one bit), the prime implicants, the
 * essential primes and every minimum sum of products (fewest terms, then fewest literals).
 * Variables are named A, B, C, ... with A the most significant bit. No DOM access.
 */

export const MAX_VARIABLES = 6;

/** A cube: `value` holds the fixed bits (0 at dashes), `mask` has a 1 at every dash. */
export interface Cube {
  value: number;
  mask: number;
}

export interface TableCube extends Cube {
  /** Terms (minterms and don't-cares) the cube covers, ascending. */
  terms: number[];
  /** True when the cube merged with another one in the next column. */
  merged: boolean;
}

export interface TableGroup {
  /** Number of ones among the fixed bits. */
  ones: number;
  cubes: TableCube[];
}

export type TableColumn = TableGroup[];

export interface Prime extends Cube {
  /** Minterms (not don't-cares) covered. */
  minterms: number[];
  /** Number of literals. */
  literals: number;
  essential: boolean;
}

export interface QMResult {
  n: number;
  minterms: number[];
  dontCares: number[];
  columns: TableColumn[];
  primes: Prime[];
  /** coverage[i][j]: prime i covers minterms[j]. */
  coverage: boolean[][];
  /** Indices (into primes) of the essential primes. */
  essential: number[];
  /** Every minimum sum of products as sorted prime indices (at most MAX_COVERS_LISTED). */
  covers: number[][];
  coverCount: number;
  coverTruncated: boolean;
  /** (terms, literals) of a minimum cover. */
  cost: { terms: number; literals: number };
}

export const MAX_COVERS_LISTED = 64;

const popcount = (v: number) => {
  let c = 0;
  for (let x = v; x; x &= x - 1) c++;
  return c;
};

/** Cube as a string of 0, 1 and - (A first). */
export function cubeString(cube: Cube, n: number): string {
  let s = '';
  for (let i = n - 1; i >= 0; i--) s += (cube.mask >> i) & 1 ? '-' : (cube.value >> i) & 1 ? '1' : '0';
  return s;
}

export function literalCount(cube: Cube, n: number): number {
  return n - popcount(cube.mask);
}

/** Plain-text product such as A'BC; "1" for a cube with no literals. */
export function cubeText(cube: Cube, n: number): string {
  let s = '';
  for (let i = 0; i < n; i++) {
    const bit = n - 1 - i;
    if ((cube.mask >> bit) & 1) continue;
    s += String.fromCharCode(65 + i) + ((cube.value >> bit) & 1 ? '' : "'");
  }
  return s || '1';
}

/** TeX product with overlined complements. */
export function cubeTex(cube: Cube, n: number): string {
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    const bit = n - 1 - i;
    if ((cube.mask >> bit) & 1) continue;
    const name = String.fromCharCode(65 + i);
    parts.push((cube.value >> bit) & 1 ? name : `\\overline{${name}}`);
  }
  return parts.length ? parts.join('\\,') : '1';
}

export function coversTerm(cube: Cube, term: number): boolean {
  return (term & ~cube.mask) === cube.value;
}

/** All terms covered by a cube, ascending. */
export function cubeTerms(cube: Cube): number[] {
  const out: number[] = [];
  let sub = cube.mask;
  for (;;) {
    out.push(cube.value | sub);
    if (sub === 0) break;
    sub = (sub - 1) & cube.mask;
  }
  return out.sort((a, b) => a - b);
}

/** The grouping table: column 0 holds the terms by number of ones; each next column the merged cubes. */
export function groupingTable(terms: readonly number[]): TableColumn[] {
  const key = (c: Cube) => c.value * 64 * 64 + c.mask;
  let current: TableCube[] = [...new Set(terms)].sort((a, b) => a - b).map((t) => ({ value: t, mask: 0, terms: [t], merged: false }));
  const columns: TableColumn[] = [];
  while (current.length) {
    const byOnes = new Map<number, TableCube[]>();
    for (const c of current) {
      const k = popcount(c.value);
      (byOnes.get(k) ?? byOnes.set(k, []).get(k)!).push(c);
    }
    const groups: TableGroup[] = [...byOnes.keys()].sort((a, b) => a - b).map((ones) => ({ ones, cubes: byOnes.get(ones)! }));
    const next = new Map<number, TableCube>();
    for (const g of groups) {
      const above = byOnes.get(g.ones + 1);
      if (!above) continue;
      for (const a of g.cubes)
        for (const b of above) {
          if (a.mask !== b.mask) continue;
          const diff = a.value ^ b.value;
          if (popcount(diff) !== 1 || (diff & a.value) !== 0) continue;
          a.merged = true;
          b.merged = true;
          const cube = { value: a.value, mask: a.mask | diff };
          if (!next.has(key(cube))) next.set(key(cube), { ...cube, terms: cubeTerms(cube), merged: false });
        }
    }
    columns.push(groups);
    current = [...next.values()];
  }
  return columns;
}

interface Search {
  best: number;
  solutions: Map<string, number[]>;
  nodes: number;
  truncated: boolean;
}

const NODE_LIMIT = 400_000;

/** Every cheapest set of candidate columns covering all rows, by (terms * 1000 + literals). */
function minimumCovers(coverRows: number[][], cost: number[], rows: number): { solutions: number[][]; best: number; truncated: boolean } {
  const rowCands: number[][] = Array.from({ length: rows }, () => []);
  coverRows.forEach((r, c) => r.forEach((row) => rowCands[row]!.push(c)));
  const st: Search = { best: Infinity, solutions: new Map(), nodes: 0, truncated: false };
  const covered = new Int32Array(rows);
  const chosen: number[] = [];
  const maxCover = Math.max(1, ...coverRows.map((r) => r.length));

  const rec = (uncovered: number, total: number) => {
    if (++st.nodes > NODE_LIMIT) {
      st.truncated = true;
      return;
    }
    if (uncovered === 0) {
      if (total < st.best) {
        st.best = total;
        st.solutions.clear();
      }
      if (total === st.best) {
        const sorted = [...chosen].sort((a, b) => a - b);
        st.solutions.set(sorted.join(','), sorted);
      }
      return;
    }
    // Lower bound: each further term covers at most maxCover rows.
    if (total + Math.ceil(uncovered / maxCover) * 1000 > st.best) return;
    let pick = -1;
    let fewest = Infinity;
    for (let r = 0; r < rows; r++) {
      if (covered[r]) continue;
      const k = rowCands[r]!.length;
      if (k < fewest) {
        fewest = k;
        pick = r;
      }
    }
    for (const c of rowCands[pick]!) {
      if (chosen.includes(c)) continue;
      let gained = 0;
      for (const r of coverRows[c]!) if (covered[r]++ === 0) gained++;
      chosen.push(c);
      rec(uncovered - gained, total + cost[c]!);
      chosen.pop();
      for (const r of coverRows[c]!) covered[r]--;
      if (st.truncated) return;
    }
  };
  rec(rows, 0);
  return { solutions: [...st.solutions.values()], best: st.best, truncated: st.truncated };
}

export function minimise(n: number, minterms: readonly number[], dontCares: readonly number[] = []): QMResult {
  const ms = [...new Set(minterms)].sort((a, b) => a - b);
  const ds = [...new Set(dontCares)].filter((d) => !ms.includes(d)).sort((a, b) => a - b);
  const columns = groupingTable([...ms, ...ds]);
  const primeCubes: Cube[] = [];
  for (const col of columns) for (const g of col) for (const c of g.cubes) if (!c.merged) primeCubes.push({ value: c.value, mask: c.mask });
  const text = (c: Cube) => cubeText(c, n);
  primeCubes.sort((a, b) => literalCount(a, n) - literalCount(b, n) || (text(a) < text(b) ? -1 : text(a) > text(b) ? 1 : 0));
  const coverage = primeCubes.map((p) => ms.map((m) => coversTerm(p, m)));
  const rowCount = ms.map((_, j) => coverage.reduce((k, row) => k + (row[j] ? 1 : 0), 0));
  const essentialSet = new Set<number>();
  ms.forEach((_, j) => {
    if (rowCount[j] === 1) essentialSet.add(coverage.findIndex((row) => row[j]));
  });
  const essential = [...essentialSet].sort((a, b) => a - b);
  const primes: Prime[] = primeCubes.map((c, i) => ({ ...c, minterms: ms.filter((_, j) => coverage[i]![j]), literals: literalCount(c, n), essential: essentialSet.has(i) }));

  // Cover what the essentials leave open.
  const open: number[] = [];
  ms.forEach((_, j) => {
    if (!essential.some((i) => coverage[i]![j])) open.push(j);
  });
  const candidates = primes.map((_, i) => i).filter((i) => !essentialSet.has(i) && open.some((j) => coverage[i]![j]));
  const coverRows = candidates.map((i) => open.flatMap((j, k) => (coverage[i]![j] ? [k] : [])));
  const cost = candidates.map((i) => 1000 + primes[i]!.literals);
  let covers: number[][];
  let truncated = false;
  if (open.length === 0) covers = [[...essential]];
  else {
    const r = minimumCovers(coverRows, cost, open.length);
    truncated = r.truncated;
    covers = r.solutions.map((s) => [...essential, ...s.map((c) => candidates[c]!)].sort((a, b) => a - b));
  }
  const total = covers.length;
  covers.sort((a, b) => a.join(',') < b.join(',') ? -1 : 1);
  const first = covers[0] ?? [];
  const costOf = { terms: first.length, literals: first.reduce((s, i) => s + primes[i]!.literals, 0) };
  return {
    n,
    minterms: ms,
    dontCares: ds,
    columns,
    primes,
    coverage,
    essential,
    covers: covers.slice(0, MAX_COVERS_LISTED),
    coverCount: total,
    coverTruncated: truncated || total > MAX_COVERS_LISTED,
    cost: ms.length === 0 ? { terms: 0, literals: 0 } : costOf,
  };
}

/** Sum of products as text, e.g. "AD + B'C' + BC"; "0" for the empty sum. */
export function sopText(result: QMResult, cover: readonly number[]): string {
  if (!cover.length || !result.minterms.length) return '0';
  return cover.map((i) => cubeText(result.primes[i]!, result.n)).join(' + ');
}

export function sopTex(result: QMResult, cover: readonly number[]): string {
  if (!cover.length || !result.minterms.length) return '0';
  return cover.map((i) => cubeTex(result.primes[i]!, result.n)).join(' + ');
}

/** Brute-force check: does the sum of the chosen cubes equal the function (on minterms) and stay inside minterms + don't-cares? */
export function coverIsValid(result: QMResult, cover: readonly number[]): boolean {
  const on = new Set(result.minterms);
  const allowed = new Set([...result.minterms, ...result.dontCares]);
  const hit = new Set<number>();
  for (const i of cover) {
    for (let t = 0; t < 1 << result.n; t++) {
      if (!coversTerm(result.primes[i]!, t)) continue;
      if (!allowed.has(t)) return false;
      hit.add(t);
    }
  }
  return [...on].every((m) => hit.has(m));
}

/** Parses "0, 1 4-7 9" into a sorted list; returns an error message for bad input. */
export function parseTerms(text: string, n: number): { terms: number[]; error?: string } {
  const out = new Set<number>();
  const limit = 1 << n;
  for (const raw of text.split(/[\s,;]+/)) {
    if (!raw) continue;
    const m = /^(\d+)(?:-(\d+))?$/.exec(raw);
    if (!m) return { terms: [], error: `"${raw}" is not a number or a range such as 4-7` };
    const a = Number(m[1]);
    const b = m[2] === undefined ? a : Number(m[2]);
    if (b < a) return { terms: [], error: `The range ${raw} runs backwards` };
    if (b >= limit) return { terms: [], error: `${b} is out of range: terms are 0 to ${limit - 1} for ${n} variables` };
    for (let t = a; t <= b; t++) out.add(t);
  }
  return { terms: [...out].sort((x, y) => x - y) };
}

/** Compact text of a term list with ranges, e.g. [0,1,2,3,6] -> "0-3, 6". */
export function formatTerms(terms: readonly number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < terms.length; ) {
    let j = i;
    while (j + 1 < terms.length && terms[j + 1] === terms[j]! + 1) j++;
    parts.push(j - i >= 2 ? `${terms[i]}-${terms[j]}` : terms.slice(i, j + 1).join(', '));
    i = j + 1;
  }
  return parts.join(', ');
}

/** Gray code of k bits: 0, 1, 3, 2, ... */
export const gray = (i: number) => i ^ (i >> 1);

export interface MapLayout {
  boards: number;
  rows: number;
  cols: number;
  /** Term at (board, row, col). */
  term(board: number, row: number, col: number): number;
  rowLabels: string[];
  colLabels: string[];
  boardLabels: string[];
}

/** Karnaugh map layout for 2 to 6 variables: boards of up to 4 x 4 cells, Gray-coded axes. */
export function mapLayout(n: number): MapLayout {
  const boardBits = Math.max(0, n - 4);
  const r = n - boardBits;
  const rowBits = Math.floor(r / 2);
  const colBits = r - rowBits;
  const rows = 1 << rowBits;
  const cols = 1 << colBits;
  const name = (i: number) => String.fromCharCode(65 + i);
  const bits = (v: number, k: number) => (k ? v.toString(2).padStart(k, '0') : '');
  return {
    boards: 1 << boardBits,
    rows,
    cols,
    term: (board, row, col) => (board << r) | (gray(row) << colBits) | gray(col),
    rowLabels: Array.from({ length: rows }, (_, i) => bits(gray(i), rowBits)),
    colLabels: Array.from({ length: cols }, (_, i) => bits(gray(i), colBits)),
    boardLabels: Array.from({ length: 1 << boardBits }, (_, b) => (boardBits ? Array.from({ length: boardBits }, (_, k) => `${name(k)}=${(b >> (boardBits - 1 - k)) & 1}`).join(', ') : '')),
  };
}

export function rowVarNames(n: number): string {
  const boardBits = Math.max(0, n - 4);
  const rowBits = Math.floor((n - boardBits) / 2);
  return Array.from({ length: rowBits }, (_, i) => String.fromCharCode(65 + boardBits + i)).join('');
}

export function colVarNames(n: number): string {
  const boardBits = Math.max(0, n - 4);
  const rowBits = Math.floor((n - boardBits) / 2);
  return Array.from({ length: n - boardBits - rowBits }, (_, i) => String.fromCharCode(65 + boardBits + rowBits + i)).join('');
}
