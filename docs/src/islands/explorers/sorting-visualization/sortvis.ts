/**
 * The ten sorting algorithms of Sorting_algorithms_Visualization/src/sort_algorithms.hpp, written
 * against the same probe interface (every comparison and every exchange can be observed), the five
 * initial orders, and a recorded trace that can be replayed step by step. No DOM access.
 */
import { Rng } from '../_algo/rng';

export type AlgorithmId = 'bubble' | 'recursive-bubble' | 'cocktail' | 'gnome' | 'quick' | 'heap' | 'insertion' | 'selection' | 'shell' | 'comb';
export type OrderId = 'random' | 'reversed' | 'nearly-sorted' | 'few-unique' | 'sorted';

export interface AlgorithmInfo {
  id: AlgorithmId;
  title: string;
  /** Comparisons in TeX, as in the project's table. */
  comparisons: string;
  summary: string;
}

export const ALGORITHMS: readonly AlgorithmInfo[] = [
  { id: 'bubble', title: 'Bubble Sort', comparisons: 'n(n-1)', summary: 'n full passes over all neighbouring pairs, no shortcut: always n(n-1) comparisons; swaps equal the number of inversions.' },
  { id: 'recursive-bubble', title: 'Recursive Bubble Sort', comparisons: '\\tfrac{n(n-1)}{2}', summary: 'One pass over the first m columns puts their maximum last, then the same on m-1: always n(n-1)/2 comparisons.' },
  { id: 'cocktail', title: 'Cocktail Sort', comparisons: 'O(n^2)', summary: 'Bubble passes in alternating directions over a shrinking window; n-1 comparisons on sorted input.' },
  { id: 'gnome', title: 'Gnome Sort', comparisons: '\\le 2\\,\\mathrm{inv}+n-1', summary: 'Walks right while neighbours are in order and steps back after each swap: at most 2 inv + n - 1 comparisons.' },
  { id: 'quick', title: 'Quick Sort', comparisons: '\\approx 1.39\\,n\\log_2 n', summary: 'Lomuto partition around the last column, recursing into the smaller part: about 1.39 n log2 n on average, n(n-1)/2 on sorted input.' },
  { id: 'heap', title: 'Heap Sort', comparisons: '\\le 2n\\log_2 n + 2n', summary: 'Builds a max-heap in place, then repeatedly moves the root behind the heap and sifts down.' },
  { id: 'insertion', title: 'Insertion Sort', comparisons: '\\le \\mathrm{inv}+n-1', summary: 'Moves each column left one neighbour swap at a time: swaps equal inversions, n-1 comparisons on sorted input.' },
  { id: 'selection', title: 'Selection Sort', comparisons: '\\tfrac{n(n-1)}{2}', summary: 'Finds the smallest unsorted column and swaps it to the front: always n(n-1)/2 comparisons but at most n-1 swaps.' },
  { id: 'shell', title: 'Shell Sort', comparisons: 'n^{1+\\epsilon}\\ \\text{(no closed form)}', summary: "Insertion sort over the columns a gap apart, for Ciura's gaps 701, 301, 132, 57, 23, 10, 4, 1." },
  { id: 'comb', title: 'Comb Sort', comparisons: 'O(n^2)\\ \\text{worst},\\ \\approx n\\log n', summary: 'Bubble passes over columns a gap apart; the gap starts at n and shrinks by the factor 1.3 down to 1.' },
];

export const ORDERS: readonly { id: OrderId; title: string }[] = [
  { id: 'random', title: 'Random' },
  { id: 'reversed', title: 'Reversed' },
  { id: 'nearly-sorted', title: 'Nearly sorted' },
  { id: 'few-unique', title: 'Few unique heights' },
  { id: 'sorted', title: 'Already sorted' },
];

export const FEW_UNIQUE_LEVELS = 5;

/** Heights k/n for k = 1..n (computed from the index, never by repeated addition). */
export function rampHeights(n: number): number[] {
  return Array.from({ length: n }, (_, k) => (k + 1) / n);
}

