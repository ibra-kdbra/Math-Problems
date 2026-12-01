/** The rules the differentiator and the simplifier apply, as named in src/rules.cpp, and the tracer that reports them. */
import { dependsOn, type Node } from './expr';

export interface RuleInfo {
  key: string;
  title: string;
  /** The general form of the rule in TeX. */
  tex: string;
}

export const RULES: readonly RuleInfo[] = [
  // differentiation
  { key: 'constant', title: 'Constant rule', tex: "c' = 0" },
  { key: 'variable', title: 'Variable rule', tex: "x' = 1" },
  { key: 'negation', title: 'Negation rule', tex: "(-u)' = -u'" },
  { key: 'sum', title: 'Sum rule', tex: "(u+w)' = u' + w'" },
  { key: 'difference', title: 'Difference rule', tex: "(u-w)' = u' - w'" },
  { key: 'product', title: 'Product rule', tex: "(u\\,w)' = u'\\,w + u\\,w'" },
  { key: 'quotient', title: 'Quotient rule', tex: "\\left(\\frac{u}{w}\\right)' = \\frac{u'\\,w - u\\,w'}{w^{2}}" },
  { key: 'power-constant', title: 'Power rule (constant exponent)', tex: "(u^{c})' = c\\,u^{c-1}\\,u'" },
  { key: 'exponential', title: 'Exponential rule (constant base)', tex: "(c^{w})' = c^{w}\\,\\ln c\\;w'" },
  { key: 'power-general', title: 'General power rule', tex: "(u^{w})' = u^{w-1}\\left(w\\,u' + u\\,w'\\ln u\\right)" },
  { key: 'chain:sin', title: 'Chain rule for sin', tex: "\\sin(u)' = \\cos(u)\\,u'" },
  { key: 'chain:cos', title: 'Chain rule for cos', tex: "\\cos(u)' = -\\sin(u)\\,u'" },
  { key: 'chain:tan', title: 'Chain rule for tan', tex: "\\tan(u)' = \\frac{u'}{\\cos^{2}(u)}" },
  { key: 'chain:asin', title: 'Chain rule for asin', tex: "\\arcsin(u)' = \\frac{u'}{\\sqrt{1-u^{2}}}" },
  { key: 'chain:acos', title: 'Chain rule for acos', tex: "\\arccos(u)' = -\\frac{u'}{\\sqrt{1-u^{2}}}" },
  { key: 'chain:atan', title: 'Chain rule for atan', tex: "\\arctan(u)' = \\frac{u'}{1+u^{2}}" },
  { key: 'chain:sinh', title: 'Chain rule for sinh', tex: "\\sinh(u)' = \\cosh(u)\\,u'" },
  { key: 'chain:cosh', title: 'Chain rule for cosh', tex: "\\cosh(u)' = \\sinh(u)\\,u'" },
  { key: 'chain:tanh', title: 'Chain rule for tanh', tex: "\\tanh(u)' = \\frac{u'}{\\cosh^{2}(u)}" },
  { key: 'chain:exp', title: 'Chain rule for exp', tex: "(e^{u})' = e^{u}\\,u'" },
  { key: 'chain:ln', title: 'Chain rule for ln', tex: "\\ln(u)' = \\frac{u'}{u}" },
  { key: 'chain:sqrt', title: 'Chain rule for sqrt', tex: "\\sqrt{u}' = \\frac{u'}{2\\sqrt{u}}" },
  // simplification
  { key: 'fold', title: 'Numbers combined', tex: '3 + 4 = 7,\\quad \\frac{1}{2}\\cdot\\frac{2}{3} = \\frac{1}{3}' },
  { key: 'like-terms', title: 'Like terms collected', tex: 'a\\,t + b\\,t = (a+b)\\,t' },
  { key: 'neutral', title: 'Neutral elements removed', tex: 'u + 0 = u,\\quad 1\\cdot u = u,\\quad u^{1} = u,\\quad u^{0} = 1' },
  { key: 'zero', title: 'Zero factor', tex: '0\\cdot u = 0' },
  { key: 'combine-powers', title: 'Equal bases combined', tex: 'u^{a}\\,u^{b} = u^{a+b}' },
  { key: 'cancel', title: 'Common factors cancelled', tex: '\\frac{u^{a}}{u^{b}} = u^{a-b}' },
  { key: 'distribute-power', title: 'Power of a product', tex: '(u\\,w)^{n} = u^{n}\\,w^{n}' },
  { key: 'power-of-power', title: 'Power of a power', tex: '(u^{a})^{n} = u^{a\\,n}' },
  { key: 'double-negation', title: 'Double negation', tex: '-(-u) = u' },
  { key: 'evaluate', title: 'Function of a number evaluated', tex: '\\cos 0 = 1,\\quad \\sqrt{4} = 2' },
  { key: 'ln-exp', title: 'Logarithm of an exponential', tex: '\\ln(e^{u}) = u' },
  { key: 'normalise', title: 'Written in the canonical order', tex: 'u\\,w = w\\,u' },
];

export function ruleInfo(key: string): RuleInfo {
  return RULES.find((r) => r.key === key) ?? { key, title: key, tex: '' };
}

export type Phase = 'derive' | 'simplify';

/** One application of a rule: `before` is rewritten to `after`. */
export interface Rewrite {
  phase: Phase;
  /** Key of the rule; for simplification the main rule. */
  rule: string;
  /** Simplify: further rules the same rewrite used. */
  also: string[];
  before: Node;
  after: Node;
  /** Derive: the operands the rule uses ("u", "w", "u'", "w'", "c"). */
  parts: [string, Node][];
  /** Nesting of the sub-expression. */
  depth: number;
  /** Derive: order of entering the node (pre-order). */
  sequence: number;
  /** Nothing a reader needs to see (a constant has derivative 0). */
  trivial: boolean;
}

export type Tracer = (step: Rewrite) => void;

/** The keys of the differentiation rules that differentiating `e` applies, in teaching order. */
export function rulesUsed(e: Node): string[] {
  const seen = new Set<Node>();
  const keys = new Set<string>();
  const pending: Node[] = [e];
  while (pending.length) {
    const n = pending.pop()!;
    if (seen.has(n)) continue;
    seen.add(n);
    if (!dependsOn(n)) {
      keys.add('constant');
      continue;
    }
    switch (n.kind) {
      case 'variable': keys.add('variable'); break;
      case 'negate': keys.add('negation'); break;
      case 'add': keys.add('sum'); break;
      case 'subtract': keys.add('difference'); break;
      case 'multiply': keys.add('product'); break;
      case 'divide': keys.add('quotient'); break;
      case 'power': keys.add(!dependsOn(n.right!) ? 'power-constant' : !dependsOn(n.left!) ? 'exponential' : 'power-general'); break;
      case 'function': keys.add(`chain:${n.fn}`); break;
      default: break;
    }
    if (n.left) pending.push(n.left);
    if (n.right) pending.push(n.right);
  }
  const ordered: string[] = [];
  for (const rule of RULES) {
    if (rule.key === 'fold') break;
    if (keys.has(rule.key)) ordered.push(rule.key);
  }
  return ordered;
}
