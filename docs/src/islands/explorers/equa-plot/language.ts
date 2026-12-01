/**
 * Equa Plot's formula language (src/expression.cpp): tokenizer, recursive-descent parser with the same
 * grammar and error messages, and an evaluator. The C++ program compiles to register bytecode; here the
 * syntax tree is compiled to closures, which gives the same values (IEEE semantics, truth of NaN,
 * floored modulo, loops limited to 2000 passes in total per evaluation, NaN for a conditional without
 * an else) at a speed that is plenty for plotting.
 */
import { erf, erfc, lgamma, tgamma } from './special';

export const MAX_FORMULA_LENGTH = 4096;
export const MAX_LOOP_ITERATIONS = 2000;
const MAX_NODES = 20000;
const MAX_VARIABLES = 32;
const MAX_VARARGS = 32;
const MAX_NESTING = 256;

export interface Parameter {
  name: string;
  value: number;
}

export interface CompileError {
  /** Offset in the text (0-based). */
  position: number;
  message: string;
}

export type Compiled = { ok: true; fn: (x: number) => number } | { ok: false; error: CompileError };

// ---- scalar semantics -------------------------------------------------------------------------

/** A condition is true when it is neither 0 nor NaN, so a domain error never counts as true. */
const truth = (v: number) => v !== 0 && v === v;
const flag = (b: boolean) => (b ? 1 : 0);
/** Floored modulo: the result has the sign of the divisor. */
const flooredMod = (a: number, b: number) => a - b * Math.floor(a / b);

function median3(a: number, b: number, c: number): number {
  if (Number.isNaN(a) || Number.isNaN(b) || Number.isNaN(c)) return NaN;
  return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
}

function iclamp(lo: number, v: number, hi: number): number {
  if (Number.isNaN(lo) || Number.isNaN(v) || Number.isNaN(hi)) return NaN;
  if (v <= lo || v >= hi) return v;
  return v - lo < hi - v ? lo : hi;
}

function inrange(lo: number, v: number, hi: number): number {
  return flag(v >= Math.min(lo, hi) && v <= Math.max(lo, hi));
}

/** a^b with C's std::pow special cases (pow(1, NaN) = 1, pow(-1, inf) = 1); squares and cubes multiplied out. */
export function power(a: number, b: number): number {
  if (b === 2) return a * a;
  if (b === 3) return a * a * a;
  if (a === 1) return 1;
  if (a === -1 && (b === Infinity || b === -Infinity)) return 1;
  return Math.pow(a, b);
}

const sign = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : v);
const frac = (v: number) => v - Math.trunc(v);
const sinc = (v: number) => (v === 0 ? 1 : Math.sin(v) / v);
const ncdf = (v: number) => 0.5 * erfc(-v * Math.SQRT1_2);
const round = (v: number) => (v < 0 ? -Math.floor(-v + 0.5) : Math.floor(v + 0.5));

function nthRoot(v: number, n: number): number {
  if (v < 0 && n === Math.floor(n) && n % 2 !== 0) return -Math.pow(-v, 1 / n);
  return Math.pow(v, 1 / n);
}

function roundDigits(v: number, digits: number): number {
  if (!(Math.abs(digits) <= 15)) return NaN;
  const scale = Math.pow(10, Math.trunc(digits));
  return round(v * scale) / scale;
}

function nearlyEqual(a: number, b: number): number {
  const scale = Math.max(1, Math.abs(a), Math.abs(b));
  return flag(Math.abs(a - b) <= 1e-9 * scale);
}

type VarKind = 'sum' | 'avg' | 'min' | 'max' | 'mul' | 'mand' | 'mor' | 'median' | 'sumsq';

function evalVararg(kind: VarKind, v: number[]): number {
  const n = v.length;
  switch (kind) {
    case 'sum': {
      let s = 0;
      for (let i = 0; i < n; i++) s += v[i]!;
      return s;
    }
    case 'avg': {
      let s = 0;
      for (let i = 0; i < n; i++) s += v[i]!;
      return s / n;
    }
    case 'sumsq': {
      let s = 0;
      for (let i = 0; i < n; i++) s += v[i]! * v[i]!;
      return s;
    }
    case 'mul': {
      let p = 1;
      for (let i = 0; i < n; i++) p *= v[i]!;
      return p;
    }
    case 'min':
    case 'max': {
      let m = v[0]!;
      for (let i = 0; i < n; i++) {
        if (Number.isNaN(v[i]!)) return NaN;
        m = kind === 'min' ? Math.min(m, v[i]!) : Math.max(m, v[i]!);
      }
      return m;
    }
    case 'mand':
      for (let i = 0; i < n; i++) if (!truth(v[i]!)) return 0;
      return 1;
    case 'mor':
      for (let i = 0; i < n; i++) if (truth(v[i]!)) return 1;
      return 0;
    case 'median': {
      if (v.some(Number.isNaN)) return NaN;
      const sorted = [...v].sort((a, b) => a - b);
      return n % 2 === 1 ? sorted[(n - 1) / 2]! : 0.5 * (sorted[n / 2 - 1]! + sorted[n / 2]!);
    }
  }
}

// ---- built-in functions and constants ---------------------------------------------------------

type Builtin = { name: string; arity: 1; f1: (a: number) => number; what: string } | { name: string; arity: 2; f2: (a: number, b: number) => number; what: string } | { name: string; arity: 3; f3: (a: number, b: number, c: number) => number; what: string } | { name: string; arity: -1; vararg: VarKind; what: string };

