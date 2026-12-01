/**
 * The simplifier of the C++ project (src/simplify.cpp): numbers folded exactly, sums reduced to terms
 * c_i t_i with like terms merged, products to a coefficient and powers b_j^e_j above and below the
 * fraction bar with equal bases combined. Every sub-expression is simplified once (cached by node).
 */
import { Num } from './number';
import {
  add,
  applyFunction,
  call,
  divide,
  evaluate,
  isNumber,
  multiply,
  negate,
  number,
  poolGeneration,
  power,
  subtract,
  type FnName,
  type Node,
} from './expr';
import type { Rewrite, Tracer } from './rules';

const one = () => number(1);
const isZero = (n: Num) => n.value === 0;
const integral = (v: number) => Number.isFinite(v) && v === Math.round(v) && Math.abs(v) < 1e15;
const fold = (v: number) => number(Num.int(Math.trunc(v)));

// A compact prefix serialisation used to order factors canonically; cached per node.
let keyCache = new Map<Node, string>();
let keyGeneration = -1;

function keyOf(e: Node): string {
  if (keyGeneration !== poolGeneration()) {
    keyCache = new Map();
    keyGeneration = poolGeneration();
  }
  const cached = keyCache.get(e);
  if (cached !== undefined) return cached;
  let text: string;
  switch (e.kind) {
    case 'number': text = `#${e.num!.value.toFixed(6)}`; break;
    case 'constant': text = e.constant!; break;
    case 'variable': text = e.name; break;
    case 'function': text = `${e.fn}(${keyOf(e.left!)})`; break;
    case 'negate': text = `-(${keyOf(e.left!)})`; break;
    default: {
      const ops: Record<string, string> = { add: '+', subtract: '-', multiply: '*', divide: '/', power: '^' };
      text = `${ops[e.kind]}(${keyOf(e.left!)},${keyOf(e.right!)})`;
    }
  }
  keyCache.set(e, text);
  return text;
}

function rank(base: Node): number {
  switch (base.kind) {
    case 'constant': return 0;
    case 'variable': return 1;
    case 'function': return 3;
    case 'add':
    case 'subtract': return 4;
    default: return 2;
  }
}

interface Term {
  coefficient: Num;
  /** null for a constant term */
  rest: Node | null;
}

interface Factor {
  base: Node;
  /** null marks a factor that was cancelled away */
  exponent: Node | null;
}

class Simplifier {
  private tags: string[] = [];
  private sequence = 0;
  private depth = 0;

  constructor(
    private readonly memo: Map<Node, Node>,
    private readonly tracer: Tracer | undefined,
  ) {}

  run(e: Node): Node {
    const cached = this.memo.get(e);
    if (cached) return cached;
    this.depth++;
    const mark = this.tags.length;
    let before: Node | null = null;
    let result: Node;
    try {
      [result, before] = this.compute(e);
    } finally {
      this.depth--;
    }
    this.report(before, result, mark);
    this.memo.set(e, result);
    return result;
  }

  private note(rule: string) {
    this.tags.push(rule);
  }

  /** Hands the rewrite before -> after to the tracer and drops the tags collected since `mark`. */
  private report(before: Node | null, after: Node, mark: number) {
    if (this.tracer && before && before !== after) {
      const rules: string[] = [];
      for (let i = mark; i < this.tags.length; i++) if (!rules.includes(this.tags[i]!)) rules.push(this.tags[i]!);
      if (rules.length === 0) rules.push('normalise');
      const step: Rewrite = {
        phase: 'simplify',
        rule: rules[0]!,
        also: rules.slice(1),
        before,
        after,
        parts: [],
        depth: this.depth,
        sequence: this.sequence++,
        trivial: rules.length === 1 && rules[0] === 'normalise',
      };
      this.tracer(step);
    }
    this.tags.length = mark;
  }

  /** The simplified node, and `before`: the node over the simplified operands. */
  private compute(e: Node): [Node, Node | null] {
    switch (e.kind) {
      case 'number':
      case 'constant':
      case 'variable':
        return [e, null];
      case 'negate': {
        const u = this.run(e.left!);
        return [this.makeNegate(u), negate(u)];
      }
      case 'add':
      case 'subtract':
        return this.simplifySum(e);
      case 'multiply':
      case 'divide':
        return this.simplifyProduct(e);
      case 'power': {
        const base = this.run(e.left!);
        const exponent = this.run(e.right!);
        return [this.makePower(base, exponent), power(base, exponent)];
      }
      case 'function': {
        const u = this.run(e.left!);
        return [this.makeCall(e.fn!, u), call(e.fn!, u)];
      }
    }
  }

