// Equa Plot: formula parser and evaluator.
// SPDX-License-Identifier: MIT
//
// Grammar (lowest precedence first). Binary operators are left associative
// except '^', which is right associative so that 2^3^2 = 2^(3^2) = 512. A
// leading minus binds more loosely than '^', so -x^2 = -(x^2) as in ordinary
// mathematical notation, while 2^-x is accepted and means 2^(-x).
//
//     sum      := product  { ("+" | "-") product }
//     product  := signed   { ("*" | "/" | "%") signed }
//     signed   := ("+" | "-") signed | power
//     power    := primary  [ ("^" | "**") signed ]
//     primary  := number | "x" | constant | name "(" sum { "," sum } ")" | "(" sum ")"
//
// Each rule emits postfix code for its operands before the operator itself,
// so the instruction sequence for "1 + 2*x" is: 1, 2, x, *, +.
#include "expression.hpp"

#include <algorithm>
#include <array>
#include <charconv>
#include <cmath>
#include <utility>

namespace equaplot {
namespace {

// ---------------------------------------------------------------------------
// Built-in functions and constants
// ---------------------------------------------------------------------------

// Floored modulo: the result has the sign of the divisor, so mod(x, 1) is a
// sawtooth on the whole real line (C's fmod would mirror it for negative x).
double floored_mod(double a, double b) { return a - b * std::floor(a / b); }

// The median of three numbers. For lo <= hi, median(lo, v, hi) clamps v to
// [lo, hi] whichever of the two usual argument orders is used: clamp(lo, v, hi)
// as in exprtk or clamp(v, lo, hi) as in C++. NaN anywhere gives NaN, so a
// domain error inside a clamp is not hidden.
double median3(double a, double b, double c) {
    if (std::isnan(a) || std::isnan(b) || std::isnan(c)) return std::nan("");
    return std::max(std::min(a, b), std::min(std::max(a, b), c));
}

double sign(double v) { return v > 0.0 ? 1.0 : (v < 0.0 ? -1.0 : v); }

struct Builtin {
    std::string_view name;
    int arity;
    double (*fn1)(double);
    double (*fn2)(double, double);
    double (*fn3)(double, double, double);
    std::string_view description;
};

using F1 = double (*)(double);
using F2 = double (*)(double, double);
using F3 = double (*)(double, double, double);

Builtin one(std::string_view name, F1 f, std::string_view what) { return {name, 1, f, nullptr, nullptr, what}; }
Builtin two(std::string_view name, F2 f, std::string_view what) { return {name, 2, nullptr, f, nullptr, what}; }
Builtin three(std::string_view name, F3 f, std::string_view what) { return {name, 3, nullptr, nullptr, f, what}; }

const std::vector<Builtin>& builtins() {
    // Captureless lambdas pick the double overload of each <cmath> function.
    static const std::vector<Builtin> table = {
        one("sin", [](double v) { return std::sin(v); }, "sine (radians)"),
        one("cos", [](double v) { return std::cos(v); }, "cosine"),
        one("tan", [](double v) { return std::tan(v); }, "tangent"),
        one("cot", [](double v) { return 1.0 / std::tan(v); }, "cotangent"),
        one("sec", [](double v) { return 1.0 / std::cos(v); }, "secant"),
        one("csc", [](double v) { return 1.0 / std::sin(v); }, "cosecant"),
        one("asin", [](double v) { return std::asin(v); }, "inverse sine"),
        one("acos", [](double v) { return std::acos(v); }, "inverse cosine"),
        one("atan", [](double v) { return std::atan(v); }, "inverse tangent"),
        one("sinh", [](double v) { return std::sinh(v); }, "hyperbolic sine"),
        one("cosh", [](double v) { return std::cosh(v); }, "hyperbolic cosine"),
        one("tanh", [](double v) { return std::tanh(v); }, "hyperbolic tangent"),
        one("asinh", [](double v) { return std::asinh(v); }, "inverse hyperbolic sine"),
        one("acosh", [](double v) { return std::acosh(v); }, "inverse hyperbolic cosine"),
        one("atanh", [](double v) { return std::atanh(v); }, "inverse hyperbolic tangent"),
        one("exp", [](double v) { return std::exp(v); }, "e to the power v"),
        one("log", [](double v) { return std::log(v); }, "natural logarithm"),
        one("ln", [](double v) { return std::log(v); }, "natural logarithm"),
        one("log10", [](double v) { return std::log10(v); }, "base-10 logarithm"),
        one("log2", [](double v) { return std::log2(v); }, "base-2 logarithm"),
        one("sqrt", [](double v) { return std::sqrt(v); }, "square root"),
        one("cbrt", [](double v) { return std::cbrt(v); }, "cube root (also of negatives)"),
        one("abs", [](double v) { return std::fabs(v); }, "absolute value"),
        one("sign", sign, "-1, 0 or 1"),
        one("floor", [](double v) { return std::floor(v); }, "round down"),
        one("ceil", [](double v) { return std::ceil(v); }, "round up"),
        one("round", [](double v) { return std::round(v); }, "round to nearest, halves away from 0"),
        one("trunc", [](double v) { return std::trunc(v); }, "round toward 0"),
        one("erf", [](double v) { return std::erf(v); }, "error function"),
        one("gamma", [](double v) { return std::tgamma(v); }, "gamma function, gamma(n+1) = n!"),
        two("atan2", [](double y, double x) { return std::atan2(y, x); }, "angle of the point (x, y): atan2(y, x)"),
        two("pow", [](double a, double b) { return std::pow(a, b); }, "a to the power b, same as a^b"),
        two("min", [](double a, double b) { return std::fmin(a, b); }, "smaller of a and b"),
        two("max", [](double a, double b) { return std::fmax(a, b); }, "larger of a and b"),
        two("mod", floored_mod, "a - b*floor(a/b), same as a % b"),
        two("hypot", [](double a, double b) { return std::hypot(a, b); }, "sqrt(a^2 + b^2)"),
        three("clamp", median3, "clamp(lo, v, hi): v limited to [lo, hi]"),
    };
    return table;
}

const Builtin* find_builtin(std::string_view name) {
    for (const Builtin& b : builtins())
        if (b.name == name) return &b;
    return nullptr;
}

constexpr double kPi = 3.14159265358979323846;
constexpr double kE = 2.71828182845904523536;

std::optional<double> find_constant(std::string_view name) {
    if (name == "pi") return kPi;
    if (name == "e") return kE;
    return std::nullopt;
}

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

enum class Tok { Number, Name, Plus, Minus, Star, Slash, Percent, Caret, LParen, RParen, Comma, End };

struct Token {
    Tok kind;
    std::size_t pos;  // byte offset of the first character
    std::size_t len;  // length in bytes
    double number;    // value of a Number token
};

bool is_digit(char c) { return c >= '0' && c <= '9'; }
bool is_name_start(char c) { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '_'; }
bool is_name_char(char c) { return is_name_start(c) || is_digit(c); }

// Thrown inside the compiler only; compile() converts it to a ParseError.
struct SyntaxError {
    std::size_t position;
    std::string message;
};

std::string column_of(std::size_t pos) { return std::to_string(pos + 1); }

}  // namespace

// ---------------------------------------------------------------------------
// Compiler: tokenizer + recursive-descent parser that emits postfix code
// ---------------------------------------------------------------------------

class Compiler {
public:
    explicit Compiler(std::string_view text) : text_(text) {}