const one = (name: string, f1: (a: number) => number, what: string): Builtin => ({ name, arity: 1, f1, what });
const two = (name: string, f2: (a: number, b: number) => number, what: string): Builtin => ({ name, arity: 2, f2, what });
const three = (name: string, f3: (a: number, b: number, c: number) => number, what: string): Builtin => ({ name, arity: 3, f3, what });
const many = (name: string, vararg: VarKind, what: string): Builtin => ({ name, arity: -1, vararg, what });

export const BUILTINS: readonly Builtin[] = [
  one('sin', Math.sin, 'sine (radians)'),
  one('cos', Math.cos, 'cosine'),
  one('tan', Math.tan, 'tangent'),
  one('cot', (v) => 1 / Math.tan(v), 'cotangent'),
  one('sec', (v) => 1 / Math.cos(v), 'secant'),
  one('csc', (v) => 1 / Math.sin(v), 'cosecant'),
  one('sinc', sinc, 'sin(v)/v, equal to 1 at 0'),
  one('asin', Math.asin, 'inverse sine'),
  one('acos', Math.acos, 'inverse cosine'),
  one('atan', Math.atan, 'inverse tangent'),
  one('sinh', Math.sinh, 'hyperbolic sine'),
  one('cosh', Math.cosh, 'hyperbolic cosine'),
  one('tanh', Math.tanh, 'hyperbolic tangent'),
  one('asinh', Math.asinh, 'inverse hyperbolic sine'),
  one('acosh', Math.acosh, 'inverse hyperbolic cosine'),
  one('atanh', Math.atanh, 'inverse hyperbolic tangent'),
  one('deg2rad', (v) => v * (Math.PI / 180), 'degrees to radians'),
  one('rad2deg', (v) => v * (180 / Math.PI), 'radians to degrees'),
  one('deg2grad', (v) => v * (10 / 9), 'degrees to gradians'),
  one('grad2deg', (v) => v * 0.9, 'gradians to degrees'),
  one('exp', Math.exp, 'e to the power v'),
  one('expm1', Math.expm1, 'exp(v) - 1, accurate for small v'),
  one('log', Math.log, 'natural logarithm'),
  one('ln', Math.log, 'natural logarithm'),
  one('log10', Math.log10, 'base-10 logarithm'),
  one('log2', Math.log2, 'base-2 logarithm'),
  one('log1p', Math.log1p, 'log(1 + v), accurate for small v'),
  one('sqrt', Math.sqrt, 'square root'),
  one('cbrt', Math.cbrt, 'cube root (also of negatives)'),
  one('abs', Math.abs, 'absolute value'),
  one('sign', sign, '-1, 0 or 1'),
  one('sgn', sign, 'same as sign'),
  one('floor', Math.floor, 'round down'),
  one('ceil', Math.ceil, 'round up'),
  one('round', round, 'round to nearest, halves away from 0'),
  one('trunc', Math.trunc, 'round toward 0'),
  one('frac', frac, 'fractional part, v - trunc(v)'),
  one('erf', erf, 'error function'),
  one('erfc', erfc, 'complementary error function'),
  one('ncdf', ncdf, 'standard normal distribution function'),
  one('gamma', tgamma, 'gamma function, gamma(n+1) = n!'),
  one('lgamma', lgamma, 'natural logarithm of |gamma(v)|'),
  two('atan2', Math.atan2, 'angle of the point (x, y): atan2(y, x)'),
  two('pow', power, 'a to the power b, same as a^b'),
  two('mod', flooredMod, 'a - b*floor(a/b), same as a % b'),
  two('hypot', Math.hypot, 'sqrt(a^2 + b^2)'),
  two('logn', (v, b) => Math.log(v) / Math.log(b), 'logarithm of v to base b'),
  two('root', nthRoot, 'root(v, n): n-th root; odd n also works for negative v'),
  two('nroot', nthRoot, 'same as root'),
  two('roundn', roundDigits, 'roundn(v, n): round to n decimal places'),
  two('equal', nearlyEqual, '1 if a and b agree to 9 digits, else 0'),
  two('not_equal', (a, b) => 1 - nearlyEqual(a, b), '1 if a and b differ, else 0'),
  three('clamp', median3, 'clamp(lo, v, hi): v limited to [lo, hi]'),
  three('iclamp', iclamp, 'iclamp(lo, v, hi): v moved out of (lo, hi) to the nearer end'),
  three('inrange', inrange, 'inrange(lo, v, hi): 1 if lo <= v <= hi, else 0'),
  many('sum', 'sum', 'sum of one or more values'),
  many('avg', 'avg', 'average of one or more values'),
  many('min', 'min', 'smallest of one or more values'),
  many('max', 'max', 'largest of one or more values'),
  many('mul', 'mul', 'product of one or more values'),
  many('prod', 'mul', 'same as mul'),
  many('sumsq', 'sumsq', 'sum of squares'),
  many('median', 'median', 'median of one or more values'),
  many('mand', 'mand', '1 if all values are true (non-zero), else 0'),
  many('mor', 'mor', '1 if any value is true (non-zero), else 0'),
];

const builtinByName = new Map(BUILTINS.map((b) => [b.name, b] as const));
const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E, inf: Infinity, nan: NaN, true: 1, false: 0 };
const KEYWORDS = new Set(['and', 'or', 'xor', 'xnor', 'nand', 'nor', 'not', 'var', 'if', 'else', 'while', 'for', 'switch', 'case', 'default']);

// ---- tokens -----------------------------------------------------------------------------------

type Tok =
  | 'Number' | 'Name' | 'Plus' | 'Minus' | 'Star' | 'Slash' | 'Percent' | 'Caret' | 'LParen' | 'RParen' | 'LBrace' | 'RBrace'
  | 'Comma' | 'Semicolon' | 'Question' | 'Colon' | 'Lt' | 'Le' | 'Gt' | 'Ge' | 'Eq' | 'Ne' | 'Amp' | 'Pipe' | 'Bang'
  | 'Assign' | 'AddAssign' | 'SubAssign' | 'MulAssign' | 'DivAssign' | 'ModAssign' | 'End';