  private makeNegate(u: Node): Node {
    if (u.kind === 'number') return number(u.num!.neg()); // only a change of notation: -(1) is -1
    if (u.kind === 'negate') {
      this.note('double-negation');
      return u.left!;
    }
    return negate(u);
  }

  /** coefficient * rest, keeping a quotient's coefficient in its numerator. */
  private scale(c: Num, rest: Node | null): Node {
    if (!rest) return number(c);
    if (c.is(1)) return rest;
    if (rest.kind === 'divide') return divide(this.scale(c, rest.left!), rest.right!);
    if (isNumber(rest, 1)) return number(c);
    return multiply(number(c), rest);
  }

  // ---- sums ---------------------------------------------------------------------------------

  private addTerms(s: Node, sign: Num, terms: Term[]) {
    switch (s.kind) {
      case 'add':
        this.addTerms(s.left!, sign, terms);
        this.addTerms(s.right!, sign, terms);
        return;
      case 'subtract':
        this.addTerms(s.left!, sign, terms);
        this.addTerms(s.right!, sign.neg(), terms);
        return;
      case 'negate':
        this.addTerms(s.left!, sign.neg(), terms);
        return;
      case 'number':
        terms.push({ coefficient: sign.mul(s.num!), rest: null });
        return;
      case 'multiply':
        if (s.left!.kind === 'number') {
          terms.push({ coefficient: sign.mul(s.left!.num!), rest: s.right! });
          return;
        }
        break;
      case 'divide':
        if (s.left!.kind === 'number' && !s.left!.num!.is(1)) {
          terms.push({ coefficient: sign.mul(s.left!.num!), rest: divide(one(), s.right!) });
          return;
        }
        if (s.left!.kind === 'multiply' && s.left!.left!.kind === 'number') {
          terms.push({ coefficient: sign.mul(s.left!.left!.num!), rest: divide(s.left!.right!, s.right!) });
          return;
        }
        break;
      default:
        break;
    }
    terms.push({ coefficient: sign, rest: s });
  }

  private simplifySum(e: Node): [Node, Node | null] {
    // A chain a +- b +- c ... (the parser builds one to the left) is flattened in one pass.
    const chain: Node[] = [];
    for (let n: Node = e; n.kind === 'add' || n.kind === 'subtract'; n = n.left!) chain.push(n);
    const terms: Term[] = [];
    let rebuilt = this.run(chain[chain.length - 1]!.left!);
    this.addTerms(rebuilt, Num.int(1), terms);
    for (let i = chain.length; i-- > 0; ) {
      const minus = chain[i]!.kind === 'subtract';
      const operand = this.run(chain[i]!.right!);
      rebuilt = minus ? subtract(rebuilt, operand) : add(rebuilt, operand);
      this.addTerms(operand, Num.int(minus ? -1 : 1), terms);
    }
    const before = rebuilt;
    let constantTerm = Num.int(0);
    let constants = 0;
    const merged: Term[] = [];
    const index = new Map<Node, number>();
    for (const t of terms) {
      if (!t.rest) {
        constantTerm = constantTerm.add(t.coefficient);
        if (isZero(t.coefficient)) this.note('neutral');
        else if (++constants > 1) this.note('fold');
        continue;
      }
      const match = index.get(t.rest);
      if (match !== undefined) {
        const m = merged[match]!;
        m.coefficient = m.coefficient.add(t.coefficient);
        this.note('like-terms');
      } else {
        index.set(t.rest, merged.length);
        merged.push({ ...t });
      }
    }
    if (merged.some((t) => isZero(t.coefficient))) this.note('like-terms');
    const kept = merged.filter((t) => !isZero(t.coefficient));
    if (!isZero(constantTerm)) kept.push({ coefficient: constantTerm, rest: null });
    if (kept.length === 0) return [number(0), before];
    // Start with a positive term when there is one: "7-x" rather than "-x+7".
    const positive = kept.findIndex((t) => !t.coefficient.isNegative);
    if (positive > 0) kept.unshift(...kept.splice(positive, 1));
    let result: Node | null = null;
    for (const t of kept) {
      const negative = t.coefficient.isNegative;
      const piece = this.scale(negative ? t.coefficient.neg() : t.coefficient, t.rest);
      if (!result) result = negative ? negatePiece(piece) : piece;
      else result = negative ? subtract(result, piece) : add(result, piece);
    }
    return [result!, before];
  }