    Expression run() {
        tokenize();
        if (peek().kind == Tok::End) throw SyntaxError{0, "the formula is empty"};
        parse_sum();
        if (peek().kind != Tok::End) reject_after_value(peek());
        Expression result;
        result.source_ = std::string(text_);
        result.code_ = std::move(code_);
        return result;
    }

private:
    using Op = Expression::Op;
    using Instruction = Expression::Instruction;

    static constexpr int kMaxNesting = 64;

    // Counts recursion through parentheses, signs and powers so that hostile
    // input like 10'000 opening parentheses is an error, not a stack overflow.
    class NestingGuard {
    public:
        NestingGuard(Compiler& c, std::size_t pos) : c_(c) {
            if (++c_.nesting_ > kMaxNesting) throw SyntaxError{pos, "the formula is nested too deeply"};
        }
        ~NestingGuard() { --c_.nesting_; }
        NestingGuard(const NestingGuard&) = delete;
        NestingGuard& operator=(const NestingGuard&) = delete;

    private:
        Compiler& c_;
    };

    void tokenize() {
        std::size_t i = 0;
        const std::size_t n = text_.size();
        while (i < n) {
            const char c = text_[i];
            if (c == ' ' || c == '\t' || c == '\n' || c == '\r') {
                ++i;
                continue;
            }
            if (is_digit(c) || (c == '.' && i + 1 < n && is_digit(text_[i + 1]))) {
                i = lex_number(i);
                continue;
            }
            if (is_name_start(c)) {
                std::size_t j = i + 1;
                while (j < n && is_name_char(text_[j])) ++j;
                tokens_.push_back({Tok::Name, i, j - i, 0.0});
                i = j;
                continue;
            }
            Tok kind = Tok::End;
            std::size_t len = 1;
            switch (c) {
            case '+': kind = Tok::Plus; break;
            case '-': kind = Tok::Minus; break;
            case '*':
                kind = Tok::Star;
                if (i + 1 < n && text_[i + 1] == '*') {
                    kind = Tok::Caret;
                    len = 2;
                }
                break;
            case '/': kind = Tok::Slash; break;
            case '%': kind = Tok::Percent; break;
            case '^': kind = Tok::Caret; break;
            case '(': kind = Tok::LParen; break;
            case ')': kind = Tok::RParen; break;
            case ',': kind = Tok::Comma; break;
            default:
                if (static_cast<unsigned char>(c) >= 0x80)
                    throw SyntaxError{i, "unsupported character (formulas are plain ASCII; write pi, not the Greek letter)"};
                throw SyntaxError{i, std::string("unexpected character '") + c + "'"};
            }
            tokens_.push_back({kind, i, len, 0.0});
            i += len;
        }
        tokens_.push_back({Tok::End, n, 0, 0.0});
    }