interface Token {
  kind: Tok;
  pos: number;
  len: number;
  number: number;
}

class SyntaxError_ {
  constructor(
    readonly position: number,
    readonly message: string,
  ) {}
}

const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';
const isNameStart = (c: string | undefined) => c !== undefined && ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_');
const isNameChar = (c: string | undefined) => isNameStart(c) || isDigit(c);

// ---- syntax tree ------------------------------------------------------------------------------

type K = 'Num' | 'X' | 'Var' | 'Unary' | 'Binary' | 'Compare' | 'And' | 'Or' | 'Call' | 'Vararg' | 'If' | 'Assign' | 'Block' | 'While' | 'For';
type UnOp = 'Neg' | 'Not';
type BinOp = 'Add' | 'Sub' | 'Mul' | 'Div' | 'Mod' | 'Pow' | 'Xor' | 'Xnor';
type CmpOp = 'Lt' | 'Le' | 'Gt' | 'Ge' | 'Eq' | 'Ne';

interface Node {
  kind: K;
  op?: UnOp | BinOp | CmpOp;
  value: number;
  slot: number;
  compound: boolean;
  pos: number;
  a: Node | null;
  b: Node | null;
  c: Node | null;
  d: Node | null;
  list: Node[];
  fn: Builtin | null;
}

function node(kind: K, pos: number, init: Partial<Node> = {}): Node {
  return { kind, value: 0, slot: 0, compound: false, pos, a: null, b: null, c: null, d: null, list: [], fn: null, ...init };
}

// ---- parser -----------------------------------------------------------------------------------

class Parser {
  private tokens: Token[] = [];
  private next = 0;
  private count = 0;
  private vars: { name: string; slot: number }[] = [];
  private scopeMarks: [number, number][] = [];
  private nextSlot = 0;
  maxSlots = 0;
  private nesting = 0;

  constructor(
    private readonly text: string,
    private readonly params: Parameter[],
  ) {}

  run(): Node {
    if (this.text.length > MAX_FORMULA_LENGTH) throw new SyntaxError_(MAX_FORMULA_LENGTH, `the formula is too long (the limit is ${MAX_FORMULA_LENGTH} characters)`);
    this.tokenize();
    if (this.peek().kind === 'End') throw new SyntaxError_(0, 'the formula is empty');
    const root = this.parseProgram('End');
    if (this.peek().kind !== 'End') this.rejectAfterValue(this.peek());
    if (root.list.length === 0) throw new SyntaxError_(0, 'the formula is empty');
    return root;
  }

  private add(n: Node): Node {
    if (++this.count > MAX_NODES) throw new SyntaxError_(n.pos, 'the formula is too complex');
    return n;
  }

  private guard<T>(pos: number, body: () => T): T {
    if (++this.nesting > MAX_NESTING) throw new SyntaxError_(pos, 'the formula is nested too deeply');
    try {
      return body();
    } finally {
      this.nesting--;
    }
  }