  // ---- products -----------------------------------------------------------------------------

  private addFactors(s: Node, inverse: boolean, state: { coefficient: Num; numbers: number }, top: Factor[], bottom: Factor[]) {
    switch (s.kind) {
      case 'number':
        if (inverse && isZero(s.num!)) {
          bottom.push({ base: s, exponent: one() }); // keep a division by zero visible
        } else {
          if (s.num!.is(1)) this.note('neutral');
          else if (isZero(s.num!)) this.note('zero');
          else if (++state.numbers > 1) this.note('fold');
          state.coefficient = inverse ? state.coefficient.div(s.num!) : state.coefficient.mul(s.num!);
        }
        return;
      case 'negate':
        state.coefficient = state.coefficient.neg();
        this.addFactors(s.left!, inverse, state, top, bottom);
        return;
      case 'multiply':
        this.addFactors(s.left!, inverse, state, top, bottom);
        this.addFactors(s.right!, inverse, state, top, bottom);
        return;
      case 'divide':
        this.addFactors(s.left!, inverse, state, top, bottom);
        this.addFactors(s.right!, !inverse, state, top, bottom);
        return;
      case 'power': {
        const exponent = s.right!;
        const base = s.left!;
        if (exponent.kind === 'number' && exponent.num!.isInteger && (base.kind === 'multiply' || base.kind === 'divide' || base.kind === 'negate')) {
          // (a b / c)^n = a^n b^n / c^n for a whole number n
          this.note('distribute-power');
          const inner = { coefficient: Num.int(1), numbers: 0 };
          const innerTop: Factor[] = [];
          const innerBottom: Factor[] = [];
          this.addFactors(base, false, inner, innerTop, innerBottom);
          const n = exponent.num!;
          state.coefficient = inverse ? state.coefficient.div(inner.coefficient.pow(n)) : state.coefficient.mul(inner.coefficient.pow(n));
          const flip = inverse !== n.isNegative;
          const size = n.isNegative ? n.neg() : n;
          for (const f of innerTop) (flip ? bottom : top).push({ base: f.base, exponent: this.run(multiply(f.exponent!, number(size))) });
          for (const f of innerBottom) (flip ? top : bottom).push({ base: f.base, exponent: this.run(multiply(f.exponent!, number(size))) });
          return;
        }
        if (exponent.kind === 'number' && exponent.num!.isNegative) {
          (inverse ? top : bottom).push({ base, exponent: number(exponent.num!.neg()) });
          return;
        }
        (inverse ? bottom : top).push({ base, exponent });
        return;
      }
      default:
        (inverse ? bottom : top).push({ base: s, exponent: one() });
    }
  }

  /** Merge equal bases (adding exponents). */
  private combine(factors: Factor[]): Factor[] {
    const merged: Factor[] = [];
    const index = new Map<Node, number>();
    for (const f of factors) {
      const match = index.get(f.base);
      if (match !== undefined) {
        const m = merged[match]!;
        m.exponent = this.run(add(m.exponent!, f.exponent!));
        this.note('combine-powers');
      } else {
        index.set(f.base, merged.length);
        merged.push({ ...f });
      }
    }
    return merged;
  }

  /** u^a / u^b = u^(a-b): equal bases above and below the fraction bar cancel. */
  private cancel(top: Factor[], bottom: Factor[]): Factor[] {
    const above = new Map<Node, number>();
    top.forEach((f, i) => above.set(f.base, i));
    for (let b = 0; b < bottom.length; ) {
      const below = bottom[b]!;
      const found = above.get(below.base);
      if (found === undefined || !top[found]!.exponent) {
        b++;
        continue;
      }
      const up = top[found]!;
      this.note('cancel');
      const difference = this.run(subtract(up.exponent!, below.exponent!));
      if (difference.kind === 'number' && difference.num!.isNegative) {
        below.exponent = number(difference.num!.neg());
        up.exponent = null;
        b++;
      } else {
        up.exponent = difference;
        bottom.splice(b, 1);
      }
    }
    return top.filter((f) => f.exponent);
  }

