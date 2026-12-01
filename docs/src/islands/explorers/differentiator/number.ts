/**
 * Numbers of the expression tree, as in the C++ project (src/number.cpp): exact rationals while the
 * numerator and denominator fit in 64-bit integers, doubles otherwise. Keeping 1/3 exact lets the
 * derivative of x^(1/3) print as (1/3) x^(-2/3) instead of 0.3333 x^(-0.6667).
 */

const MAX = (1n << 63n) - 1n;

function gcd(a: bigint, b: bigint): bigint {
  if (a < 0n) a = -a;
  if (b < 0n) b = -b;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

export class Num {
  private constructor(
    readonly exact: boolean,
    readonly num: bigint,
    readonly den: bigint,
    readonly value: number,
  ) {}

  /** An inexact number (a double). */
  static real(value: number): Num {
    return new Num(false, 0n, 1n, value);
  }

  static int(n: number | bigint): Num {
    const b = typeof n === 'bigint' ? n : BigInt(Math.trunc(n));
    return new Num(true, b, 1n, Number(b));
  }

  /** Reduced p/q when both fit in 64 bits, otherwise null. */
  static rational(p: bigint, q: bigint): Num | null {
    if (q === 0n) return null;
    if (q < 0n) {
      p = -p;
      q = -q;
    }
    const g = gcd(p, q);
    if (g > 1n) {
      p /= g;
      q /= g;
    }
    if (p > MAX || p < -MAX || q > MAX) return null;
    return new Num(true, p, q, Number(p) / Number(q));
  }

  /** Exact value of a decimal literal such as "0.25" or "1e-3" when it fits, otherwise the double. */
  static fromLiteral(text: string, parsed: number): Num {
    let numerator = 0n;
    let denominator = 1n;
    let i = 0;
    let digits = 0;
    let seenPoint = false;
    for (; i < text.length; i++) {
      const c = text[i]!;
      if (c === '.') {
        if (seenPoint) return Num.real(parsed);
        seenPoint = true;
        continue;
      }
      if (c < '0' || c > '9') break;
      if (++digits > 18) return Num.real(parsed);
      numerator = numerator * 10n + BigInt(c.charCodeAt(0) - 48);
      if (seenPoint) denominator *= 10n;
    }
    if (i < text.length) {
      if (text[i] !== 'e' && text[i] !== 'E') return Num.real(parsed);
      const exponent = parseInt(text.slice(i + 1), 10);
      if (!Number.isFinite(exponent) || exponent > 18 || exponent < -18) return Num.real(parsed);
      for (let k = 0; k < Math.abs(exponent); k++) {
        if (exponent > 0) numerator *= 10n;
        else denominator *= 10n;
      }
    }
    return Num.rational(numerator, denominator) ?? Num.real(parsed);
  }

  /** Rational p/q with q <= maxDenominator within a relative 1e-12 of `value`, if there is one. */
  static approximate(value: number, maxDenominator = 10000): Num {
    if (!Number.isFinite(value) || Math.abs(value) > 1e15) return Num.real(value);
    const target = Math.abs(value);
    let rest = target;
    let hPrev = 1;
    let h = Math.floor(rest);
    let kPrev = 0;
    let k = 1;
    for (let step = 0; step < 40; step++) {
      const candidate = h / k;
      if (Math.abs(candidate - target) <= 1e-12 * Math.max(1, target)) {
        const exact = Num.rational(BigInt(value < 0 ? -h : h), BigInt(k));
        if (exact) return exact;
        break;
      }
      const fraction = rest - Math.floor(rest);
      if (fraction < 1e-15) break;
      rest = 1 / fraction;
      const a = Math.floor(rest);
      const hNext = a * h + hPrev;
      const kNext = a * k + kPrev;
      if (kNext > maxDenominator) break;
      hPrev = h;
      h = hNext;
      kPrev = k;
      k = kNext;
    }
    return Num.real(value);
  }

  get isInteger(): boolean {
    return this.exact && this.den === 1n;
  }

  is(n: number): boolean {
    return this.exact ? this.den === 1n && this.num === BigInt(n) : this.value === n;
  }

  get isNegative(): boolean {
    return this.value < 0;
  }

  get isFinite(): boolean {
    return Number.isFinite(this.value);
  }

  neg(): Num {
    if (this.exact) return new Num(true, -this.num, this.den, -this.value);
    return Num.real(-this.value);
  }

  add(b: Num): Num {
    if (this.exact && b.exact) {
      const r = Num.rational(this.num * b.den + b.num * this.den, this.den * b.den);
      if (r) return r;
    }
    return Num.real(this.value + b.value);
  }

  sub(b: Num): Num {
    return this.add(b.neg());
  }

  mul(b: Num): Num {
    if (this.exact && b.exact) {
      const r = Num.rational(this.num * b.num, this.den * b.den);
      if (r) return r;
    }
    return Num.real(this.value * b.value);
  }

  div(b: Num): Num {
    if (this.exact && b.exact && b.num !== 0n) {
      const r = Num.rational(this.num * b.den, this.den * b.num);
      if (r) return r;
    }
    return Num.real(this.value / b.value);
  }

  pow(exponent: Num): Num {
    if (this.exact && exponent.isInteger && exponent.num >= -64n && exponent.num <= 64n && !(this.num === 0n && exponent.num < 0n)) {
      let result: Num = Num.int(1);
      let base: Num = this;
      let e = exponent.num < 0n ? -exponent.num : exponent.num;
      while (e > 0n) {
        if (e & 1n) result = result.mul(base);
        e >>= 1n;
        if (e > 0n) base = base.mul(base);
        if (!result.exact || !base.exact) return Num.real(Math.pow(this.value, exponent.value));
      }
      return exponent.num < 0n ? Num.int(1).div(result) : result;
    }
    return Num.real(Math.pow(this.value, exponent.value));
  }

  /** Same value; exact numbers compare exactly, inexact ones by their double. */
  equals(b: Num): boolean {
    if (this.exact && b.exact) return this.num === b.num && this.den === b.den;
    return this.value === b.value;
  }
}
