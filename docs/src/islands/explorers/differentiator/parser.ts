/**
 * The parser of the C++ project (src/parser.cpp): numbers, the letters a-z, pi and e, the operators
 * + - * / ^ (^ right associative, unary minus below the power: -x^2 = -(x^2)), brackets and the
 * twelve functions written f(...). There is no implicit multiplication. Errors carry their column.
 */
import { Num } from './number';
import {
  FUNCTIONS,
  add,
  call,
  constant,
  divide,
  multiply,
  negate,
  number,
  power,
  subtract,
  variable,
  type FnName,
  type Node,
} from './expr';

export const MAX_INPUT_CHARS = 2000;
const MAX_NESTING = 500;
const MAX_TREE_DEPTH = 1000;

export interface ParseError {
  column: number;
  message: string;
}

export type ParseResult = { expression: Node; error?: undefined } | { expression?: undefined; error: ParseError };

interface Token {
  type: 'number' | 'name' | 'symbol' | 'end';
  column: number;
  text: string;
  value: number;
}

class Failure {
  constructor(readonly error: ParseError) {}
}

const isDigit = (c: string) => c >= '0' && c <= '9';
const isLetter = (c: string) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (c === ' ' || c === '\t') {
      i++;
      continue;
    }
    const token: Token = { type: 'end', column: i + 1, text: '', value: 0 };
    if (isDigit(c) || (c === '.' && i + 1 < text.length && isDigit(text[i + 1]!))) {
      let end = i;
      while (end < text.length && isDigit(text[end]!)) end++;
      if (end < text.length && text[end] === '.') {
        end++;
        while (end < text.length && isDigit(text[end]!)) end++;
      }
      // an exponent only when digits follow: "2e" is the number 2 and then Euler's number
      if (end < text.length && (text[end] === 'e' || text[end] === 'E')) {
        let digits = end + 1;
        if (digits < text.length && (text[digits] === '+' || text[digits] === '-')) digits++;
        if (digits < text.length && isDigit(text[digits]!)) {
          end = digits;
          while (end < text.length && isDigit(text[end]!)) end++;
        }
      }
      token.type = 'number';
      token.text = text.slice(i, end);
      token.value = Number(token.text);
      if (!Number.isFinite(token.value)) throw new Failure({ column: token.column, message: `the number '${token.text}' is too large` });
      i = end;
    } else if (isLetter(c)) {
      let end = i;
      while (end < text.length && isLetter(text[end]!)) end++;
      token.type = 'name';
      token.text = text.slice(i, end);
      i = end;
    } else if ('+-*/^()'.includes(c)) {
      token.type = 'symbol';
      token.text = c;
      i++;
    } else {
      throw new Failure({ column: i + 1, message: `unexpected character '${c.charCodeAt(0) < 32 ? `\\x${c.charCodeAt(0)}` : c}'` });
    }
    tokens.push(token);
  }
  tokens.push({ type: 'end', column: text.length + 1, text: '', value: 0 });
  return tokens;
}

class Parser {
  private position = 0;
  private depth = 0;
  constructor(private readonly tokens: Token[]) {}

  parseAll(): Node {
    const e = this.expression();
    if (this.peek().type !== 'end') this.fail(this.peek(), `unexpected '${this.peek().text}'`);
    return e;
  }

  private peek(): Token {
    return this.tokens[this.position]!;
  }

  private accept(symbol: string): boolean {
    const t = this.peek();
    if (t.type === 'symbol' && t.text === symbol) {
      this.position++;
      return true;
    }
    return false;
  }

  private fail(token: Token, message: string): never {
    throw new Failure({ column: token.column, message });
  }

  private bounded(e: Node, at: Token): Node {
    if (e.depth > MAX_TREE_DEPTH) this.fail(at, 'expression nested too deeply');
    return e;
  }

  private expression(): Node {
    let e = this.term();
    for (;;) {
      const at = this.peek();
      if (this.accept('+')) e = this.bounded(add(e, this.term()), at);
      else if (this.accept('-')) e = this.bounded(subtract(e, this.term()), at);
      else return e;
    }
  }

  private term(): Node {
    let e = this.unary();
    for (;;) {
      const at = this.peek();
      if (this.accept('*')) e = this.bounded(multiply(e, this.unary()), at);
      else if (this.accept('/')) e = this.bounded(divide(e, this.unary()), at);
      else return e;
    }
  }

  private unary(): Node {
    if (++this.depth > MAX_NESTING) this.fail(this.peek(), 'expression nested too deeply');
    try {
      const at = this.peek();
      if (this.accept('-')) return this.bounded(negate(this.unary()), at);
      return this.powerLevel();
    } finally {
      this.depth--;
    }
  }

  private powerLevel(): Node {
    const base = this.primary();
    const at = this.peek();
    if (this.accept('^')) return this.bounded(power(base, this.unary()), at);
    return base;
  }

  private primary(): Node {
    const token = this.peek();
    switch (token.type) {
      case 'number':
        this.position++;
        return number(Num.fromLiteral(token.text, token.value));
      case 'name': {
        this.position++;
        if (token.text === 'pi') return constant('pi');
        if (token.text === 'e') return constant('e');
        if ((FUNCTIONS as readonly string[]).includes(token.text)) {
          if (!this.accept('(')) this.fail(this.peek(), `expected '(' after ${token.text}`);
          const argument = this.expression();
          if (!this.accept(')')) this.fail(this.peek(), "expected ')'");
          return this.bounded(call(token.text as FnName, argument), token);
        }
        if (token.text.length === 1 && token.text >= 'a' && token.text <= 'z') return variable(token.text);
        return this.fail(token, `unknown name '${token.text}'`);
      }
      case 'symbol':
        if (token.text === '(') {
          this.position++;
          const inner = this.expression();
          if (!this.accept(')')) this.fail(this.peek(), "expected ')'");
          return inner;
        }
        return this.fail(token, `unexpected '${token.text}'`);
      default:
        return this.fail(token, 'unexpected end of input');
    }
  }
}

export function parse(text: string): ParseResult {
  if (text.length > MAX_INPUT_CHARS) return { error: { column: MAX_INPUT_CHARS + 1, message: `the expression is longer than ${MAX_INPUT_CHARS} characters` } };
  try {
    return { expression: new Parser(tokenize(text)).parseAll() };
  } catch (failure) {
    if (failure instanceof Failure) return { error: failure.error };
    throw failure;
  }
}

/** The error as the program prints it: message with column, the text and a caret under the column. */
export function describeError(error: ParseError, text: string): string {
  return `Error: ${error.message} at column ${error.column}.\n  ${text}\n  ${' '.repeat(Math.max(0, error.column - 1))}^`;
}
