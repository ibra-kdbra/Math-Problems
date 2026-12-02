/** Differentiation rules applied recursively on the expression graph, as in src/derivative.cpp. */
import { add, call, dependsOn, divide, multiply, negate, number, power, subtract, type FnName, type Node } from './expr';
import type { Tracer } from './rules';

const one = () => number(1);

/** g'(u) for the outer function g of g(u); the chain rule multiplies by u'. */
function outerDerivative(f: FnName, u: Node): Node {
  switch (f) {
    case 'sin': return call('cos', u);
    case 'cos': return negate(call('sin', u));
    case 'tan': return divide(one(), power(call('cos', u), number(2)));
    case 'asin': return divide(one(), call('sqrt', subtract(one(), power(u, number(2)))));
    case 'acos': return negate(divide(one(), call('sqrt', subtract(one(), power(u, number(2))))));
    case 'atan': return divide(one(), add(one(), power(u, number(2))));
    case 'sinh': return call('cosh', u);
    case 'cosh': return call('sinh', u);
    case 'tanh': return divide(one(), power(call('cosh', u), number(2)));
    case 'exp': return call('exp', u);
    case 'ln': return divide(one(), u);
    case 'sqrt': return divide(one(), multiply(number(2), call('sqrt', u)));
  }
}

export function derivative(root: Node, variable: string, tracer?: Tracer): Node {
  const memo = new Map<Node, Node>();
  let counter = 0;
  let depth = 0;

  const diff = (e: Node): Node => {
    const cached = memo.get(e);
    if (cached) return cached;
    const sequence = counter++;
    depth++;
    let rule = '';
    let parts: [string, Node][] = [];
    const set = (r: string, p: [string, Node][] = []) => {
      rule = r;
      parts = p;
    };
    let result: Node;
    try {
      result = apply(e, set);
    } finally {
      depth--;
    }
    if (tracer) {
      tracer({
        phase: 'derive',
        rule,
        also: [],
        before: e,
        after: result,
        parts,
        depth,
        sequence,
        trivial: rule === 'constant' || rule === 'variable',
      });
    }
    memo.set(e, result);
    return result;
  };

  const apply = (e: Node, set: (rule: string, parts?: [string, Node][]) => void): Node => {
    if (!dependsOn(e, variable)) {
      set('constant');
      return number(0);
    }
    switch (e.kind) {
      case 'variable':
        set('variable');
        return one();
      case 'negate': {
        const du = diff(e.left!);
        set('negation', [['u', e.left!], ["u'", du]]);
        return negate(du);
      }
      case 'add':
      case 'subtract': {
        const du = diff(e.left!);
        const dw = diff(e.right!);
        set(e.kind === 'add' ? 'sum' : 'difference', [['u', e.left!], ['w', e.right!], ["u'", du], ["w'", dw]]);
        return e.kind === 'add' ? add(du, dw) : subtract(du, dw);
      }
      case 'multiply': {
        const du = diff(e.left!);
        const dw = diff(e.right!);
        set('product', [['u', e.left!], ['w', e.right!], ["u'", du], ["w'", dw]]);
        return add(multiply(du, e.right!), multiply(e.left!, dw));
      }
      case 'divide': {
        const du = diff(e.left!);
        const dw = diff(e.right!);
        set('quotient', [['u', e.left!], ['w', e.right!], ["u'", du], ["w'", dw]]);
        return divide(subtract(multiply(du, e.right!), multiply(e.left!, dw)), power(e.right!, number(2)));
      }
      case 'power': {
        const u = e.left!;
        const w = e.right!;
        if (!dependsOn(w, variable)) {
          const du = diff(u);
          set('power-constant', [['u', u], ['c', w], ["u'", du]]);
          return multiply(multiply(w, power(u, subtract(w, one()))), du);
        }
        if (!dependsOn(u, variable)) {
          const dw = diff(w);
          set('exponential', [['c', u], ['w', w], ["w'", dw]]);
          return multiply(multiply(e, call('ln', u)), dw);
        }
        const du = diff(u);
        const dw = diff(w);
        set('power-general', [['u', u], ['w', w], ["u'", du], ["w'", dw]]);
        return multiply(power(u, subtract(w, one())), add(multiply(w, du), multiply(multiply(u, dw), call('ln', u))));
      }
      case 'function': {
        const du = diff(e.left!);
        set(`chain:${e.fn}`, [['u', e.left!], ["u'", du]]);
        if (e.fn === 'ln') return divide(du, e.left!);
        return multiply(outerDerivative(e.fn!, e.left!), du);
      }
      default:
        set('constant');
        return number(0);
    }
  };

  return diff(root);
}