  // --- tokenizer ---
  private tokenize() {
    const t = this.text;
    const n = t.length;
    let i = 0;
    const nextIs = (c: string) => i + 1 < n && t[i + 1] === c;
    while (i < n) {
      const c = t[i]!;
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
        i++;
        continue;
      }
      if (isDigit(c) || (c === '.' && isDigit(t[i + 1]))) {
        i = this.lexNumber(i);
        continue;
      }
      if (isNameStart(c)) {
        let j = i + 1;
        while (j < n && isNameChar(t[j])) j++;
        this.tokens.push({ kind: 'Name', pos: i, len: j - i, number: 0 });
        i = j;
        continue;
      }
      let kind: Tok = 'End';
      let len = 1;
      switch (c) {
        case '+': if (nextIs('=')) { kind = 'AddAssign'; len = 2; } else kind = 'Plus'; break;
        case '-': if (nextIs('=')) { kind = 'SubAssign'; len = 2; } else kind = 'Minus'; break;
        case '*':
          if (nextIs('*')) { kind = 'Caret'; len = 2; } else if (nextIs('=')) { kind = 'MulAssign'; len = 2; } else kind = 'Star';
          break;
        case '/': if (nextIs('=')) { kind = 'DivAssign'; len = 2; } else kind = 'Slash'; break;
        case '%': if (nextIs('=')) { kind = 'ModAssign'; len = 2; } else kind = 'Percent'; break;
        case '^': kind = 'Caret'; break;
        case '(': kind = 'LParen'; break;
        case ')': kind = 'RParen'; break;
        case '{': kind = 'LBrace'; break;
        case '}': kind = 'RBrace'; break;
        case ',': kind = 'Comma'; break;
        case ';': kind = 'Semicolon'; break;
        case '?': kind = 'Question'; break;
        case ':': if (nextIs('=')) { kind = 'Assign'; len = 2; } else kind = 'Colon'; break;
        case '<':
          if (nextIs('=')) { kind = 'Le'; len = 2; } else if (nextIs('>')) { kind = 'Ne'; len = 2; } else kind = 'Lt';
          break;
        case '>': if (nextIs('=')) { kind = 'Ge'; len = 2; } else kind = 'Gt'; break;
        case '=': kind = 'Eq'; len = nextIs('=') ? 2 : 1; break;
        case '!': if (nextIs('=')) { kind = 'Ne'; len = 2; } else kind = 'Bang'; break;
        case '&': kind = 'Amp'; len = nextIs('&') ? 2 : 1; break;
        case '|': kind = 'Pipe'; len = nextIs('|') ? 2 : 1; break;
        default:
          if (c.charCodeAt(0) >= 0x80) throw new SyntaxError_(i, 'unsupported character (formulas are plain ASCII; write pi, not the Greek letter)');
          throw new SyntaxError_(i, `unexpected character '${c}'`);
      }
      this.tokens.push({ kind, pos: i, len, number: 0 });
      i += len;
    }
    this.tokens.push({ kind: 'End', pos: n, len: 0, number: 0 });
  }

  private lexNumber(start: number): number {
    const t = this.text;
    const n = t.length;
    let j = start;
    while (j < n && isDigit(t[j])) j++;
    if (j < n && t[j] === '.') {
      j++;
      while (j < n && isDigit(t[j])) j++;
    }
    if (j < n && (t[j] === 'e' || t[j] === 'E')) {
      let k = j + 1;
      if (k < n && (t[k] === '+' || t[k] === '-')) k++;
      if (isDigit(t[k])) {
        while (k < n && isDigit(t[k])) k++;
        j = k;
      }
    }
    const value = Number(t.slice(start, j));
    if (!Number.isFinite(value)) throw new SyntaxError_(start, 'number is too large');
    this.tokens.push({ kind: 'Number', pos: start, len: j - start, number: value });
    return j;
  }

  // --- token helpers ---
  private peek(ahead = 0): Token {
    return this.tokens[Math.min(this.next + ahead, this.tokens.length - 1)]!;
  }
  private take(): Token {
    return this.tokens[this.next++]!;
  }
  private textOf(t: Token): string {
    return this.text.slice(t.pos, t.pos + t.len);
  }
  private atName(word: string, ahead = 0): boolean {
    const t = this.peek(ahead);
    return t.kind === 'Name' && this.textOf(t) === word;
  }
  private describe(t: Token): string {
    return t.kind === 'End' ? 'the end of the formula' : `'${this.textOf(t)}'`;
  }

  private rejectAfterValue(t: Token): never {
    switch (t.kind) {
      case 'Number':
      case 'Name':
      case 'LParen':
        throw new SyntaxError_(t.pos, `missing operator before ${this.describe(t)} (write products with '*', e.g. 2*x; separate statements with ';')`);
      case 'RParen': throw new SyntaxError_(t.pos, "unmatched ')'");
      case 'RBrace': throw new SyntaxError_(t.pos, "unmatched '}'");
      case 'Comma': throw new SyntaxError_(t.pos, "',' is only allowed between the arguments of a function");
      case 'Colon': throw new SyntaxError_(t.pos, "':' is only allowed after '?' or 'case'");
      default: throw new SyntaxError_(t.pos, `unexpected ${this.describe(t)}`);
    }
  }

  private expect(kind: Tok, what: string) {
    const t = this.peek();
    if (t.kind === kind) {
      this.take();
      return;
    }
    if (t.kind === 'End') throw new SyntaxError_(t.pos, `the formula ends too early: expected ${what}`);
    throw new SyntaxError_(t.pos, `expected ${what} before ${this.describe(t)}`);
  }

  private expectClose(openPos: number) {
    const t = this.peek();
    if (t.kind === 'RParen') {
      this.take();
      return;
    }
    if (t.kind === 'End') throw new SyntaxError_(t.pos, `missing ')' to close the '(' at column ${openPos + 1}`);
    this.rejectAfterValue(t);
  }

  // --- scopes and names ---
  private pushScope() {
    this.scopeMarks.push([this.vars.length, this.nextSlot]);
  }
  private popScope() {
    const [count, slot] = this.scopeMarks.pop()!;
    this.vars.length = count;
    this.nextSlot = slot;
  }
  private findVariable(name: string) {
    for (let i = this.vars.length - 1; i >= 0; i--) if (this.vars[i]!.name === name) return this.vars[i]!;
    return null;
  }
  private findParameter(name: string) {
    return this.params.find((p) => p.name === name) ?? null;
  }

  private checkDefinable(t: Token) {
    const name = this.textOf(t);
    if (name === 'x') throw new SyntaxError_(t.pos, "'x' is the plotted variable and cannot be assigned; copy it with var t := x");
    if (name in CONSTANTS) throw new SyntaxError_(t.pos, `'${name}' is a constant and cannot be assigned`);
    if (KEYWORDS.has(name)) throw new SyntaxError_(t.pos, `'${name}' is a keyword and cannot be used as a variable name`);
    if (builtinByName.has(name)) throw new SyntaxError_(t.pos, `'${name}' is a function and cannot be used as a variable name`);
    if (this.findParameter(name)) throw new SyntaxError_(t.pos, `'${name}' is a parameter; change its value with its slider instead`);
  }

  private declare(t: Token): number {
    this.checkDefinable(t);
    if (this.nextSlot >= MAX_VARIABLES) throw new SyntaxError_(t.pos, `too many variables (the limit is ${MAX_VARIABLES})`);
    const slot = this.nextSlot++;
    this.maxSlots = Math.max(this.maxSlots, this.nextSlot);
    this.vars.push({ name: this.textOf(t), slot });
    return slot;
  }

  // --- statements ---
  private parseProgram(closer: Tok): Node {
    const block = node('Block', this.peek().pos);
    for (;;) {
      while (this.peek().kind === 'Semicolon') this.take();
      if (this.peek().kind === closer || this.peek().kind === 'End' || this.peek().kind === 'RBrace') break;
      block.list.push(this.parseStatement());
      if (this.peek().kind === 'Semicolon' || this.peek().kind === closer || this.peek().kind === 'End') continue;
      const before = this.tokens[this.next - 1]!.kind;
      if (before === 'RBrace' || before === 'Semicolon') continue;
      this.rejectAfterValue(this.peek());
    }
    return this.add(block);
  }

  private parseStatement(): Node {
    return this.atName('var') ? this.parseDeclaration() : this.parseAssign();
  }

  private parseDeclaration(): Node {
    const keyword = this.take();
    const name = this.peek();
    if (name.kind !== 'Name') throw new SyntaxError_(name.pos, "expected a variable name after 'var'");
    const nameToken = this.take();
    let value: Node;
    if (this.peek().kind === 'Assign') {
      this.take();
      value = this.parseAssign(); // parsed before the name exists: var a := a + 1 uses an outer a
    } else {
      value = this.add(node('Num', keyword.pos, { value: 0 }));
    }
    const scopeStart = this.scopeMarks.length ? this.scopeMarks[this.scopeMarks.length - 1]![0] : 0;
    for (let i = scopeStart; i < this.vars.length; i++)
      if (this.vars[i]!.name === this.textOf(nameToken)) throw new SyntaxError_(nameToken.pos, `'${this.textOf(nameToken)}' is already declared in this block`);
    const slot = this.declare(nameToken);
    return this.add(node('Assign', keyword.pos, { slot, a: value }));
  }

  private static isAssignOp(k: Tok) {
    return k === 'Assign' || k === 'AddAssign' || k === 'SubAssign' || k === 'MulAssign' || k === 'DivAssign' || k === 'ModAssign';
  }

  private parseAssign(): Node {
    const first = this.peek();
    return this.guard(first.pos, () => {
      if (first.kind === 'Name' && Parser.isAssignOp(this.peek(1).kind)) {
        const name = this.take();
        const op = this.take();
        return this.finishAssignment(name, op);
      }
      const lhs = this.parseTernary();
      if (Parser.isAssignOp(this.peek().kind)) throw new SyntaxError_(this.peek().pos, `the left side of '${this.textOf(this.peek())}' must be a variable name`);
      return lhs;
    });
  }

  private finishAssignment(name: Token, op: Token): Node {
    const id = this.textOf(name);
    const existing = this.findVariable(id);
    if (!existing) {
      if (op.kind === 'Assign') {
        this.checkDefinable(name);
        const value = this.parseAssign();
        const slot = this.declare(name);
        return this.add(node('Assign', name.pos, { slot, a: value }));
      }
      this.checkDefinable(name);
      throw new SyntaxError_(name.pos, `unknown variable '${id}' (create it first with ${id} := value)`);
    }
    const value = this.parseAssign();
    const ops: Partial<Record<Tok, BinOp>> = { AddAssign: 'Add', SubAssign: 'Sub', MulAssign: 'Mul', DivAssign: 'Div', ModAssign: 'Mod' };
    return this.add(node('Assign', name.pos, { slot: existing.slot, a: value, compound: op.kind !== 'Assign', op: ops[op.kind] }));
  }

  private parseTernary(): Node {
    const condition = this.parseOr();
    if (this.peek().kind !== 'Question') return condition;
    const q = this.take();
    return this.guard(q.pos, () => {
      const thenValue = this.parseAssign();
      this.expect('Colon', "':' to complete the '?'");
      const elseValue = this.parseAssign();
      return this.add(node('If', q.pos, { a: condition, b: thenValue, c: elseValue }));
    });
  }

  private parseOr(): Node {
    let lhs = this.parseAnd();
    for (;;) {
      const t = this.peek();
      let kind = -1; // 0 or, 1 nor, 2 xor, 3 xnor
      if (t.kind === 'Pipe') kind = 0;
      else if (t.kind === 'Name') {
        const w = this.textOf(t);
        if (w === 'or') kind = 0;
        else if (w === 'nor') kind = 1;
        else if (w === 'xor') kind = 2;
        else if (w === 'xnor') kind = 3;
      }
      if (kind < 0) return lhs;
      const op = this.take();
      const rhs = this.parseAnd();
      if (kind === 0) lhs = this.add(node('Or', op.pos, { a: lhs, b: rhs }));
      else if (kind === 1) lhs = this.add(node('Unary', op.pos, { op: 'Not', a: this.add(node('Or', op.pos, { a: lhs, b: rhs })) }));
      else lhs = this.add(node('Binary', op.pos, { op: kind === 2 ? 'Xor' : 'Xnor', a: lhs, b: rhs }));
    }
  }

  private parseAnd(): Node {
    let lhs = this.parseNot();
    for (;;) {
      const t = this.peek();
      let kind = -1; // 0 and, 1 nand
      if (t.kind === 'Amp') kind = 0;
      else if (t.kind === 'Name') {
        const w = this.textOf(t);
        if (w === 'and') kind = 0;
        else if (w === 'nand') kind = 1;
      }
      if (kind < 0) return lhs;
      const op = this.take();
      const rhs = this.parseNot();
      lhs = this.add(node('And', op.pos, { a: lhs, b: rhs }));
      if (kind === 1) lhs = this.add(node('Unary', op.pos, { op: 'Not', a: lhs }));
    }
  }

  private parseNot(): Node {
    const t = this.peek();
    if (t.kind === 'Bang' || (t.kind === 'Name' && this.textOf(t) === 'not')) {
      const op = this.take();
      return this.guard(op.pos, () => this.add(node('Unary', op.pos, { op: 'Not', a: this.parseNot() })));
    }
    return this.parseComparison();
  }

  private static comparisonOf(k: Tok): CmpOp | null {
    switch (k) {
      case 'Lt': return 'Lt';
      case 'Le': return 'Le';
      case 'Gt': return 'Gt';
      case 'Ge': return 'Ge';
      case 'Eq': return 'Eq';
      case 'Ne': return 'Ne';
      default: return null;
    }
  }

  private parseComparison(): Node {
    const lhs = this.parseSum();
    const op = Parser.comparisonOf(this.peek().kind);
    if (!op) return lhs;
    const opToken = this.take();
    const rhs = this.parseSum();
    if (Parser.comparisonOf(this.peek().kind)) throw new SyntaxError_(this.peek().pos, "comparisons cannot be chained; write 'a < b and b < c'");
    return this.add(node('Compare', opToken.pos, { op, a: lhs, b: rhs }));
  }

  private parseSum(): Node {
    let lhs = this.parseProduct();
    while (this.peek().kind === 'Plus' || this.peek().kind === 'Minus') {
      const op = this.take();
      const rhs = this.parseProduct();
      lhs = this.add(node('Binary', op.pos, { op: op.kind === 'Plus' ? 'Add' : 'Sub', a: lhs, b: rhs }));
    }
    return lhs;
  }

  private parseProduct(): Node {
    let lhs = this.parseSigned();
    while (this.peek().kind === 'Star' || this.peek().kind === 'Slash' || this.peek().kind === 'Percent') {
      const op = this.take();
      const rhs = this.parseSigned();
      lhs = this.add(node('Binary', op.pos, { op: op.kind === 'Star' ? 'Mul' : op.kind === 'Slash' ? 'Div' : 'Mod', a: lhs, b: rhs }));
    }
    return lhs;
  }

  private parseSigned(): Node {
    const t = this.peek();
    if (t.kind === 'Minus' || t.kind === 'Plus') {
      const signToken = this.take();
      return this.guard(signToken.pos, () => {
        const operand = this.parseSigned();
        return signToken.kind === 'Minus' ? this.add(node('Unary', signToken.pos, { op: 'Neg', a: operand })) : operand;
      });
    }
    return this.parsePower();
  }

  private parsePower(): Node {
    const base = this.parsePrimary();
    if (this.peek().kind === 'Caret') {
      const op = this.take();
      return this.guard(op.pos, () => this.add(node('Binary', op.pos, { op: 'Pow', a: base, b: this.parseSigned() })));
    }
    return base;
  }

  private parsePrimary(): Node {
    const t = this.peek();
    switch (t.kind) {
      case 'Number':
        this.take();
        return this.add(node('Num', t.pos, { value: t.number }));
      case 'Name':
        return this.parseNameOrKeyword();
      case 'LParen': {
        this.take();
        return this.guard(t.pos, () => {
          const inner = this.parseAssign();
          this.expectClose(t.pos);
          return inner;
        });
      }
      case 'LBrace':
        return this.parseBlock();
      case 'End':
        throw new SyntaxError_(t.pos, "the formula ends too early: expected a number, x, a function or '('");
      default:
        throw new SyntaxError_(t.pos, `expected a value before ${this.describe(t)}`);
    }
  }

  private parseBlock(): Node {
    const open = this.take();
    return this.guard(open.pos, () => {
      this.pushScope();
      const block = this.parseProgram('RBrace');
      this.popScope();
      const t = this.peek();
      if (t.kind === 'RBrace') this.take();
      else throw new SyntaxError_(t.pos, `missing '}' to close the '{' at column ${open.pos + 1}`);
      return block;
    });
  }

  private parseBranch(): Node {
    return this.peek().kind === 'LBrace' ? this.parseBlock() : this.parseAssign();
  }

  private parseNameOrKeyword(): Node {
    const t = this.peek();
    const name = this.textOf(t);
    if (name === 'if') return this.parseIf();
    if (name === 'while') return this.parseWhile();
    if (name === 'for') return this.parseFor();
    if (name === 'switch') return this.parseSwitch();
    if (name === 'var') throw new SyntaxError_(t.pos, "'var' can only start a statement (write var a := 1; a + x)");
    if (KEYWORDS.has(name)) throw new SyntaxError_(t.pos, `unexpected keyword '${name}'`);
    this.take();
    if (this.peek().kind === 'LParen') return this.parseCall(t);
    return this.parseName(t);
  }

  private parseName(t: Token): Node {
    const name = this.textOf(t);
    if (name === 'x') return this.add(node('X', t.pos));
    const v = this.findVariable(name);
    if (v) return this.add(node('Var', t.pos, { slot: v.slot }));
    const p = this.findParameter(name);
    if (p) return this.add(node('Num', t.pos, { value: p.value }));
    if (name in CONSTANTS) return this.add(node('Num', t.pos, { value: CONSTANTS[name]! }));
    if (builtinByName.has(name)) throw new SyntaxError_(t.pos + t.len, `'${name}' is a function: write ${name}(...)`);
    throw new SyntaxError_(t.pos, `unknown name '${name}' (the variable is x; constants are pi and e; create your own with ${name} := value)`);
  }

  private parseCall(nameToken: Token): Node {
    const name = this.textOf(nameToken);
    const fn = builtinByName.get(name) ?? null;
    const open = this.take();
    if (!fn) {
      if (name === 'x' || name in CONSTANTS || this.findVariable(name) || this.findParameter(name)) this.rejectAfterValue(open);
      throw new SyntaxError_(nameToken.pos, `unknown function '${name}'`);
    }
    return this.guard(open.pos, () => {
      const expects = fn.arity < 0 ? `'${name}' expects at least 1 argument` : `'${name}' expects ${fn.arity} ${fn.arity === 1 ? 'argument' : 'arguments'}`;
      if (this.peek().kind === 'RParen') throw new SyntaxError_(this.peek().pos, expects);
      const call = node(fn.arity < 0 ? 'Vararg' : 'Call', nameToken.pos, { fn });
      for (;;) {
        call.list.push(this.parseAssign());
        if (this.peek().kind !== 'Comma') break;
        this.take();
      }
      this.expectClose(open.pos);
      if (fn.arity >= 0 && call.list.length !== fn.arity) throw new SyntaxError_(nameToken.pos, `${expects}, got ${call.list.length}`);
      if (fn.arity < 0 && call.list.length > MAX_VARARGS) throw new SyntaxError_(nameToken.pos, `'${name}' accepts at most ${MAX_VARARGS} arguments`);
      return this.add(call);
    });
  }

  private parseIf(): Node {
    const keyword = this.take();
    if (this.peek().kind !== 'LParen') throw new SyntaxError_(this.peek().pos, "expected '(' after 'if'");
    const open = this.take();
    return this.guard(open.pos, () => {
      const n = node('If', keyword.pos, { a: this.parseAssign() });
      if (this.peek().kind === 'Comma') {
        this.take();
        n.b = this.parseAssign();
        if (this.peek().kind === 'Comma') {
          this.take();
          n.c = this.parseAssign();
        }
        this.expectClose(open.pos);
        return this.add(n);
      }
      this.expectClose(open.pos);
      n.b = this.parseBranch();
      if (this.peek().kind === 'Semicolon' && this.atName('else', 1)) this.take();
      if (this.atName('else')) {
        this.take();
        n.c = this.parseBranch();
      }
      return this.add(n);
    });
  }

  private parseWhile(): Node {
    const keyword = this.take();
    if (this.peek().kind !== 'LParen') throw new SyntaxError_(this.peek().pos, "expected '(' after 'while'");
    const open = this.take();
    return this.guard(open.pos, () => {
      const n = node('While', keyword.pos, { a: this.parseAssign() });
      this.expectClose(open.pos);
      n.b = this.parseBranch();
      return this.add(n);
    });
  }

  private parseFor(): Node {
    const keyword = this.take();
    if (this.peek().kind !== 'LParen') throw new SyntaxError_(this.peek().pos, "expected '(' after 'for'");
    const open = this.take();
    return this.guard(open.pos, () => {
      this.pushScope();
      const n = node('For', keyword.pos);
      if (this.peek().kind !== 'Semicolon') n.a = this.parseStatement();
      this.expect('Semicolon', "';' after the initial statement of the loop");
      if (this.peek().kind !== 'Semicolon' && this.peek().kind !== 'RParen') n.b = this.parseAssign();
      this.expect('Semicolon', "';' after the condition of the loop");
      if (this.peek().kind !== 'RParen') n.c = this.parseAssign();
      this.expectClose(open.pos);
      n.d = this.parseBranch();
      this.popScope();
      return this.add(n);
    });
  }

  private parseSwitch(): Node {
    const keyword = this.take();
    if (this.peek().kind !== 'LBrace') throw new SyntaxError_(this.peek().pos, "expected '{' after 'switch'");
    const open = this.take();
    return this.guard(open.pos, () => {
      const cases: [Node, Node][] = [];
      let fallback: Node | null = null;
      for (;;) {
        while (this.peek().kind === 'Semicolon') this.take();
        if (this.peek().kind === 'RBrace') {
          this.take();
          break;
        }
        if (this.atName('case')) {
          this.take();
          const condition = this.parseAssign();
          this.expect('Colon', "':' after the case condition");
          cases.push([condition, this.parseBranch()]);
        } else if (this.atName('default')) {
          if (fallback) throw new SyntaxError_(this.peek().pos, 'a switch has only one default');
          this.take();
          this.expect('Colon', "':' after 'default'");
          fallback = this.parseBranch();
        } else if (this.peek().kind === 'End') {
          throw new SyntaxError_(this.peek().pos, `missing '}' to close the '{' at column ${open.pos + 1}`);
        } else {
          throw new SyntaxError_(this.peek().pos, `expected 'case' or 'default' before ${this.describe(this.peek())}`);
        }
      }
      if (cases.length === 0 && !fallback) throw new SyntaxError_(keyword.pos, 'the switch has no cases');
      let chain: Node | null = fallback;
      for (let i = cases.length - 1; i >= 0; i--) chain = this.add(node('If', keyword.pos, { a: cases[i]![0], b: cases[i]![1], c: chain }));
      return chain!;
    });
  }
}

