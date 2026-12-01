/**
 * The number theory of Number_Theory/src/core/NumberTheoryEngine: Euclid's algorithm with Bezout
 * coefficients, modular inverse, square-and-multiply (from the lowest bit up), the sieve of
 * Eratosthenes (from p squared), Euler's totient and the multiplication circle. Integers are
 * BigInt where they can be large, so results stay exact. No DOM access.
 */

export interface EuclidRow {
  /** Step number, from 1. */
  i: number;
  /** The dividend and divisor: a_i = q * b_i + r. */
  a: bigint;
  b: bigint;
  q: bigint;
  r: bigint;
  /** Bezout coefficients of the remainder: r = a0 * s + b0 * t. */
  s: bigint;
  t: bigint;
}

export interface EuclidResult {
  a: bigint;
  b: bigint;
  gcd: bigint;
  /** a x + b y = gcd */
  x: bigint;
  y: bigint;
  rows: EuclidRow[];
}

/** Extended Euclidean algorithm for a, b >= 0, recording every division. */
export function extendedEuclid(a: bigint, b: bigint): EuclidResult {
  if (a < 0n || b < 0n) throw new RangeError('a and b must be non-negative');
  let r0 = a;
  let r1 = b;
  let s0 = 1n;
  let s1 = 0n;
  let t0 = 0n;
  let t1 = 1n;
  const rows: EuclidRow[] = [];
  let i = 1;
  while (r1 !== 0n) {
    const q = r0 / r1;
    const r = r0 - q * r1;
    const s = s0 - q * s1;
    const t = t0 - q * t1;
    rows.push({ i: i++, a: r0, b: r1, q, r, s, t });
    r0 = r1;
    r1 = r;
    s0 = s1;
    s1 = s;
    t0 = t1;
    t1 = t;
  }
  return { a, b, gcd: r0, x: s0, y: t0, rows };
}

export function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

/** The inverse of a modulo m in [0, m), or null when gcd(a, m) != 1. */
export function modInverse(a: bigint, m: bigint): bigint | null {
  if (m <= 0n) return null;
  const e = extendedEuclid(((a % m) + m) % m, m);
  if (e.gcd !== 1n) return null;
  return ((e.x % m) + m) % m;
}

export interface PowStep {
  bit: number;
  /** Value of the bit of the exponent at this step. */
  set: boolean;
  /** b^(2^bit) mod m, the base before squaring. */
  base: bigint;
  /** Running result after this step. */
  result: bigint;
}

export interface PowResult {
  value: bigint;
  bits: string;
  steps: PowStep[];
}

/** Square-and-multiply from the lowest bit up: result *= base when the bit is 1, then base = base^2 mod m. */
export function modPowSteps(base: bigint, exp: bigint, mod: bigint): PowResult {
  if (mod <= 0n) throw new RangeError('the modulus must be positive');
  if (exp < 0n) throw new RangeError('the exponent must be non-negative');
  let b = ((base % mod) + mod) % mod;
  let result = 1n % mod;
  const steps: PowStep[] = [];
  let e = exp;
  for (let bit = 0; e > 0n; bit++) {
    const set = (e & 1n) === 1n;
    if (set) result = (result * b) % mod;
    steps.push({ bit, set, base: b, result });
    b = (b * b) % mod;
    e >>= 1n;
  }
  return { value: result, bits: exp.toString(2), steps };
}

// ---- Sieve of Eratosthenes ---------------------------------------------------------------

export interface SieveEvent {
  /** The prime whose multiples are being crossed out. */
  p: number;
  /** The multiple crossed out. */
  m: number;
}

/** All crossing-out events in order: for each prime p with p*p <= n, the multiples p*p, p*p+p, ... */
export function sieveEvents(n: number): { events: SieveEvent[]; primes: number[] } {
  const composite = new Uint8Array(n + 1);
  const events: SieveEvent[] = [];
  for (let p = 2; p * p <= n; p++) {
    if (composite[p]) continue;
    for (let m = p * p; m <= n; m += p) {
      events.push({ p, m });
      composite[m] = 1;
    }
  }
  const primes: number[] = [];
  for (let k = 2; k <= n; k++) if (!composite[k]) primes.push(k);
  return { events, primes };
}

export function primesUpTo(n: number): number[] {
  return sieveEvents(n).primes;
}

// ---- Euler's totient ---------------------------------------------------------------------

export function factorise(n: number): { p: number; e: number }[] {
  const out: { p: number; e: number }[] = [];
  let m = n;
  for (let p = 2; p * p <= m; p++) {
    if (m % p) continue;
    let e = 0;
    while (m % p === 0) {
      m /= p;
      e++;
    }
    out.push({ p, e });
  }
  if (m > 1) out.push({ p: m, e: 1 });
  return out;
}

/** phi(n) = n prod (1 - 1/p), computed with integers only. */
export function totient(n: number): number {
  let r = n;
  for (const { p } of factorise(n)) r = (r / p) * (p - 1);
  return n === 1 ? 1 : r;
}

/** phi(1..n) by a sieve; index 0 is unused. */
export function totientTable(n: number): Int32Array {
  const phi = new Int32Array(n + 1);
  for (let i = 0; i <= n; i++) phi[i] = i;
  for (let p = 2; p <= n; p++) {
    if (phi[p] !== p) continue;
    for (let m = p; m <= n; m += p) phi[m] = (phi[m]! / p) * (p - 1);
  }
  return phi;
}

/** Residues in 1..n coprime to n. */
export function coprimeResidues(n: number): number[] {
  const out: number[] = [];
  const g = (a: number, b: number): number => (b ? g(b, a % b) : a);
  for (let k = 1; k <= n; k++) if (g(k, n) === 1) out.push(k);
  return out;
}

// ---- Multiplication circle ---------------------------------------------------------------

/** Multiplicative order of k modulo n (k coprime to n), or 0 when it is undefined. */
export function multiplicativeOrder(k: number, n: number): number {
  if (n < 2) return 0;
  const g = (a: number, b: number): number => (b ? g(b, a % b) : a);
  if (g(k % n, n) !== 1) return 0;
  let x = k % n;
  let order = 1;
  while (x !== 1 % n) {
    x = (x * k) % n;
    order++;
    if (order > n) return 0;
  }
  return order;
}