/** The column heights in the requested initial order, as in the project's makeColumns. */
export function makeColumns(order: OrderId, n: number, rng: Rng): number[] {
  const h = rampHeights(n);
  switch (order) {
    case 'random':
      rng.shuffle(h);
      break;
    case 'reversed':
      h.reverse();
      break;
    case 'nearly-sorted': {
      const swaps = Math.floor(n / 10) + (n > 1 ? 1 : 0);
      for (let k = 0; k < swaps; k++) {
        const i = rng.int(n);
        const j = Math.min(n - 1, i + 1 + rng.int(4));
        const t = h[i]!;
        h[i] = h[j]!;
        h[j] = t;
      }
      break;
    }
    case 'few-unique': {
      const levels = Math.min(n, FEW_UNIQUE_LEVELS);
      for (let k = 0; k < n; k++) h[k] = (Math.floor((k * levels) / n) + 1) / levels;
      rng.shuffle(h);
      break;
    }
    case 'sorted':
      break;
  }
  return h;
}

/** Number of pairs i < j with values[i] > values[j]. */
export function inversions(values: ArrayLike<number>): number {
  let count = 0;
  for (let i = 0; i < values.length; i++) for (let j = i + 1; j < values.length; j++) if (values[i]! > values[j]!) count++;
  return count;
}

export interface Observer {
  compared(i: number, j: number): void;
  swapped(i: number, j: number): void;
}

class Probe {
  constructor(
    readonly values: number[],
    private readonly observer: Observer,
  ) {}

  get size(): number {
    return this.values.length;
  }

  less(i: number, j: number): boolean {
    this.observer.compared(i, j);
    return this.values[i]! < this.values[j]!;
  }

  exchange(i: number, j: number): void {
    const t = this.values[i]!;
    this.values[i] = this.values[j]!;
    this.values[j] = t;
    this.observer.swapped(i, j);
  }
}

function bubblePass(p: Probe, end: number): void {
  for (let j = 0; j + 1 < end; j++) if (p.less(j + 1, j)) p.exchange(j, j + 1);
}

function bubble(p: Probe): void {
  for (let pass = 0; pass < p.size; pass++) bubblePass(p, p.size);
}

function recursiveBubble(p: Probe, end: number): void {
  // Written as a loop: one pass over the first `end` columns, then the same on end - 1.
  for (let e = end; e >= 2; e--) bubblePass(p, e);
}

function cocktail(p: Probe): void {
  let lo = 0;
  let hi = p.size;
  while (hi > lo + 1) {
    let boundary = lo;
    for (let j = lo; j + 1 < hi; j++) {
      if (p.less(j + 1, j)) {
        p.exchange(j, j + 1);
        boundary = j + 1;
      }
    }
    hi = boundary;
    if (hi <= lo + 1) break;
    boundary = hi;
    for (let j = hi - 1; j > lo; j--) {
      if (p.less(j, j - 1)) {
        p.exchange(j - 1, j);
        boundary = j;
      }
    }
    lo = boundary;
  }
}

function gnome(p: Probe): void {
  let pos = 1;
  while (pos < p.size) {
    if (pos > 0 && p.less(pos, pos - 1)) {
      p.exchange(pos - 1, pos);
      pos--;
    } else pos++;
  }
}

function lomuto(p: Probe, lo: number, hi: number): number {
  let store = lo;
  for (let j = lo; j < hi; j++) {
    if (p.less(j, hi)) {
      if (store !== j) p.exchange(store, j);
      store++;
    }
  }
  if (store !== hi) p.exchange(store, hi);
  return store;
}

function quick(p: Probe, lo: number, hi: number): void {
  while (hi > lo + 1) {
    const pivot = lomuto(p, lo, hi - 1);
    if (pivot - lo < hi - pivot - 1) {
      quick(p, lo, pivot);
      lo = pivot + 1;
    } else {
      quick(p, pivot + 1, hi);
      hi = pivot;
    }
  }
}

