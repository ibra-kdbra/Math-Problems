/**
 * The bit-based division property for the project's toy cipher (solvatore/ciphers/spn.py, toy()): a 16-bit
 * SPN with four nibbles. One round is SubCells (the PRESENT S-box on every nibble), a shuffle that swaps
 * nibbles 1 and 2, MixColumn (every nibble becomes the XOR of the other three) and a key addition.
 * The division trails are followed with the same rules as the SAT model (the S-box through its division
 * trail table with minimal output vectors, the linear layer as copies followed by XORs, a key addition
 * changes nothing), but because the state has only 16 bits all reachable division vectors are listed
 * instead of being asked about one at a time. A trail to the unit vector e_i exists exactly when output
 * bit i is not balanced.
 */

export const PRESENT_SBOX: readonly number[] = [0xc, 0x5, 0x6, 0xb, 0x9, 0x0, 0xa, 0xd, 0x3, 0xe, 0xf, 0x8, 0x4, 0x7, 0x1, 0x2];
/** New cell i is old cell SHUFFLE[i]. */
export const SHUFFLE: readonly number[] = [0, 2, 1, 3];
export const STATE_BITS = 16;
export const MAX_ROUNDS = 8;

const popcount = (v: number) => {
  let n = 0;
  for (; v; v &= v - 1) n++;
  return n;
};

/** Coefficients of the algebraic normal form by the Moebius transform; coefficient w belongs to the monomial of the bits of w. */
export function anf(truthTable: readonly number[]): number[] {
  const c = truthTable.map((b) => b & 1);
  for (let step = 1; step < c.length; step *= 2) for (let start = 0; start < c.length; start += 2 * step) for (let i = start; i < start + step; i++) c[i + step]! ^= c[i]!;
  return c;
}

/** For every input vector u the minimal output vectors v with a monomial x^w, w >= u, in the ANF of S(x)^v. */
export function divisionTable(table: readonly number[], inBits = 4, outBits = 4): number[][] {
  const reach: boolean[][] = [];
  for (let v = 0; v < 1 << outBits; v++) {
    const product = table.map((s) => (s & v) === v ? 1 : 0);
    const coefficients = anf(product);
    const down = coefficients.map((c) => c === 1);
    for (let bit = 0; bit < inBits; bit++) for (let u = 0; u < 1 << inBits; u++) if (!(u & (1 << bit)) && down[u | (1 << bit)]) down[u] = true;
    reach.push(down);
  }
  return Array.from({ length: 1 << inBits }, (_, u) => {
    const vs = Array.from({ length: 1 << outBits }, (_, v) => v).filter((v) => reach[v]![u]);
    vs.sort((a, b) => popcount(a) - popcount(b));
    const kept: number[] = [];
    for (const v of vs) if (!kept.some((k) => (k & v) === k)) kept.push(v);
    return kept.sort((a, b) => a - b);
  });
}

export const DIVISION_TABLE: readonly number[][] = divisionTable(PRESENT_SBOX);

// ---- one round, evaluated ---------------------------------------------------------------------

const cell = (state: number, i: number) => (state >> (4 * i)) & 0xf;

/** SubCells, shuffle and MixColumn of the toy cipher (no key). */
export function roundNoKey(state: number): number {
  const s = [0, 1, 2, 3].map((i) => PRESENT_SBOX[cell(state, i)]!);
  const p = SHUFFLE.map((old) => s[old]!);
  const m = [0, 1, 2, 3].map((i) => p[(i + 1) % 4]! ^ p[(i + 2) % 4]! ^ p[(i + 3) % 4]!);
  return m[0]! | (m[1]! << 4) | (m[2]! << 8) | (m[3]! << 12);
}

export const ROUND_TABLE: Uint16Array = (() => {
  const t = new Uint16Array(1 << 16);
  for (let x = 0; x < 1 << 16; x++) t[x] = roundNoKey(x);
  return t;
})();

/** Rounds of the cipher with the given 16-bit round keys. */
export function encrypt(state: number, keys: readonly number[]): number {
  for (const key of keys) state = ROUND_TABLE[state]! ^ key;
  return state;
}

// ---- division trails --------------------------------------------------------------------------

/** Output slices (bit k of the four cells) reachable from an input slice mask: copy to rows of the other cells, at most one copy per row. */
const SLICE_OUT: number[][] = (() => {
  const result: number[][] = [];
  for (let mask = 0; mask < 16; mask++) {
    const outs = new Set<number>();
    const active = [0, 1, 2, 3].filter((c) => mask & (1 << c));
    const assign = (idx: number, used: number) => {
      if (idx === active.length) {
        outs.add(used);
        return;
      }
      for (let target = 0; target < 4; target++) if (target !== active[idx] && !(used & (1 << target))) assign(idx + 1, used | (1 << target));
    };
    assign(0, 0);
    result.push([...outs].sort((a, b) => a - b));
  }
  return result;
})();