    // Scans digits [. digits] [e [+-] digits] starting at `start` and returns
    // the index just past the number. std::from_chars is locale independent,
    // so "0.5" parses the same everywhere.
    std::size_t lex_number(std::size_t start) {
        const std::size_t n = text_.size();
        std::size_t j = start;
        while (j < n && is_digit(text_[j])) ++j;
        if (j < n && text_[j] == '.') {
            ++j;
            while (j < n && is_digit(text_[j])) ++j;
        }
        if (j < n && (text_[j] == 'e' || text_[j] == 'E')) {
            std::size_t k = j + 1;
            if (k < n && (text_[k] == '+' || text_[k] == '-')) ++k;
            if (k < n && is_digit(text_[k])) {
                while (k < n && is_digit(text_[k])) ++k;
                j = k;
            }
        }
        double value = 0.0;
        const char* first = text_.data() + start;
        const char* last = text_.data() + j;
        const auto [end, ec] = std::from_chars(first, last, value);
        if (ec == std::errc::result_out_of_range) throw SyntaxError{start, "number is too large"};
        if (ec != std::errc() || end != last) throw SyntaxError{start, "malformed number"};
        tokens_.push_back({Tok::Number, start, j - start, value});
        return j;
    }

    const Token& peek() const { return tokens_[next_]; }
    const Token& take() { return tokens_[next_++]; }
    std::string_view text_of(const Token& t) const { return text_.substr(t.pos, t.len); }

    std::string describe(const Token& t) const {
        if (t.kind == Tok::End) return "the end of the formula";
        return "'" + std::string(text_of(t)) + "'";
    }