function siftDown(p: Probe, root: number, end: number): void {
  for (;;) {
    let child = 2 * root + 1;
    if (child >= end) return;
    if (child + 1 < end && p.less(child, child + 1)) child++;
    if (!p.less(root, child)) return;
    p.exchange(root, child);
    root = child;
  }
}

function heap(p: Probe): void {
  const n = p.size;
  for (let k = Math.floor(n / 2); k-- > 0; ) siftDown(p, k, n);
  for (let end = n; end-- > 1; ) {
    p.exchange(0, end);
    siftDown(p, 0, end);
  }
}

function insertion(p: Probe): void {
  for (let i = 1; i < p.size; i++) for (let j = i; j > 0 && p.less(j, j - 1); j--) p.exchange(j - 1, j);
}

function selection(p: Probe): void {
  for (let i = 0; i + 1 < p.size; i++) {
    let smallest = i;
    for (let j = i + 1; j < p.size; j++) if (p.less(j, smallest)) smallest = j;
    if (smallest !== i) p.exchange(i, smallest);
  }
}

/** Ciura's gaps, continued by 2.25 times the previous one for more than 1000 columns; descending. */
export function shellGaps(n: number): number[] {
  const gaps = [1, 4, 10, 23, 57, 132, 301, 701];
  while (Math.floor((gaps[gaps.length - 1]! * 9) / 4) < n) gaps.push(Math.floor((gaps[gaps.length - 1]! * 9) / 4));
  return gaps.filter((g) => g < n || g === 1).reverse();
}

function shell(p: Probe): void {
  for (const gap of shellGaps(p.size)) for (let i = gap; i < p.size; i++) for (let j = i; j >= gap && p.less(j, j - gap); j -= gap) p.exchange(j - gap, j);
}

function comb(p: Probe): void {
  const n = p.size;
  let gap = n;
  let exchanged = true;
  while (gap > 1 || exchanged) {
    gap = Math.max(1, Math.floor((gap * 10) / 13));
    exchanged = false;
    for (let i = 0; i + gap < n; i++) {
      if (p.less(i + gap, i)) {
        p.exchange(i, i + gap);
        exchanged = true;
      }
    }
  }
}

/** Sorts `values` in place (ascending) with the chosen algorithm, reporting every step to `observer`. */
export function sortWith(id: AlgorithmId, values: number[], observer: Observer): void {
  const p = new Probe(values, observer);
  switch (id) {
    case 'bubble':
      return bubble(p);
    case 'recursive-bubble':
      return recursiveBubble(p, p.size);
    case 'cocktail':
      return cocktail(p);
    case 'gnome':
      return gnome(p);
    case 'quick':
      return quick(p, 0, p.size);
    case 'heap':
      return heap(p);
    case 'insertion':
      return insertion(p);
    case 'selection':
      return selection(p);
    case 'shell':
      return shell(p);
    case 'comb':
      return comb(p);
  }
}

export interface Counts {
  comparisons: number;
  swaps: number;
  /** Reads and writes of the columns: 2 per comparison and 4 per swap. */
  accesses: number;
}

/** The counters of a full run, without recording the steps. */
export function countOps(id: AlgorithmId, values: readonly number[]): Counts {
  let comparisons = 0;
  let swaps = 0;
  sortWith(id, [...values], {
    compared: () => comparisons++,
    swapped: () => swaps++,
  });
  return { comparisons, swaps, accesses: 2 * comparisons + 4 * swaps };
}

/** Every step of a run: triples (kind, i, j) with kind 0 = compared, 1 = swapped. */
export function recordTrace(id: AlgorithmId, values: readonly number[]): Int32Array {
  let buf = new Int32Array(1 << 14);
  let len = 0;
  const push = (kind: number, i: number, j: number) => {
    if (len + 3 > buf.length) {
      const bigger = new Int32Array(buf.length * 2);
      bigger.set(buf);
      buf = bigger;
    }
    buf[len++] = kind;
    buf[len++] = i;
    buf[len++] = j;
  };
  sortWith(id, [...values], { compared: (i, j) => push(0, i, j), swapped: (i, j) => push(1, i, j) });
  return buf.slice(0, len);
}