const toSlices = (v: number): number[] => [0, 1, 2, 3].map((k) => [0, 1, 2, 3].reduce((m, c) => m | (((v >> (4 * c + k)) & 1) << c), 0));
const fromSlices = (slices: number[]): number => slices.reduce((v, m, k) => [0, 1, 2, 3].reduce((acc, c) => acc | (((m >> c) & 1) << (4 * c + k)), v), 0);

export function sboxSuccessors(v: number): number[] {
  let out = [0];
  for (let i = 0; i < 4; i++) {
    const choices = DIVISION_TABLE[cell(v, i)]!;
    const next: number[] = [];
    for (const base of out) for (const c of choices) next.push(base | (c << (4 * i)));
    out = next;
  }
  return out;
}

export function shuffleVector(v: number): number {
  let out = 0;
  SHUFFLE.forEach((old, i) => (out |= cell(v, old) << (4 * i)));
  return out;
}

export function linearSuccessors(v: number): number[] {
  const slices = toSlices(v);
  let out = [[] as number[]];
  for (let k = 0; k < 4; k++) {
    const next: number[][] = [];
    for (const base of out) for (const s of SLICE_OUT[slices[k]!]!) next.push([...base, s]);
    out = next;
  }
  return out.map(fromSlices);
}

/** One concrete choice of copies for the step p -> y of the linear layer: for every active input bit, the row it goes to. */
export function copyRoutes(p: number, y: number): { from: number; to: number }[] {
  const routes: { from: number; to: number }[] = [];
  for (let k = 0; k < 4; k++) {
    const active = [0, 1, 2, 3].filter((c) => (p >> (4 * c + k)) & 1);
    const targets = [0, 1, 2, 3].filter((c) => (y >> (4 * c + k)) & 1);
    const used = new Set<number>();
    const solution: number[] = [];
    const go = (i: number): boolean => {
      if (i === active.length) return used.size === targets.length && targets.every((t) => used.has(t));
      for (const t of targets) {
        if (t !== active[i] && !used.has(t)) {
          used.add(t);
          solution.push(t);
          if (go(i + 1)) return true;
          solution.pop();
          used.delete(t);
        }
      }
      return false;
    };
    if (go(0)) active.forEach((c, i) => routes.push({ from: 4 * c + k, to: 4 * solution[i]! + k }));
  }
  return routes;
}

export interface Propagation {
  rounds: number;
  start: number;
  /** reached[t][v] = 1 when the vector v (the state before round t + 1, or the output when t = rounds) is reachable. */
  reached: Uint8Array[];
  /** parents[t] for t >= 1: the state vector after the shuffle (key 'shuffled') and before the round, for every reachable vector of round t. */
  afterShuffleParent: Int32Array[];
  linearParent: Int32Array[];
  /** Number of reachable vectors after each round. */
  counts: number[];
  /** balanced[t][i]: output bit i is balanced after t rounds (t = 0 .. rounds). */
  balanced: boolean[][];
}

/** Bits of slice k (bit k of the four cells) placed back at their positions, for every slice mask. */
const SPREAD: Uint16Array[] = Array.from({ length: 4 }, (_, k) => Uint16Array.from({ length: 16 }, (_, m) => [0, 1, 2, 3].reduce((v, c) => v | (((m >> c) & 1) << (4 * c + k)), 0)));
/** slice[k] of a vector: bit c is bit k of cell c. */
const SLICE_OF = (v: number, k: number) => ((v >> k) & 1) | (((v >> (4 + k)) & 1) << 1) | (((v >> (8 + k)) & 1) << 2) | (((v >> (12 + k)) & 1) << 3);