// ---- evaluator --------------------------------------------------------------------------------

interface Frame {
  x: number;
  vars: Float64Array;
  budget: number;
  /** Set when the loop budget ran out: the whole evaluation gives NaN. */
  exhausted: boolean;
}

type Code = (f: Frame) => number;

function binary(op: BinOp): (a: number, b: number) => number {
  switch (op) {
    case 'Add': return (a, b) => a + b;
    case 'Sub': return (a, b) => a - b;
    case 'Mul': return (a, b) => a * b;
    case 'Div': return (a, b) => a / b;
    case 'Mod': return flooredMod;
    case 'Pow': return power;
    case 'Xor': return (a, b) => flag(truth(a) !== truth(b));
    case 'Xnor': return (a, b) => flag(truth(a) === truth(b));
  }
}

function compare(op: CmpOp): (a: number, b: number) => number {
  switch (op) {
    case 'Lt': return (a, b) => flag(a < b);
    case 'Le': return (a, b) => flag(a <= b);
    case 'Gt': return (a, b) => flag(a > b);
    case 'Ge': return (a, b) => flag(a >= b);
    case 'Eq': return (a, b) => flag(a === b);
    case 'Ne': return (a, b) => flag(a !== b);
  }
}

function generate(n: Node): Code {
  switch (n.kind) {
    case 'Num': {
      const v = n.value;
      return () => v;
    }
    case 'X':
      return (f) => f.x;
    case 'Var': {
      const slot = n.slot;
      return (f) => f.vars[slot]!;
    }
    case 'Unary': {
      const a = generate(n.a!);
      return n.op === 'Neg' ? (f) => -a(f) : (f) => flag(!truth(a(f)));
    }
    case 'Binary': {
      const a = generate(n.a!);
      const b = generate(n.b!);
      switch (n.op as BinOp) {
        case 'Add': return (f) => a(f) + b(f);
        case 'Sub': return (f) => a(f) - b(f);
        case 'Mul': return (f) => a(f) * b(f);
        case 'Div': return (f) => a(f) / b(f);
        default: {
          const op = binary(n.op as BinOp);
          return (f) => {
            const l = a(f);
            return op(l, b(f));
          };
        }
      }
    }
    case 'Compare': {
      const a = generate(n.a!);
      const b = generate(n.b!);
      const op = compare(n.op as CmpOp);
      return (f) => {
        const l = a(f);
        return op(l, b(f));
      };
    }
    case 'And': {
      const a = generate(n.a!);
      const b = generate(n.b!);
      return (f) => (truth(a(f)) ? flag(truth(b(f))) : 0);
    }
    case 'Or': {
      const a = generate(n.a!);
      const b = generate(n.b!);
      return (f) => (truth(a(f)) ? 1 : flag(truth(b(f))));
    }
    case 'Call': {
      const fn = n.fn!;
      const args = n.list.map(generate);
      if (fn.arity === 1) {
        const f1 = fn.f1;
        const a = args[0]!;
        return (f) => f1(a(f));
      }
      if (fn.arity === 2) {
        const f2 = fn.f2;
        const [a, b] = args as [Code, Code];
        return (f) => {
          const l = a(f);
          return f2(l, b(f));
        };
      }
      const f3 = (fn as { f3: (a: number, b: number, c: number) => number }).f3;
      const [a, b, c] = args as [Code, Code, Code];
      return (f) => {
        const p = a(f);
        const q = b(f);
        return f3(p, q, c(f));
      };
    }
    case 'Vararg': {
      const kind = (n.fn as { vararg: VarKind }).vararg;
      const args = n.list.map(generate);
      return (f) => evalVararg(kind, args.map((a) => a(f)));
    }
    case 'If': {
      const cond = generate(n.a!);
      const thenCode = n.b ? generate(n.b) : () => NaN;
      const elseCode = n.c ? generate(n.c) : () => NaN;
      return (f) => (truth(cond(f)) ? thenCode(f) : elseCode(f));
    }
    case 'Assign': {
      const slot = n.slot;
      const value = generate(n.a!);
      if (!n.compound) {
        return (f) => (f.vars[slot] = value(f));
      }
      const op = binary(n.op as BinOp);
      return (f) => {
        const v = value(f);
        return (f.vars[slot] = op(f.vars[slot]!, v));
      };
    }
    case 'Block': {
      const list = n.list.map(generate);
      const last = list.length - 1;
      return (f) => {
        for (let i = 0; i < last; i++) list[i]!(f);
        return list[last]!(f);
      };
    }
    case 'While':
    case 'For': {
      const init = n.kind === 'For' && n.a ? generate(n.a) : null;
      const cond = n.kind === 'While' ? generate(n.a!) : n.b ? generate(n.b) : null;
      const step = n.kind === 'For' && n.c ? generate(n.c) : null;
      const body = generate(n.kind === 'While' ? n.b! : n.d!);
      return (f) => {
        let r = NaN;
        if (init) init(f);
        for (;;) {
          if (cond && !truth(cond(f))) break;
          r = body(f);
          if (step) step(f);
          if (f.budget === 0) {
            f.exhausted = true;
            return NaN;
          }
          f.budget--;
          if (f.exhausted) return NaN;
        }
        return r;
      };
    }
  }
}