/**
 * Replays a recorded trace on a copy of the input. One *step* is one comparison together with the
 * exchanges that follow it (exchanges without a preceding comparison, as in heap sort, form a step of
 * their own), so every algorithm advances by the same number of comparisons per second.
 */
export class Replay {
  readonly values: Float64Array;
  readonly n: number;
  pos = 0;
  comparisons = 0;
  swaps = 0;
  /** Fading highlights, 0..1, set when a column was compared or swapped. */
  readonly cmpHeat: Float32Array;
  readonly swapHeat: Float32Array;
  /** Progress of the green sweep once finished, 0..1. */
  sweep = 0;

  constructor(
    readonly id: AlgorithmId,
    private readonly input: readonly number[],
    private readonly trace: Int32Array,
  ) {
    this.n = input.length;
    this.values = Float64Array.from(input);
    this.cmpHeat = new Float32Array(this.n);
    this.swapHeat = new Float32Array(this.n);
  }

  get accesses(): number {
    return 2 * this.comparisons + 4 * this.swaps;
  }

  get done(): boolean {
    return this.pos >= this.trace.length;
  }

  get length(): number {
    return this.trace.length / 3;
  }

  get progress(): number {
    return this.trace.length === 0 ? 1 : this.pos / this.trace.length;
  }

  reset(): void {
    this.values.set(this.input);
    this.pos = 0;
    this.comparisons = 0;
    this.swaps = 0;
    this.sweep = 0;
    this.cmpHeat.fill(0);
    this.swapHeat.fill(0);
  }

  private apply(): void {
    const t = this.trace;
    const kind = t[this.pos]!;
    const i = t[this.pos + 1]!;
    const j = t[this.pos + 2]!;
    this.pos += 3;
    if (kind === 0) {
      this.comparisons++;
      this.cmpHeat[i] = 1;
      this.cmpHeat[j] = 1;
    } else {
      this.swaps++;
      const v = this.values[i]!;
      this.values[i] = this.values[j]!;
      this.values[j] = v;
      this.swapHeat[i] = 1;
      this.swapHeat[j] = 1;
    }
  }

  /** Performs one step; false when already finished. */
  step(): boolean {
    if (this.done) return false;
    const t = this.trace;
    this.apply();
    // The swaps that belong to the comparison just made.
    while (this.pos < t.length && t[this.pos] === 1) this.apply();
    return true;
  }

  advance(steps: number): void {
    for (let k = 0; k < steps && this.step(); k++);
  }

  finish(): void {
    while (this.step());
  }

  isSorted(): boolean {
    for (let i = 1; i < this.n; i++) if (this.values[i]! < this.values[i - 1]!) return false;
    return true;
  }
}

/** Reference value of the comparison count for n columns, for the chart: n log2 n and n^2. */
export const nLogN = (n: number) => n * Math.log2(n);
export const nSquared = (n: number) => n * n;

/** Sizes of the scaling chart. */
export const CHART_SIZES = [8, 16, 32, 64, 128, 256, 512] as const;

export interface ScalingData {
  sizes: readonly number[];
  /** counts[algorithm][size index] */
  counts: Record<AlgorithmId, Counts[]>;
}

/** Counters of every algorithm for each chart size, on the given order (same seed for every size). */
export function scalingData(order: OrderId, seed: number, sizes: readonly number[] = CHART_SIZES): ScalingData {
  const counts = {} as Record<AlgorithmId, Counts[]>;
  for (const a of ALGORITHMS) counts[a.id] = [];
  for (const n of sizes) {
    const input = makeColumns(order, n, new Rng(seed * 7919 + n));
    for (const a of ALGORITHMS) counts[a.id].push(countOps(a.id, input));
  }
  return { sizes, counts };
}