  /** Drop u^0 and put the factors in a canonical order. */
  private tidy(factors: Factor[]): Factor[] {
    if (factors.some((f) => isNumber(f.exponent!, 0))) this.note('neutral');
    const kept = factors.filter((f) => !isNumber(f.exponent!, 0));
    return kept
      .map((f, i) => ({ f, i }))
      .sort((a, b) => {
        const ra = rank(a.f.base);
        const rb = rank(b.f.base);
        if (ra !== rb) return ra - rb;
        const ka = keyOf(a.f.base);
        const kb = keyOf(b.f.base);
        return ka < kb ? -1 : ka > kb ? 1 : a.i - b.i;
      })
      .map((x) => x.f);
  }

  private product(factors: Factor[]): Node | null {
    let result: Node | null = null;
    for (const f of factors) {
      const piece = isNumber(f.exponent!, 1) ? f.base : this.makePower(f.base, f.exponent!);
      result = result ? multiply(result, piece) : piece;
    }
    return result;
  }

  private simplifyProduct(e: Node): [Node, Node | null] {
    const left = this.run(e.left!);
    const right = this.run(e.right!);
    const before = e.kind === 'multiply' ? multiply(left, right) : divide(left, right);
    const state = { coefficient: Num.int(1), numbers: 0 };
    let top: Factor[] = [];
    let bottom: Factor[] = [];
    this.addFactors(left, false, state, top, bottom);
    this.addFactors(right, e.kind === 'divide', state, top, bottom);
    if (isZero(state.coefficient)) return [number(0), before];
    top = this.combine(top);
    bottom = this.combine(bottom);
    top = this.cancel(top, bottom);
    // cancel() edits `bottom` in place; keep the same array
    top = this.tidy(top);
    bottom = this.tidy(bottom);
    const coefficient = state.coefficient;
    const negative = coefficient.isNegative;
    let size = negative ? coefficient.neg() : coefficient;
    const numerator = this.product(top);
    let denominator = this.product(bottom);
    if (denominator && size.exact && !size.isInteger) {
      // (p/q) u / v is written p u / (q v)
      denominator = this.scale(Num.int(size.den), denominator);
      size = Num.int(size.num);
    }
    let result = this.scale(size, numerator ?? one());
    if (denominator) result = divide(result, denominator);
    return [negative ? negatePiece(result) : result, before];
  }

  private makePower(base: Node, exponent: Node): Node {
    if (isNumber(exponent, 0) || isNumber(base, 1)) {
      this.note('neutral');
      return one();
    }
    if (isNumber(exponent, 1)) {
      this.note('neutral');
      return base;
    }
    if (base.kind === 'number' && exponent.kind === 'number') {
      if (isNumber(base, 0) && !exponent.num!.isNegative) {
        this.note('zero');
        return number(0);
      }
      const value = base.num!.pow(exponent.num!);
      if (value.exact) {
        this.note('fold');
        return number(value);
      }
      if (integral(value.value)) {
        this.note('fold');
        return fold(value.value);
      }
    }
    if (base.kind === 'power' && exponent.kind === 'number' && exponent.num!.isInteger) {
      this.note('power-of-power');
      return this.makePower(base.left!, this.run(multiply(base.right!, exponent))); // (u^a)^n = u^(an)
    }
    return power(base, exponent);
  }

  private makeCall(f: FnName, u: Node): Node {
    if (u.kind === 'number' || u.kind === 'constant') {
      const value = evaluate(call(f, u), 0);
      if (integral(value)) {
        this.note('evaluate');
        return fold(value);
      }
    }
    if (f === 'ln' && u.kind === 'function' && u.fn === 'exp') {
      this.note('ln-exp');
      return u.left!;
    }
    return call(f, u);
  }
}

function negatePiece(u: Node): Node {
  if (u.kind === 'number') return number(u.num!.neg());
  if (u.kind === 'negate') return u.left!;
  return negate(u);
}

let cache = new Map<Node, Node>();
let cacheGeneration = -1;

export function simplify(e: Node, tracer?: Tracer): Node {
  if (tracer) return new Simplifier(new Map(), tracer).run(e);
  if (cacheGeneration !== poolGeneration()) {
    cache = new Map();
    cacheGeneration = poolGeneration();
  }
  return new Simplifier(cache, undefined).run(e);
}

export { applyFunction };
