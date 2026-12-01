/**
 * The analysis of one function (src/analysis.cpp): its derivatives, its Taylor expansion and its
 * tangent line at a point, with every rule applied recorded as a Rewrite.
 */
import { Num } from './number';
import { LimitExceeded, add, evaluate, isNumber, multiply, nodeCount, number, power, resetPool, subtract, variable, withBudget, type Node } from './expr';
import { derivative } from './derivative';
import { parse, type ParseError } from './parser';
import type { Rewrite } from './rules';
import { taylorCoefficients, tangentCase, type TangentCase } from './series';
import { simplify } from './simplify';

/** New tree nodes one stage may create before it is given up (the program allows 1.5 million). */
export const MAX_NODES_PER_STAGE = 200_000;
/** Once a derivative has more nodes than this, the higher ones are not computed. */
export const MAX_DERIVATIVE_NODES = 4000;

export interface Stage {
  order: number;
  /** The expression differentiated (the previous derivative, simplified). */
  source: Node;
  /** Its derivative as the rules build it, not yet simplified. */
  raw: Node;
  simplified: Node;
  deriveSteps: Rewrite[];
  simplifySteps: Rewrite[];
}

export interface Analysis {
  input: Node;
  simplified: Node;
  /** Rewrites made while simplifying the input. */
  inputSteps: Rewrite[];
  stages: Stage[];
  omittedReason: string;
  point: number;
  /** c_0 .. c_n at `point`: c_k = f^(k)(point) / k! */
  taylor: number[];
  value: number;
  slope: number;
  tangent: TangentCase;
}

/** A number as it should read: a fraction with a small denominator when it is one, else six significant digits. */
export function readable(v: number): Num {
  const exact = Num.approximate(v);
  if (exact.exact || !Number.isFinite(v)) return exact;
  return Num.real(Number(v.toPrecision(6)));
}

export type Structure = Pick<Analysis, 'input' | 'simplified' | 'inputSteps' | 'stages' | 'omittedReason'>;

/** Simplifies `f` and differentiates it `derivativeOrder` times, recording every rule applied. */
export function analyseStructure(f: Node, derivativeOrder: number): Structure {
  const a: Structure = {
    input: f,
    simplified: f,
    inputSteps: [],
    stages: [],
    omittedReason: '',
  };
  return fillStructure(a, derivativeOrder);
}

export interface Expansion {
  point: number;
  taylor: number[];
  value: number;
  slope: number;
  tangent: TangentCase;
}

/** The Taylor coefficients, f(a), f'(a) and the kind of tangent at `point`. */
export function expand(f: Node, structure: Structure, seriesOrder: number, point: number): Expansion {
  const taylor = taylorCoefficients(f, point, seriesOrder);
  const value = evaluate(f, point);
  const slope = structure.stages.length ? evaluate(structure.stages[0]!.simplified, point) : taylor.length > 1 ? taylor[1]! : taylorCoefficients(f, point, 1)[1]!;
  return { point, taylor, value, slope, tangent: tangentCase(value, slope) };
}

export function analyse(f: Node, derivativeOrder: number, seriesOrder: number, point: number): Analysis {
  const structure = analyseStructure(f, derivativeOrder);
  return { ...structure, ...expand(f, structure, seriesOrder, point) };
}

function fillStructure(a: Structure, derivativeOrder: number): Structure {
  const f = a.input;
  try {
    a.simplified = withBudget(MAX_NODES_PER_STAGE, () => simplify(f, (s) => a.inputSteps.push(s)));
  } catch (error) {
    if (!(error instanceof LimitExceeded)) throw error;
    a.simplified = f; // too large to simplify: differentiate as typed
    a.inputSteps = [];
  }
  let current = a.simplified;
  for (let order = 1; order <= Math.max(derivativeOrder, 1); order++) {
    if (order > 1 && nodeCount(current) > MAX_DERIVATIVE_NODES) {
      a.omittedReason = `the derivative of order ${order - 1} has ${nodeCount(current)} nodes`;
      break;
    }
    try {
      const deriveSteps: Rewrite[] = [];
      const simplifySteps: Rewrite[] = [];
      const [raw, next] = withBudget(MAX_NODES_PER_STAGE, () => {
        const r = derivative(current, 'x', (s) => deriveSteps.push(s));
        return [r, simplify(r, (s) => simplifySteps.push(s))] as const;
      });
      a.stages.push({ order, source: current, raw, simplified: next, deriveSteps, simplifySteps });
      current = next;
    } catch (error) {
      if (!(error instanceof LimitExceeded)) throw error;
      a.omittedReason = `the derivative of order ${order} is too large to compute`;
      break;
    }
  }
  return a;
}

/** The Taylor polynomial sum c_k (x - a)^k as an expression (zero terms left out). */
export function taylorPolynomial(coefficients: number[], point: number): Node {
  const shift = simplify(subtract(variable('x'), number(readable(point))));
  let result: Node | null = null;
  coefficients.forEach((c, k) => {
    if (c === 0) return;
    const term = simplify(multiply(number(readable(c)), power(shift, number(k))));
    result = result ? add(result, term) : term;
  });
  return result ?? number(0);
}

/** The tangent y = f'(a)(x - a) + f(a) multiplied out, for a finite slope. */
export function tangentLine(value: number, slope: number, point: number): Node {
  const linear = simplify(multiply(number(readable(slope)), variable('x')));
  const intercept = readable(value - slope * point);
  if (isNumber(linear, 0)) return number(intercept);
  if (intercept.value === 0) return linear;
  return add(linear, number(intercept));
}

export interface Parsed {
  ok: true;
  node: Node;
}

/** Parses `text` in a fresh node pool and runs the analysis; errors are reported with their column. */
export function analyseText(text: string, derivativeOrder: number, seriesOrder: number, point: number): { analysis: Analysis; error?: undefined } | { analysis?: undefined; error: ParseError } {
  resetPool();
  const parsed = parse(text);
  if (parsed.error) return { error: parsed.error };
  return { analysis: analyse(parsed.expression, derivativeOrder, seriesOrder, point) };
}
