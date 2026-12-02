/**
 * Expression trees, ported from the C++ project (src/expression.cpp). Nodes are immutable and
 * interned: building the same node twice returns the same object, so structural equality is `===`
 * and equal sub-trees are stored once. Derivatives and simplified forms share everything they can,
 * and results can be cached by node.
 */
import { Num } from './number';

export type Kind = 'number' | 'constant' | 'variable' | 'negate' | 'add' | 'subtract' | 'multiply' | 'divide' | 'power' | 'function';
export type FnName = 'sin' | 'cos' | 'tan' | 'asin' | 'acos' | 'atan' | 'sinh' | 'cosh' | 'tanh' | 'exp' | 'ln' | 'sqrt';

export const FUNCTIONS: readonly FnName[] = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'exp', 'ln', 'sqrt'];

export interface Node {
  readonly id: number;
  readonly kind: Kind;
  readonly num: Num | null;
  readonly constant: 'pi' | 'e' | null;
  readonly name: string;
  readonly fn: FnName | null;
  readonly left: Node | null;
  readonly right: Node | null;
  /** Nodes of the tree, counting shared sub-trees each time (saturates). */
  readonly size: number;
  readonly depth: number;
  /** Bit k set: the letter 'a' + k occurs. */
  readonly letters: number;
}

export class LimitExceeded extends Error {
  constructor() {
    super('the expression grew beyond the size limit');
  }
}

// ---- The node pool ----------------------------------------------------------------------------

let pool = new Map<string, Node>();
let nextId = 1;
let generation = 0;
let budget = Infinity;

/** Forgets every node: all Exprs created before are stale (their ids are never reused). */
export function resetPool(): void {
  pool = new Map();
  generation++;
}

export function poolGeneration(): number {
  return generation;
}

export function poolSize(): number {
  return pool.size;
}

/** Runs `body` allowing at most `maxNew` new nodes; throws LimitExceeded beyond that. */
export function withBudget<T>(maxNew: number, body: () => T): T {
  const outer = budget;
  budget = maxNew;
  try {
    return body();
  } finally {
    budget = outer;
  }
}

const SIZE_CAP = 2 ** 60;

function numKey(n: Num): string {
  return n.exact ? `${n.num}/${n.den}` : `r${Object.is(n.value, -0) ? '-0' : n.value}`;
}

function intern(
  kind: Kind,
  payload: { num?: Num; constant?: 'pi' | 'e'; name?: string; fn?: FnName },
  left: Node | null,
  right: Node | null,
): Node {
  const key = `${kind}|${payload.num ? numKey(payload.num) : ''}|${payload.constant ?? ''}|${payload.name ?? ''}|${payload.fn ?? ''}|${left?.id ?? 0}|${right?.id ?? 0}`;
  const found = pool.get(key);
  if (found) return found;
  if (budget !== Infinity) {
    if (budget <= 0) throw new LimitExceeded();
    budget--;
  }
  let size = 1;
  let depth = 1;
  let letters = 0;
  if (kind === 'variable' && payload.name && payload.name >= 'a' && payload.name <= 'z') letters = 1 << (payload.name.charCodeAt(0) - 97);
  for (const child of [left, right]) {
    if (!child) continue;
    size = Math.min(SIZE_CAP, size + child.size);
    depth = Math.max(depth, child.depth + 1);
    letters |= child.letters;
  }
  const node: Node = {
    id: nextId++,
    kind,
    num: payload.num ?? null,
    constant: payload.constant ?? null,
    name: payload.name ?? 'x',
    fn: payload.fn ?? null,
    left,
    right,
    size,
    depth,
    letters,
  };
  pool.set(key, node);
  return node;
}

// ---- Builders ---------------------------------------------------------------------------------

export const number = (value: Num | number): Node => intern('number', { num: typeof value === 'number' ? Num.int(value) : value }, null, null);
export const real = (value: number): Node => number(Num.real(value));
export const constant = (c: 'pi' | 'e'): Node => intern('constant', { constant: c }, null, null);
export const variable = (name: string): Node => intern('variable', { name }, null, null);
export const negate = (a: Node): Node => intern('negate', {}, a, null);
export const add = (a: Node, b: Node): Node => intern('add', {}, a, b);
export const subtract = (a: Node, b: Node): Node => intern('subtract', {}, a, b);
export const multiply = (a: Node, b: Node): Node => intern('multiply', {}, a, b);
export const divide = (a: Node, b: Node): Node => intern('divide', {}, a, b);
export const power = (a: Node, b: Node): Node => intern('power', {}, a, b);
export const call = (fn: FnName, a: Node): Node => intern('function', { fn }, a, null);

// ---- Queries ----------------------------------------------------------------------------------

export function dependsOn(e: Node, v = 'x'): boolean {
  if (v < 'a' || v > 'z' || v.length !== 1) return false;
  return ((e.letters >> (v.charCodeAt(0) - 97)) & 1) !== 0;
}

export const isNumber = (e: Node, value: number): boolean => e.kind === 'number' && e.num!.is(value);

export const nodeCount = (e: Node): number => e.size;

export function distinctNodes(e: Node): number {
  const seen = new Set<Node>();
  const pending = [e];
  while (pending.length) {
    const n = pending.pop()!;
    if (seen.has(n)) continue;
    seen.add(n);
    if (n.left) pending.push(n.left);
    if (n.right) pending.push(n.right);
  }
  return seen.size;
}

export type Bindings = Record<string, number>;

export function applyFunction(f: FnName, u: number): number {
  switch (f) {
    case 'sin': return Math.sin(u);
    case 'cos': return Math.cos(u);
    case 'tan': return Math.tan(u);
    case 'asin': return Math.asin(u);
    case 'acos': return Math.acos(u);
    case 'atan': return Math.atan(u);
    case 'sinh': return Math.sinh(u);
    case 'cosh': return Math.cosh(u);
    case 'tanh': return Math.tanh(u);
    case 'exp': return Math.exp(u);
    case 'ln': return u < 0 ? NaN : Math.log(u);
    case 'sqrt': return u < 0 ? NaN : Math.sqrt(u);
  }
}

/** Value at x with IEEE semantics: outside the domain the result is NaN or an infinity. */
export function evaluate(e: Node, x: number, bindings: Bindings = {}, variableName = 'x'): number {
  switch (e.kind) {
    case 'number': return e.num!.value;
    case 'constant': return e.constant === 'pi' ? Math.PI : Math.E;
    case 'variable': return e.name === variableName ? x : (bindings[e.name] ?? 0);
    case 'negate': return -evaluate(e.left!, x, bindings, variableName);
    case 'function': return applyFunction(e.fn!, evaluate(e.left!, x, bindings, variableName));
    default: break;
  }
  const a = evaluate(e.left!, x, bindings, variableName);
  const b = evaluate(e.right!, x, bindings, variableName);
  switch (e.kind) {
    case 'add': return a + b;
    case 'subtract': return a - b;
    case 'multiply': return a * b;
    case 'divide': return a / b;
    case 'power': return Math.pow(a, b);
    default: return NaN;
  }
}
