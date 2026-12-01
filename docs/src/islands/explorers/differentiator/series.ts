/**
 * Taylor coefficients by arithmetic on truncated power series (src/series.cpp). Every
 * sub-expression is evaluated as a polynomial in t = x - a truncated after t^n: a constant c is
 * (c, 0, ...), x is (a, 1, 0, ...), and each operation has a recurrence for the coefficients of its
 * result (Cauchy product, quotient by long division, exp/ln/sin/cos/... from the differential
 * equations they satisfy). The coefficients are f^(k)(a)/k! without building the k-th derivative.
 */
import { dependsOn, type Bindings, type Node } from './expr';

type Series = number[];

export const MAX_SERIES_ORDER = 20;

const constantSeries = (c: number, size: number): Series => {
  const s = new Array<number>(size).fill(0);
  s[0] = c;
  return s;
};

const undefinedSeries = (size: number): Series => new Array<number>(size).fill(NaN);

// Terms with a zero factor are skipped, so that an infinite constant times the zero higher
// coefficients of a constant stays 0 instead of becoming NaN.
const times = (a: number, b: number) => (a === 0 || b === 0 ? 0 : a * b);

function product(u: Series, v: Series): Series {
  const w = new Array<number>(u.length).fill(0);
  for (let k = 0; k < w.length; k++) for (let j = 0; j <= k; j++) w[k]! += times(u[j]!, v[k - j]!);
  return w;
}

/** q = u / v by long division: q_k = (u_k - sum_{j>=1} v_j q_{k-j}) / v_0 */
function quotient(u: Series, v: Series): Series {
  if (v[0] === 0) {
    const q = undefinedSeries(u.length);
    q[0] = u[0]! / v[0]!;
    return q;
  }
  const q = new Array<number>(u.length).fill(0);
  for (let k = 0; k < q.length; k++) {
    let sum = u[k]!;
    for (let j = 1; j <= k; j++) sum -= v[j]! * q[k - j]!;
    q[k] = sum / v[0]!;
  }
  return q;
}

/** w with w' = u' g for a known series g: w_k = (1/k) sum_{j=1}^{k} j u_j g_{k-j} */
function integrateStep(u: Series, g: Series, k: number): number {
  let sum = 0;
  for (let j = 1; j <= k; j++) sum += j * times(u[j]!, g[k - j]!);
  return sum / k;
}

function expSeries(u: Series): Series {
  const w = new Array<number>(u.length).fill(0);
  w[0] = Math.exp(u[0]!);
  for (let k = 1; k < w.length; k++) w[k] = integrateStep(u, w, k); // w' = u' w
  return w;
}

function lnSeries(u: Series): Series {
  if (!(u[0]! > 0)) {
    const w = undefinedSeries(u.length);
    w[0] = u[0] === 0 ? -Infinity : NaN;
    return w;
  }
  const w = new Array<number>(u.length).fill(0);
  w[0] = Math.log(u[0]!);
  for (let k = 1; k < w.length; k++) {
    // u w' = u'
    let sum = 0;
    for (let j = 1; j < k; j++) sum += j * w[j]! * u[k - j]!;
    w[k] = (u[k]! - sum / k) / u[0]!;
  }
  return w;
}

/** sin and cos (sign = -1) or sinh and cosh (sign = +1) together: s' = u' c, c' = sign u' s */
function trigPair(u: Series, sign: number): [Series, Series] {
  const s = new Array<number>(u.length).fill(0);
  const c = new Array<number>(u.length).fill(0);
  s[0] = sign < 0 ? Math.sin(u[0]!) : Math.sinh(u[0]!);
  c[0] = sign < 0 ? Math.cos(u[0]!) : Math.cosh(u[0]!);
  for (let k = 1; k < u.length; k++) {
    s[k] = integrateStep(u, c, k);
    c[k] = sign * integrateStep(u, s, k);
  }
  return [s, c];
}

/** tan (sign = +1) or tanh (sign = -1): t' = u' (1 + sign t^2) */
function tanSeries(u: Series, sign: number): Series {
  const t = new Array<number>(u.length).fill(0);
  const w = new Array<number>(u.length).fill(0);
  t[0] = sign > 0 ? Math.tan(u[0]!) : Math.tanh(u[0]!);
  w[0] = 1 + sign * t[0] * t[0];
  for (let k = 1; k < u.length; k++) {
    t[k] = integrateStep(u, w, k);
    let square = 0;
    for (let i = 0; i <= k; i++) square += t[i]! * t[k - i]!;
    w[k] = sign * square;
  }
  return t;
}

function sqrtSeries(u: Series): Series {
  if (u.every((c) => c === 0)) return new Array<number>(u.length).fill(0);
  if (!(u[0]! > 0)) {
    const w = undefinedSeries(u.length);
    if (u[0] === 0) w[0] = 0; // defined, but not differentiable
    return w;
  }
  const w = new Array<number>(u.length).fill(0);
  w[0] = Math.sqrt(u[0]!);
  for (let k = 1; k < w.length; k++) {
    // w^2 = u
    let sum = u[k]!;
    for (let j = 1; j < k; j++) sum -= w[j]! * w[k - j]!;
    w[k] = sum / (2 * w[0]);
  }
  return w;
}

