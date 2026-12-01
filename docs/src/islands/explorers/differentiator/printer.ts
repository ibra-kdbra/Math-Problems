/**
 * Printing as plain text (the program's console output) and as TeX, ported from src/printer.cpp
 * and src/precedence.hpp: a child printed where a stronger binding is needed gets brackets.
 */
import { Num } from './number';
import { number, type FnName, type Node } from './expr';

// 1 sum, 2 leading minus, 3 product, 4 power, 5 atom.
const SUM = 1;
const SIGN = 2;
const PRODUCT = 3;
const POWER = 4;
const ATOM = 5;

/** C's "%.<p>g": p significant digits, trailing zeros removed, exponent form when it is < -4 or >= p. */
export function formatG(v: number, p: number): string {
  if (Number.isNaN(v)) return 'nan';
  if (!Number.isFinite(v)) return v < 0 ? '-inf' : 'inf';
  if (v === 0) return Object.is(v, -0) ? '-0' : '0';
  const [mantissa, exponentText] = v.toExponential(p - 1).split('e') as [string, string];
  const x = parseInt(exponentText, 10);
  const strip = (s: string) => (s.includes('.') ? s.replace(/\.?0+$/, '') : s);
  if (x < -4 || x >= p) {
    const ax = Math.abs(x);
    return `${strip(mantissa)}e${x < 0 ? '-' : '+'}${ax < 10 ? '0' : ''}${ax}`;
  }
  return strip(v.toFixed(Math.max(0, p - 1 - x)));
}

export function usesExponent(v: number): boolean {
  return formatG(v, 15).includes('e');
}

function numberLevel(n: Num, tex: boolean): number {
  if (n.isNegative) return SIGN;
  if (tex && !n.exact && Number.isFinite(n.value) && n.value !== Math.round(n.value) && usesExponent(n.value)) return PRODUCT;
  return ATOM;
}

/** `tex` is true for the typeset form, where a quotient is a fraction and exp(u) a power. */
function level(e: Node, tex: boolean): number {
  switch (e.kind) {
    case 'number': return numberLevel(e.num!, tex);
    case 'constant':
    case 'variable': return ATOM;
    case 'negate': return SIGN;
    case 'add':
    case 'subtract': return SUM;
    case 'multiply': return PRODUCT;
    case 'divide': return tex ? ATOM : PRODUCT;
    case 'power': return POWER;
    case 'function': return tex && e.fn === 'exp' ? POWER : ATOM;
  }
}

function startsWithMinus(e: Node): boolean {
  switch (e.kind) {
    case 'negate': return true;
    case 'number': return e.num!.isNegative;
    case 'add':
    case 'subtract': return startsWithMinus(e.left!);
    default: return false;
  }
}

const isNegativeNumber = (e: Node) => e.kind === 'number' && e.num!.isNegative;

const TEX_FUNCTION: Partial<Record<FnName, string>> = {
  sin: '\\sin',
  cos: '\\cos',
  tan: '\\tan',
  asin: '\\arcsin',
  acos: '\\arccos',
  atan: '\\arctan',
  sinh: '\\sinh',
  cosh: '\\cosh',
  tanh: '\\tanh',
  ln: '\\ln',
};

export function numberTex(n: Num): string {
  const v = n.value;
  if (n.exact) {
    if (n.den === 1n) return n.num.toString();
    const p = n.num < 0n ? -n.num : n.num;
    return `${n.isNegative ? '-' : ''}\\frac{${p}}{${n.den}}`;
  }
  if (Number.isNaN(v)) return '\\mathrm{NaN}';
  if (!Number.isFinite(v)) return v < 0 ? '-\\infty' : '\\infty';
  const text = formatG(v, 15);
  const e = text.indexOf('e');
  if (e < 0) return text;
  return `${text.slice(0, e)}\\cdot10^{${parseInt(text.slice(e + 1), 10)}}`;
}

