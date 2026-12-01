/** Glue between the calculus modules and the explorer: parsing, analysis and the typeset results. */
import { analyseStructure, expand, readable, tangentLine, taylorPolynomial, type Expansion, type Structure } from './analysis';
import { evaluate, number as makeNumber, resetPool, type Node } from './expr';
import { describeError, parse, type ParseError } from './parser';
import { derivativeTex, toTex, toText } from './printer';

export interface Base {
  text: string;
  error: { error: ParseError; shown: string } | null;
  structure: Structure | null;
  derivativeOrder: number;
}

/** Parses in a fresh node pool, simplifies and differentiates. */
export function buildBase(text: string, derivativeOrder: number): Base {
  resetPool();
  const parsed = parse(text);
  if (parsed.error) return { text, error: { error: parsed.error, shown: describeError(parsed.error, text) }, structure: null, derivativeOrder };
  return { text, error: null, structure: analyseStructure(parsed.expression, derivativeOrder), derivativeOrder };
}

export interface Typeset {
  name: string;
  /** Plain-text accessible name. */
  label: string;
  tex: string;
}

export interface Details {
  expansion: Expansion;
  polynomial: Node;
  polynomialTex: string;
  tangentTex: string | null;
  tangentMessage: string | null;
  tangentFn: ((x: number) => number) | null;
  taylorFn: (x: number) => number;
  /** f^(k)(a) / k! shown as exact fractions when they are. */
  coefficients: { k: number; value: number; text: string; derivative: number }[];
}

const MAX_TEX = 4000;

export const typeset = (e: Node): string => {
  const tex = toTex(e);
  return tex.length > MAX_TEX ? String.raw`\text{(too long to typeset: ${toText(e).length} characters)}` : tex;
};

export function buildDetails(base: Base, taylorOrder: number, point: number): Details | null {
  const s = base.structure;
  if (!s) return null;
  const expansion = expand(s.input, s, taylorOrder, point);
  const polynomial = taylorPolynomial(expansion.taylor, point);
  const coefficients = expansion.taylor.map((value, k) => {
    let factorial = 1;
    for (let i = 2; i <= k; i++) factorial *= i;
    return { k, value, derivative: value * factorial, text: Number.isFinite(value) ? toText(makeNumber(readable(value))) : String(value) };
  });
  let tangentTex: string | null = null;
  let tangentMessage: string | null = null;
  let tangentFn: ((x: number) => number) | null = null;
  switch (expansion.tangent) {
    case 'line':
      tangentTex = `y = ${toTex(tangentLine(expansion.value, expansion.slope, point))}`;
      tangentFn = (x) => expansion.value + expansion.slope * (x - point);
      break;
    case 'vertical':
      tangentMessage = `f(a) is finite but the slope is infinite: the tangent is the vertical line x = ${readableText(point)}.`;
      break;
    case 'undefined-value':
      tangentMessage = `f is not defined at a = ${readableText(point)}, so there is no tangent.`;
      break;
    case 'undefined-slope':
      tangentMessage = `f(a) is defined but f′(a) has no value at a = ${readableText(point)}, so there is no tangent.`;
      break;
  }
  const c = expansion.taylor;
  const taylorFn = (x: number) => {
    const t = x - point;
    let sum = 0;
    for (let k = c.length - 1; k >= 0; k--) sum = sum * t + (c[k] === 0 ? 0 : c[k]!);
    return sum;
  };
  return { expansion, polynomial, polynomialTex: typeset(polynomial), tangentTex, tangentMessage, tangentFn, taylorFn, coefficients };
}

function readableText(v: number): string {
  return toText(makeNumber(readable(v)));
}

export function functionsOf(base: Base): { f: (x: number) => number; d1: ((x: number) => number) | null; d2: ((x: number) => number) | null } | null {
  const s = base.structure;
  if (!s) return null;
  const input = s.input;
  const d1 = s.stages[0]?.simplified;
  const d2 = s.stages[1]?.simplified;
  return {
    f: (x) => evaluate(input, x),
    d1: d1 ? (x) => evaluate(d1, x) : null,
    d2: d2 ? (x) => evaluate(d2, x) : null,
  };
}

export function derivativeLabel(order: number): string {
  return derivativeTex(order);
}