/** u^r for a constant r */
function powerConstant(u: Series, r: number): Series {
  const size = u.length;
  let constantBase = true;
  for (let k = 1; k < size; k++) constantBase = constantBase && u[k] === 0;
  if (constantBase) return constantSeries(Math.pow(u[0]!, r), size);
  if (r === Math.round(r) && Math.abs(r) <= 64) {
    let result = constantSeries(1, size);
    let base = u;
    let e = Math.abs(r);
    while (e > 0) {
      if (e & 1) result = product(result, base);
      e >>= 1;
      if (e > 0) base = product(base, base);
    }
    return r < 0 ? quotient(constantSeries(1, size), result) : result;
  }
  if (u[0] === 0) {
    const w = undefinedSeries(size);
    w[0] = Math.pow(u[0], r);
    return w;
  }
  const w = new Array<number>(size).fill(0);
  w[0] = Math.pow(u[0]!, r); // NaN for u_0 < 0
  for (let k = 1; k < size; k++) {
    // u w' = r u' w
    let sum = 0;
    for (let j = 1; j <= k; j++) sum += ((r + 1) * j - k) * u[j]! * w[k - j]!;
    w[k] = sum / (k * u[0]!);
  }
  return w;
}

/** The series of 1 / sqrt(1 - u^2) or 1 / (1 + u^2), used by asin, acos and atan. */
function arcFactor(u: Series, tangent: boolean): Series {
  const size = u.length;
  const square = product(u, u);
  const inner = new Array<number>(size).fill(0);
  for (let k = 0; k < size; k++) inner[k] = (tangent ? 1 : -1) * square[k]!;
  inner[0]! += 1;
  return tangent ? quotient(constantSeries(1, size), inner) : powerConstant(inner, -0.5);
}

export function taylorCoefficients(f: Node, a: number, order: number, bindings: Bindings = {}): number[] {
  if (order < 0) order = 0;
  const size = order + 1;
  const memo = new Map<Node, Series>();

  const expand = (e: Node): Series => {
    const cached = memo.get(e);
    if (cached) return cached;
    const s = expandNode(e);
    memo.set(e, s);
    return s;
  };

  const expandNode = (e: Node): Series => {
    switch (e.kind) {
      case 'number': return constantSeries(e.num!.value, size);
      case 'constant': return constantSeries(e.constant === 'pi' ? Math.PI : Math.E, size);
      case 'variable': {
        if (e.name !== 'x') return constantSeries(bindings[e.name] ?? 0, size);
        const s = constantSeries(a, size);
        if (size > 1) s[1] = 1;
        return s;
      }
      case 'negate': return expand(e.left!).map((c) => -c);
      case 'function': break;
      default: {
        const u = expand(e.left!);
        const v = expand(e.right!);
        switch (e.kind) {
          case 'add': return u.map((c, k) => c + v[k]!);
          case 'subtract': return u.map((c, k) => c - v[k]!);
          case 'multiply': return product(u, v);
          case 'divide': return quotient(u, v);
          case 'power':
            if (!dependsOn(e.right!, 'x')) return powerConstant(u, v[0]!);
            return expSeries(product(v, lnSeries(u))); // u^v = exp(v ln u)
          default: return undefinedSeries(size);
        }
      }
    }
    const u = expand(e.left!);
    switch (e.fn!) {
      case 'sin': return trigPair(u, -1)[0];
      case 'cos': return trigPair(u, -1)[1];
      case 'sinh': return trigPair(u, 1)[0];
      case 'cosh': return trigPair(u, 1)[1];
      case 'tan': return tanSeries(u, 1);
      case 'tanh': return tanSeries(u, -1);
      case 'exp': return expSeries(u);
      case 'ln': return lnSeries(u);
      case 'sqrt': return sqrtSeries(u);
      case 'asin':
      case 'acos':
      case 'atan': {
        const g = arcFactor(u, e.fn === 'atan');
        const w = new Array<number>(size).fill(0);
        w[0] = e.fn === 'asin' ? Math.asin(u[0]!) : e.fn === 'acos' ? Math.acos(u[0]!) : Math.atan(u[0]!);
        const sign = e.fn === 'acos' ? -1 : 1;
        for (let k = 1; k < size; k++) w[k] = sign * integrateStep(u, g, k);
        return w;
      }
    }
  };

  return expand(f);
}

export type TangentCase = 'line' | 'vertical' | 'undefined-value' | 'undefined-slope';

export function tangentCase(value: number, slope: number): TangentCase {
  if (!Number.isFinite(value)) return 'undefined-value';
  if (Number.isNaN(slope)) return 'undefined-slope';
  if (!Number.isFinite(slope)) return 'vertical';
  return 'line';
}