/** All division vectors reachable from `start` after each round, with parents for extracting trails. */
export function propagate(start: number, rounds: number): Propagation {
  const size = 1 << STATE_BITS;
  const reached: Uint8Array[] = [new Uint8Array(size)];
  reached[0]![start] = 1;
  const afterShuffleParent: Int32Array[] = [new Int32Array(0)];
  const linearParent: Int32Array[] = [new Int32Array(0)];
  const counts = [1];
  let frontier: number[] = [start];
  const table = DIVISION_TABLE;
  // For every slice mask, the spread output vectors of each slice position k
  const spreadOuts: Uint16Array[][] = [0, 1, 2, 3].map((k) => SLICE_OUT.map((outs) => Uint16Array.from(outs.map((m) => SPREAD[k]![m]!))));
  for (let t = 1; t <= rounds; t++) {
    const shuffled = new Int32Array(size).fill(-1);
    const shuffledList: number[] = [];
    for (const v of frontier) {
      const l0 = table[v & 15]!;
      const l1 = table[(v >> 4) & 15]!;
      const l2 = table[(v >> 8) & 15]!;
      const l3 = table[(v >> 12) & 15]!;
      // SubCells, then the shuffle that swaps cells 1 and 2
      for (let a = 0; a < l0.length; a++) {
        const x0 = l0[a]!;
        for (let b = 0; b < l1.length; b++) {
          const x1 = x0 | (l1[b]! << 8);
          for (let c = 0; c < l2.length; c++) {
            const x2 = x1 | (l2[c]! << 4);
            for (let d = 0; d < l3.length; d++) {
              const pv = x2 | (l3[d]! << 12);
              if (shuffled[pv]! < 0) {
                shuffled[pv] = v;
                shuffledList.push(pv);
              }
            }
          }
        }
      }
    }
    const lin = new Int32Array(size).fill(-1);
    const seen = new Uint8Array(size);
    const next: number[] = [];
    for (const pv of shuffledList) {
      const o0 = spreadOuts[0]![SLICE_OF(pv, 0)]!;
      const o1 = spreadOuts[1]![SLICE_OF(pv, 1)]!;
      const o2 = spreadOuts[2]![SLICE_OF(pv, 2)]!;
      const o3 = spreadOuts[3]![SLICE_OF(pv, 3)]!;
      for (let a = 0; a < o0.length; a++)
        for (let b = 0; b < o1.length; b++) {
          const ab = o0[a]! | o1[b]!;
          for (let c = 0; c < o2.length; c++) {
            const abc = ab | o2[c]!;
            for (let d = 0; d < o3.length; d++) {
              const y = abc | o3[d]!;
              if (!seen[y]) {
                seen[y] = 1;
                lin[y] = pv;
                next.push(y);
              }
            }
          }
        }
    }
    reached.push(seen);
    afterShuffleParent.push(shuffled);
    linearParent.push(lin);
    counts.push(next.length);
    frontier = next;
  }
  const balanced = reached.map((set) => Array.from({ length: STATE_BITS }, (_, i) => !set[1 << i]));
  return { rounds, start, reached, afterShuffleParent, linearParent, counts, balanced };
}

export interface TrailRound {
  /** The division vector before the round, after SubCells, after the shuffle and after MixColumn (= before the next round). */
  before: number;
  afterSubCells: number;
  afterShuffle: number;
  after: number;
}

export type Trail = TrailRound[];

/** A division trail from the start vector to the unit vector e_bit after `rounds` rounds, or null when the bit is balanced. */
export function trailTo(p: Propagation, rounds: number, bit: number): Trail | null {
  let y = 1 << bit;
  if (!p.reached[rounds]![y]) return null;
  const trail: Trail = [];
  for (let t = rounds; t >= 1; t--) {
    const shuffled = p.linearParent[t]![y]!;
    const before = p.afterShuffleParent[t]![shuffled]!;
    trail.unshift({ before, afterSubCells: shuffleVector(shuffled), afterShuffle: shuffled, after: y });
    y = before;
  }
  return trail;
}

/** XOR of the outputs over all inputs that are 0 on the constant bits, for each of `keys` random key schedules: bit i is zero in `zero[i]` of them. */
export function bruteForce(constMask: number, rounds: number, keySets: number[][]): { zeroCount: number[]; inputs: number } {
  const zeroCount = new Array<number>(STATE_BITS).fill(0);
  const free = [...Array(STATE_BITS).keys()].filter((i) => !(constMask & (1 << i)));
  const inputs = 1 << free.length;
  for (const keys of keySets) {
    let xor = 0;
    for (let n = 0; n < inputs; n++) {
      let x = 0;
      for (let j = 0; j < free.length; j++) if (n & (1 << j)) x |= 1 << free[j]!;
      xor ^= encrypt(x, keys.slice(0, rounds));
    }
    for (let i = 0; i < STATE_BITS; i++) if (!((xor >> i) & 1)) zeroCount[i]!++;
  }
  return { zeroCount, inputs };
}

/** The input vector for a set of constant bits: 1 on every active bit. */
export const startVector = (constMask: number): number => ~constMask & 0xffff;

export const bitsOf = (v: number): number[] => Array.from({ length: STATE_BITS }, (_, i) => (v >> i) & 1);