    // Appends an instruction and tracks how many values the program keeps on
    // the stack, so evaluation can use a fixed-size array.
    void emit(Instruction ins, int stack_effect, std::size_t pos) {
        code_.push_back(ins);
        depth_ = static_cast<std::size_t>(static_cast<long long>(depth_) + stack_effect);
        if (depth_ > Expression::kStackCapacity) throw SyntaxError{pos, "the formula is too complex to evaluate"};
    }

    void emit_op(Op op, int stack_effect, std::size_t pos) {
        Instruction ins;
        ins.op = op;
        emit(ins, stack_effect, pos);
    }

    // Called when a complete value has been parsed and the next token can not
    // continue it. Explains the most likely mistake.
    [[noreturn]] void reject_after_value(const Token& t) const {
        switch (t.kind) {
        case Tok::Number:
        case Tok::Name:
        case Tok::LParen:
            throw SyntaxError{t.pos, "missing operator before " + describe(t) + " (write products with '*', e.g. 2*x)"};
        case Tok::RParen: throw SyntaxError{t.pos, "unmatched ')'"};
        case Tok::Comma: throw SyntaxError{t.pos, "',' is only allowed between the arguments of a function"};
        default: throw SyntaxError{t.pos, "unexpected " + describe(t)};
        }
    }

    // After an opening parenthesis at `open_pos`, requires the closing one.
    void expect_close(std::size_t open_pos) {
        const Token& t = peek();
        if (t.kind == Tok::RParen) {
            take();
            return;
        }
        if (t.kind == Tok::End) throw SyntaxError{t.pos, "missing ')' to close the '(' at column " + column_of(open_pos)};
        reject_after_value(t);
    }

    void parse_sum() {
        parse_product();
        while (peek().kind == Tok::Plus || peek().kind == Tok::Minus) {
            const Token op = take();
            parse_product();
            emit_op(op.kind == Tok::Plus ? Op::Add : Op::Subtract, -1, op.pos);
        }
    }

    void parse_product() {
        parse_signed();
        while (peek().kind == Tok::Star || peek().kind == Tok::Slash || peek().kind == Tok::Percent) {
            const Token op = take();
            parse_signed();
            const Op code = op.kind == Tok::Star ? Op::Multiply : (op.kind == Tok::Slash ? Op::Divide : Op::Modulo);
            emit_op(code, -1, op.pos);
        }
    }

    void parse_signed() {
        const Token& t = peek();
        if (t.kind == Tok::Minus || t.kind == Tok::Plus) {
            const Token sign_token = take();
            NestingGuard guard(*this, sign_token.pos);
            parse_signed();
            if (sign_token.kind == Tok::Minus) emit_op(Op::Negate, 0, sign_token.pos);
            return;
        }
        parse_power();
    }

    void parse_power() {
        parse_primary();
        if (peek().kind == Tok::Caret) {
            const Token op = take();
            NestingGuard guard(*this, op.pos);
            parse_signed();
            emit_op(Op::Power, -1, op.pos);
        }
    }

    void parse_primary() {
        const Token t = peek();
        switch (t.kind) {
        case Tok::Number: {
            take();
            Instruction ins;
            ins.op = Op::PushConstant;
            ins.constant = t.number;
            emit(ins, +1, t.pos);
            return;
        }
        case Tok::Name:
            take();
            if (peek().kind == Tok::LParen) {
                parse_call(t);
            } else {
                parse_name(t);
            }
            return;
        case Tok::LParen: {
            take();
            NestingGuard guard(*this, t.pos);
            parse_sum();
            expect_close(t.pos);
            return;
        }
        case Tok::End: throw SyntaxError{t.pos, "the formula ends too early: expected a number, x, a function or '('"};
        default: throw SyntaxError{t.pos, "expected a value before " + describe(t)};
        }
    }