/** Compiles a formula in x; parameters behave like constants. */
export function compile(text: string, params: Parameter[] = []): Compiled {
  try {
    const parser = new Parser(text, params);
    const root = parser.run();
    const code = generate(root);
    const frame: Frame = { x: 0, vars: new Float64Array(Math.max(1, parser.maxSlots)), budget: MAX_LOOP_ITERATIONS, exhausted: false };
    const fn = (x: number): number => {
      frame.x = x;
      frame.vars.fill(0);
      frame.budget = MAX_LOOP_ITERATIONS;
      frame.exhausted = false;
      const v = code(frame);
      return frame.exhausted ? NaN : v;
    };
    return { ok: true, fn };
  } catch (e) {
    if (e instanceof SyntaxError_) return { ok: false, error: { position: e.position, message: e.message } };
    throw e;
  }
}

/** Whether `name` can be used for a parameter: a plain identifier that is not x, a constant, a function or a keyword. */
export function isValidParameterName(name: string): boolean {
  return /^[A-Za-z_]\w*$/.test(name) && name !== 'x' && !(name in CONSTANTS) && !KEYWORDS.has(name) && !builtinByName.has(name);
}

/** Line, column and the text of the line holding `position`, for an error caret. */
export function locate(text: string, position: number): { line: number; column: number; text: string } {
  const before = text.slice(0, Math.min(position, text.length));
  const line = before.split('\n').length;
  const lineStart = before.lastIndexOf('\n') + 1;
  const lineEnd = text.indexOf('\n', lineStart);
  return { line, column: position - lineStart + 1, text: text.slice(lineStart, lineEnd < 0 ? undefined : lineEnd) };
}

/** The error as the program prints it: "column N: message", the line and a caret under the column. */
export function describeError(text: string, error: CompileError): string {
  const at = locate(text, error.position);
  return `column ${at.column}: ${error.message}\n${at.text}\n${' '.repeat(Math.max(0, at.column - 1))}^`;
}