export function numberText(n: Num): string {
  if (n.exact) {
    if (n.den === 1n) return n.num.toString();
    return `(${n.num}/${n.den})`;
  }
  for (let digits = 15; digits < 17; digits++) {
    const text = formatG(n.value, digits);
    if (Number(text) === n.value) return text;
  }
  return formatG(n.value, 17);
}

class Printer {
  constructor(private readonly tex: boolean) {}

  print(e: Node, need: number): string {
    const body = this.bare(e);
    return level(e, this.tex) < need ? `(${body})` : body;
  }

  private bare(e: Node): string {
    const tex = this.tex;
    switch (e.kind) {
      case 'number': return tex ? numberTex(e.num!) : numberText(e.num!);
      case 'constant': return e.constant === 'pi' ? (tex ? '\\pi' : 'pi') : 'e';
      case 'variable': return e.name;
      case 'negate': return `-${this.print(e.left!, PRODUCT)}`;
      case 'add': return this.sum(e);
      case 'subtract': return `${this.print(e.left!, SUM)}-${this.print(e.right!, PRODUCT)}`;
      case 'multiply': return this.product(e);
      case 'divide':
        if (tex) return `\\frac{${this.print(e.left!, 0)}}{${this.print(e.right!, 0)}}`;
        return `${this.print(e.left!, PRODUCT)}/${this.print(e.right!, POWER)}`;
      case 'power': return this.power(e);
      case 'function': return this.fn(e);
    }
  }

  private sum(e: Node): string {
    const left = this.print(e.left!, SUM);
    const right = e.right!;
    if (right.kind === 'negate') return `${left}-${this.print(right.left!, PRODUCT)}`;
    if (isNegativeNumber(right)) return `${left}-${this.print(number(right.num!.neg()), PRODUCT)}`;
    const flat = (right.kind === 'add' || right.kind === 'subtract') && !startsWithMinus(right);
    return `${left}+${this.print(right, flat ? SUM : SIGN)}`;
  }

  private product(e: Node): string {
    const left = this.print(e.left!, PRODUCT);
    const right = this.print(e.right!, PRODUCT);
    if (!this.tex) return `${left}*${right}`;
    const first = right[0]!;
    const isDigit = (c: string) => c >= '0' && c <= '9';
    const isAlpha = (c: string) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
    const digitNext = isDigit(first) || first === '.';
    const afterDigit = isDigit(left[left.length - 1]!) && first === 'e';
    const afterCommand = left.endsWith('\\pi') && isAlpha(first);
    if (digitNext || afterDigit) return left + (isAlpha(first) ? '\\cdot ' : '\\cdot') + right;
    if (afterCommand) return `${left} ${right}`;
    return left + right;
  }

  private power(e: Node): string {
    const base = e.left!;
    const simple =
      base.kind === 'variable' ||
      base.kind === 'constant' ||
      (!this.tex && base.kind === 'function') ||
      (base.kind === 'number' && !base.num!.isNegative && (!base.num!.exact || base.num!.isInteger) && level(base, this.tex) === ATOM);
    const shown = simple ? this.bare(base) : `(${this.bare(base)})`;
    if (this.tex) return `${shown}^{${this.print(e.right!, 0)}}`;
    return `${shown}^${this.print(e.right!, POWER)}`;
  }

  private fn(e: Node): string {
    if (!this.tex) return `${e.fn}(${this.print(e.left!, 0)})`;
    if (e.fn === 'exp') return `e^{${this.print(e.left!, 0)}}`;
    if (e.fn === 'sqrt') return `\\sqrt{${this.print(e.left!, 0)}}`;
    return `${TEX_FUNCTION[e.fn!]}(${this.print(e.left!, 0)})`;
  }
}

export const toTex = (e: Node): string => new Printer(true).print(e, 0);
export const toText = (e: Node): string => new Printer(false).print(e, 0);

export function derivativeTex(order: number): string {
  if (order === 0) return 'f(x)';
  if (order === 1) return "f'(x)";
  if (order === 2) return "f''(x)";
  if (order === 3) return "f'''(x)";
  return `f^{(${order})}(x)`;
}