    void parse_name(const Token& t) {
        const std::string_view name = text_of(t);
        if (name == "x") {
            emit_op(Op::PushX, +1, t.pos);
            return;
        }
        if (const auto value = find_constant(name)) {
            Instruction ins;
            ins.op = Op::PushConstant;
            ins.constant = *value;
            emit(ins, +1, t.pos);
            return;
        }
        if (find_builtin(name) != nullptr)
            throw SyntaxError{t.pos + t.len, "'" + std::string(name) + "' is a function: write " + std::string(name) + "(...)"};
        throw SyntaxError{t.pos, "unknown name '" + std::string(name) + "' (the variable is x; constants are pi and e)"};
    }

    void parse_call(const Token& name_token) {
        const std::string_view name = text_of(name_token);
        const Builtin* fn = find_builtin(name);
        const Token open = take();  // '('
        if (fn == nullptr) {
            if (name == "x" || find_constant(name)) reject_after_value(open);
            throw SyntaxError{name_token.pos, "unknown function '" + std::string(name) + "'"};
        }
        NestingGuard guard(*this, open.pos);
        const std::string expects = "'" + std::string(name) + "' expects " + std::to_string(fn->arity) +
                                    (fn->arity == 1 ? " argument" : " arguments");
        if (peek().kind == Tok::RParen) throw SyntaxError{peek().pos, expects};

        int count = 0;
        for (;;) {
            parse_sum();
            ++count;
            if (peek().kind != Tok::Comma) break;
            take();
        }
        expect_close(open.pos);
        if (count != fn->arity) throw SyntaxError{name_token.pos, expects + ", got " + std::to_string(count)};

        Instruction ins;
        ins.fn1 = fn->fn1;
        ins.fn2 = fn->fn2;
        ins.fn3 = fn->fn3;
        ins.op = fn->arity == 1 ? Op::Call1 : (fn->arity == 2 ? Op::Call2 : Op::Call3);
        emit(ins, 1 - fn->arity, name_token.pos);
    }

    std::string_view text_;
    std::vector<Token> tokens_;
    std::size_t next_ = 0;
    std::vector<Instruction> code_;
    std::size_t depth_ = 0;
    int nesting_ = 0;
};

// ---------------------------------------------------------------------------
// Public interface
// ---------------------------------------------------------------------------

double Expression::operator()(double x) const {
    std::array<double, kStackCapacity> stack{};
    std::size_t top = 0;  // number of values on the stack
    for (const Instruction& ins : code_) {
        switch (ins.op) {
        case Op::PushConstant: stack[top++] = ins.constant; break;
        case Op::PushX: stack[top++] = x; break;
        case Op::Negate: stack[top - 1] = -stack[top - 1]; break;
        case Op::Add: --top; stack[top - 1] += stack[top]; break;
        case Op::Subtract: --top; stack[top - 1] -= stack[top]; break;
        case Op::Multiply: --top; stack[top - 1] *= stack[top]; break;
        case Op::Divide: --top; stack[top - 1] /= stack[top]; break;
        case Op::Modulo: --top; stack[top - 1] = floored_mod(stack[top - 1], stack[top]); break;
        case Op::Power: --top; stack[top - 1] = std::pow(stack[top - 1], stack[top]); break;
        case Op::Call1: stack[top - 1] = ins.fn1(stack[top - 1]); break;
        case Op::Call2: --top; stack[top - 1] = ins.fn2(stack[top - 1], stack[top]); break;
        case Op::Call3: top -= 2; stack[top - 1] = ins.fn3(stack[top - 1], stack[top], stack[top + 1]); break;
        }
    }
    return stack[0];
}

std::optional<Expression> compile(std::string_view formula, ParseError* error) {
    try {
        return Compiler(formula).run();
    } catch (const SyntaxError& e) {
        if (error != nullptr) {
            error->position = e.position;
            error->message = e.message;
        }
        return std::nullopt;
    }
}

const std::vector<BuiltinInfo>& builtin_functions() {
    static const std::vector<BuiltinInfo> list = [] {
        std::vector<BuiltinInfo> out;
        for (const Builtin& b : builtins()) out.push_back({b.name, b.arity, b.description});
        return out;
    }();
    return list;
}

}  // namespace equaplot
