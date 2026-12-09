// Equa Plot: formula language, compiler and evaluator.
// SPDX-License-Identifier: MIT
//
// Pipeline: tokenizer -> recursive-descent parser (builds a syntax tree) ->
// simplifier (constant folding, a few identities) -> code generator (register
// bytecode) -> evaluator (one loop over the instructions).
//
// Grammar, lowest precedence first. Binary operators are left associative
// except '^' (right associative, so 2^3^2 = 2^(3^2) = 512) and the assignment
// and conditional operators. A leading minus binds more loosely than '^', so
// -x^2 = -(x^2) as in ordinary mathematical notation, while 2^-x is accepted
// and means 2^(-x).
//
//     program    := { ";" } [ statement { ";"+ statement } { ";" } ]
//     statement  := "var" name [ ":=" assign ] | assign
//     assign     := name (":=" | "+=" | "-=" | "*=" | "/=" | "%=") assign | ternary
//     ternary    := or [ "?" assign ":" assign ]
//     or         := and { ("or" | "|" | "||" | "xor" | "xnor" | "nor") and }
//     and        := not { ("and" | "&" | "&&" | "nand") not }
//     not        := ("not" | "!") not | comparison
//     comparison := sum [ ("<" | "<=" | ">" | ">=" | "==" | "=" | "!=" | "<>") sum ]
//     sum        := product { ("+" | "-") product }
//     product    := signed   { ("*" | "/" | "%") signed }
//     signed     := ("+" | "-") signed | power
//     power      := primary  [ ("^" | "**") signed ]
//     primary    := number | x | constant | variable | name "(" assign { "," assign } ")"
//                 | "(" assign ")" | "{" program "}" | conditional | loop | switch
//     conditional:= "if" "(" assign "," assign [ "," assign ] ")"
//                 | "if" "(" assign ")" branch [ ";" ] [ "else" branch ]
//     loop       := "while" "(" assign ")" branch
//                 | "for" "(" [ statement ] ";" [ assign ] ";" [ assign ] ")" branch
//     switch     := "switch" "{" { "case" assign ":" branch [ ";" ] } [ "default" ":" branch [ ";" ] ] "}"
//     branch     := "{" program "}" | assign
#include "expression.hpp"
#include "number.hpp"

#include <algorithm>
#include <array>
#include <charconv>
#include <cmath>
#include <cstring>
#include <limits>
#include <map>
#include <sstream>
#include <utility>

namespace equaplot {
namespace {

constexpr double kNaN = std::numeric_limits<double>::quiet_NaN();

// ---------------------------------------------------------------------------
// Scalar semantics shared by the simplifier and the evaluator
// ---------------------------------------------------------------------------

// A condition is true when it is neither 0 nor NaN, so that a domain error
// never counts as "true".
inline bool truth(double v) { return v != 0.0 && v == v; }
inline double flag(bool b) { return b ? 1.0 : 0.0; }

// Floored modulo: the result has the sign of the divisor, so mod(x, 1) is a
// sawtooth on the whole real line (C's fmod would mirror it for negative x).
inline double floored_mod(double a, double b) { return a - b * std::floor(a / b); }

// The median of three numbers. For lo <= hi, median(lo, v, hi) clamps v to
// [lo, hi] whichever of the two usual argument orders is used: clamp(lo, v, hi)
// or clamp(v, lo, hi) as in C++. NaN anywhere gives NaN, so a domain error
// inside a clamp is not hidden.
double median3(double a, double b, double c) {
    if (std::isnan(a) || std::isnan(b) || std::isnan(c)) return kNaN;
    return std::max(std::min(a, b), std::min(std::max(a, b), c));
}

// The opposite of clamp: values outside (lo, hi) are kept, values strictly
// inside it are moved to the nearer end.
double iclamp(double lo, double v, double hi) {
    if (std::isnan(lo) || std::isnan(v) || std::isnan(hi)) return kNaN;
    if (v <= lo || v >= hi) return v;
    return (v - lo) < (hi - v) ? lo : hi;
}

double inrange(double lo, double v, double hi) {
    const double a = std::min(lo, hi), b = std::max(lo, hi);
    return flag(v >= a && v <= b);
}

// a^b. Squares and cubes are multiplied out, which is exact for squares and
// as accurate as std::pow for cubes; the simplifier rewrites x^2 and x^3 the
// same way, so simplified and plain programs agree bit for bit.
inline double power(double a, double b) {
    if (b == 2.0) return a * a;
    if (b == 3.0) return a * a * a;
    return std::pow(a, b);
}

double sign(double v) { return v > 0.0 ? 1.0 : (v < 0.0 ? -1.0 : v); }
double frac(double v) { return v - std::trunc(v); }
double sinc(double v) { return v == 0.0 ? 1.0 : std::sin(v) / v; }
double ncdf(double v) { return 0.5 * std::erfc(-v * 0.70710678118654752440); }
constexpr double kPi = 3.14159265358979323846;
constexpr double kE = 2.71828182845904523536;

// n-th root of v; negative v is allowed when n is an odd integer.
double nth_root(double v, double n) {
    if (v < 0.0 && n == std::floor(n) && std::fmod(n, 2.0) != 0.0) return -std::pow(-v, 1.0 / n);
    return std::pow(v, 1.0 / n);
}

double round_digits(double v, double digits) {
    if (!(std::fabs(digits) <= 15.0)) return kNaN;
    const double scale = std::pow(10.0, std::trunc(digits));
    return std::round(v * scale) / scale;
}

double nearly_equal(double a, double b) {
    const double scale = std::max({1.0, std::fabs(a), std::fabs(b)});
    return flag(std::fabs(a - b) <= 1e-9 * scale);
}

// Functions that take any number of arguments, at least one.
enum VarKind : std::uint8_t { kSum, kAvg, kMin, kMax, kMul, kMand, kMor, kMedian, kSumSq };
constexpr std::size_t kMaxVarargs = 32;

double eval_vararg(int kind, const double* v, std::size_t n) {
    switch (kind) {
    case kSum: {
        double s = 0.0;
        for (std::size_t i = 0; i < n; ++i) s += v[i];
        return s;
    }
    case kAvg: {
        double s = 0.0;
        for (std::size_t i = 0; i < n; ++i) s += v[i];
        return s / static_cast<double>(n);
    }
    case kSumSq: {
        double s = 0.0;
        for (std::size_t i = 0; i < n; ++i) s += v[i] * v[i];
        return s;
    }
    case kMul: {
        double p = 1.0;
        for (std::size_t i = 0; i < n; ++i) p *= v[i];
        return p;
    }
    case kMin:
    case kMax: {
        // NaN propagates, unlike std::fmin and std::fmax.
        double m = v[0];
        for (std::size_t i = 0; i < n; ++i) {
            if (std::isnan(v[i])) return kNaN;
            m = kind == kMin ? std::min(m, v[i]) : std::max(m, v[i]);
        }
        return m;
    }
    case kMand:
        for (std::size_t i = 0; i < n; ++i)
            if (!truth(v[i])) return 0.0;
        return 1.0;
    case kMor:
        for (std::size_t i = 0; i < n; ++i)
            if (truth(v[i])) return 1.0;
        return 0.0;
    case kMedian: {
        std::array<double, kMaxVarargs> sorted{};
        for (std::size_t i = 0; i < n; ++i) {
            if (std::isnan(v[i])) return kNaN;
            sorted[i] = v[i];
        }
        std::sort(sorted.begin(), sorted.begin() + static_cast<std::ptrdiff_t>(n));
        return n % 2 == 1 ? sorted[n / 2] : 0.5 * (sorted[n / 2 - 1] + sorted[n / 2]);
    }
    default: return kNaN;
    }
}

// ---------------------------------------------------------------------------
// Built-in functions and constants
// ---------------------------------------------------------------------------

using F1 = double (*)(double);
using F2 = double (*)(double, double);
using F3 = double (*)(double, double, double);

struct Builtin {
    std::string_view name;
    int arity;  // 1, 2, 3, or -1 for the variadic functions
    F1 f1;
    F2 f2;
    F3 f3;
    int vararg;
    std::string_view description;
};

Builtin one(std::string_view name, F1 f, std::string_view what) { return {name, 1, f, nullptr, nullptr, 0, what}; }
Builtin two(std::string_view name, F2 f, std::string_view what) { return {name, 2, nullptr, f, nullptr, 0, what}; }
Builtin three(std::string_view name, F3 f, std::string_view what) { return {name, 3, nullptr, nullptr, f, 0, what}; }
Builtin many(std::string_view name, int kind, std::string_view what) { return {name, -1, nullptr, nullptr, nullptr, kind, what}; }

const std::vector<Builtin>& builtins() {
    // Captureless lambdas pick the double overload of each <cmath> function.
    static const std::vector<Builtin> table = {
        one("sin", [](double v) { return std::sin(v); }, "sine (radians)"),
        one("cos", [](double v) { return std::cos(v); }, "cosine"),
        one("tan", [](double v) { return std::tan(v); }, "tangent"),
        one("cot", [](double v) { return 1.0 / std::tan(v); }, "cotangent"),
        one("sec", [](double v) { return 1.0 / std::cos(v); }, "secant"),
        one("csc", [](double v) { return 1.0 / std::sin(v); }, "cosecant"),
        one("sinc", sinc, "sin(v)/v, equal to 1 at 0"),
        one("asin", [](double v) { return std::asin(v); }, "inverse sine"),
        one("acos", [](double v) { return std::acos(v); }, "inverse cosine"),
        one("atan", [](double v) { return std::atan(v); }, "inverse tangent"),
        one("sinh", [](double v) { return std::sinh(v); }, "hyperbolic sine"),
        one("cosh", [](double v) { return std::cosh(v); }, "hyperbolic cosine"),
        one("tanh", [](double v) { return std::tanh(v); }, "hyperbolic tangent"),
        one("asinh", [](double v) { return std::asinh(v); }, "inverse hyperbolic sine"),
        one("acosh", [](double v) { return std::acosh(v); }, "inverse hyperbolic cosine"),
        one("atanh", [](double v) { return std::atanh(v); }, "inverse hyperbolic tangent"),
        one("deg2rad", [](double v) { return v * (kPi / 180.0); }, "degrees to radians"),
        one("rad2deg", [](double v) { return v * (180.0 / kPi); }, "radians to degrees"),
        one("deg2grad", [](double v) { return v * (10.0 / 9.0); }, "degrees to gradians"),
        one("grad2deg", [](double v) { return v * 0.9; }, "gradians to degrees"),
        one("exp", [](double v) { return std::exp(v); }, "e to the power v"),
        one("expm1", [](double v) { return std::expm1(v); }, "exp(v) - 1, accurate for small v"),
        one("log", [](double v) { return std::log(v); }, "natural logarithm"),
        one("ln", [](double v) { return std::log(v); }, "natural logarithm"),
        one("log10", [](double v) { return std::log10(v); }, "base-10 logarithm"),
        one("log2", [](double v) { return std::log2(v); }, "base-2 logarithm"),
        one("log1p", [](double v) { return std::log1p(v); }, "log(1 + v), accurate for small v"),
        one("sqrt", [](double v) { return std::sqrt(v); }, "square root"),
        one("cbrt", [](double v) { return std::cbrt(v); }, "cube root (also of negatives)"),
        one("abs", [](double v) { return std::fabs(v); }, "absolute value"),
        one("sign", sign, "-1, 0 or 1"),
        one("sgn", sign, "same as sign"),
        one("floor", [](double v) { return std::floor(v); }, "round down"),
        one("ceil", [](double v) { return std::ceil(v); }, "round up"),
        one("round", [](double v) { return std::round(v); }, "round to nearest, halves away from 0"),
        one("trunc", [](double v) { return std::trunc(v); }, "round toward 0"),
        one("frac", frac, "fractional part, v - trunc(v)"),
        one("erf", [](double v) { return std::erf(v); }, "error function"),
        one("erfc", [](double v) { return std::erfc(v); }, "complementary error function"),
        one("ncdf", ncdf, "standard normal distribution function"),
        one("gamma", [](double v) { return std::tgamma(v); }, "gamma function, gamma(n+1) = n!"),
        one("lgamma", [](double v) { return std::lgamma(v); }, "natural logarithm of |gamma(v)|"),
        two("atan2", [](double y, double x) { return std::atan2(y, x); }, "angle of the point (x, y): atan2(y, x)"),
        two("pow", [](double a, double b) { return std::pow(a, b); }, "a to the power b, same as a^b"),
        two("mod", floored_mod, "a - b*floor(a/b), same as a % b"),
        two("hypot", [](double a, double b) { return std::hypot(a, b); }, "sqrt(a^2 + b^2)"),
        two("logn", [](double v, double b) { return std::log(v) / std::log(b); }, "logarithm of v to base b"),
        two("root", nth_root, "root(v, n): n-th root; odd n also works for negative v"),
        two("nroot", nth_root, "same as root"),
        two("roundn", round_digits, "roundn(v, n): round to n decimal places"),
        two("equal", nearly_equal, "1 if a and b agree to 9 digits, else 0"),
        two("not_equal", [](double a, double b) { return 1.0 - nearly_equal(a, b); }, "1 if a and b differ, else 0"),
        three("clamp", median3, "clamp(lo, v, hi): v limited to [lo, hi]"),
        three("iclamp", iclamp, "iclamp(lo, v, hi): v moved out of (lo, hi) to the nearer end"),
        three("inrange", inrange, "inrange(lo, v, hi): 1 if lo <= v <= hi, else 0"),
        many("sum", kSum, "sum of one or more values"),
        many("avg", kAvg, "average of one or more values"),
        many("min", kMin, "smallest of one or more values"),
        many("max", kMax, "largest of one or more values"),
        many("mul", kMul, "product of one or more values"),
        many("prod", kMul, "same as mul"),
        many("sumsq", kSumSq, "sum of squares"),
        many("median", kMedian, "median of one or more values"),
        many("mand", kMand, "1 if all values are true (non-zero), else 0"),
        many("mor", kMor, "1 if any value is true (non-zero), else 0"),
    };
    return table;
}

const Builtin* find_builtin(std::string_view name) {
    for (const Builtin& b : builtins())
        if (b.name == name) return &b;
    return nullptr;
}

struct NamedConstant {
    std::string_view name;
    double value;
};

constexpr std::array<NamedConstant, 6> kConstants = {{
    {"pi", kPi},
    {"e", kE},
    {"inf", std::numeric_limits<double>::infinity()},
    {"nan", kNaN},
    {"true", 1.0},
    {"false", 0.0},
}};

std::optional<double> find_constant(std::string_view name) {
    for (const NamedConstant& c : kConstants)
        if (c.name == name) return c.value;
    return std::nullopt;
}

constexpr std::array<std::string_view, 15> kKeywords = {
    "and", "or", "xor", "xnor", "nand", "nor", "not", "var", "if", "else", "while", "for", "switch", "case", "default"};

bool is_keyword(std::string_view name) { return std::find(kKeywords.begin(), kKeywords.end(), name) != kKeywords.end(); }

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

enum class Tok {
    Number, Name,
    Plus, Minus, Star, Slash, Percent, Caret,
    LParen, RParen, LBrace, RBrace, Comma, Semicolon, Question, Colon,
    Lt, Le, Gt, Ge, Eq, Ne,
    Amp, Pipe, Bang,
    Assign, AddAssign, SubAssign, MulAssign, DivAssign, ModAssign,
    End,
};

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

// ---------------------------------------------------------------------------
// Syntax tree
// ---------------------------------------------------------------------------

enum class K { Num, X, Var, Unary, Binary, Compare, And, Or, Call, Vararg, If, Assign, Block, While, For };
enum class UnOp { Neg, Not, Truth, Square, Cube };
enum class BinOp { Add, Sub, Mul, Div, Mod, Pow, Xor, Xnor };
enum class CmpOp { Lt, Le, Gt, Ge, Eq, Ne };

struct Node {
    K kind = K::Num;
    int op = 0;          // UnOp, BinOp or CmpOp
    double value = 0.0;  // Num
    int slot = 0;        // Var, Assign: index of the user variable
    bool compound = false;  // Assign: "slot op= value" rather than "slot := value"
    std::size_t pos = 0; // where the node starts in the text, for error messages
    int a = -1, b = -1, c = -1, d = -1;  // children, meaning depends on kind (see the parser)
    std::vector<int> list;               // call arguments, block statements
    const Builtin* fn = nullptr;
    bool effects = false;  // contains an assignment
};

constexpr std::size_t kMaxNodes = 20000;
constexpr int kMaxVariables = 32;

struct Tree {
    std::vector<Node> nodes;
    int root = -1;
    int variable_count = 0;

    int add(Node n) {
        if (nodes.size() >= kMaxNodes) throw SyntaxError{n.pos, "the formula is too complex"};
        bool effects = n.kind == K::Assign;
        for (int child : {n.a, n.b, n.c, n.d})
            if (child >= 0 && nodes[static_cast<std::size_t>(child)].effects) effects = true;
        for (int child : n.list)
            if (nodes[static_cast<std::size_t>(child)].effects) effects = true;
        n.effects = effects;
        nodes.push_back(std::move(n));
        return static_cast<int>(nodes.size()) - 1;
    }
    Node& at(int i) { return nodes[static_cast<std::size_t>(i)]; }
    const Node& at(int i) const { return nodes[static_cast<std::size_t>(i)]; }
};

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

class Parser {
public:
    Parser(std::string_view text, const std::vector<Parameter>& params) : text_(text), params_(params) {}

    Tree run() {
        if (text_.size() > kMaxFormulaLength)
            throw SyntaxError{kMaxFormulaLength, "the formula is too long (the limit is " +
                                                     std::to_string(kMaxFormulaLength) + " characters)"};
        tokenize();
        if (peek().kind == Tok::End) throw SyntaxError{0, "the formula is empty"};
        tree_.root = parse_program(Tok::End);
        if (peek().kind != Tok::End) reject_after_value(peek());
        if (tree_.at(tree_.root).list.empty()) throw SyntaxError{0, "the formula is empty"};
        tree_.variable_count = max_slots_;
        return std::move(tree_);
    }

private:
    static constexpr int kMaxNesting = 256;

    // Counts recursion through parentheses, signs, branches and powers so that
    // hostile input like 10'000 opening parentheses is an error, not a stack
    // overflow.
    class NestingGuard {
    public:
        NestingGuard(Parser& p, std::size_t pos) : p_(p) {
            if (++p_.nesting_ > kMaxNesting) throw SyntaxError{pos, "the formula is nested too deeply"};
        }
        ~NestingGuard() { --p_.nesting_; }
        NestingGuard(const NestingGuard&) = delete;
        NestingGuard& operator=(const NestingGuard&) = delete;

    private:
        Parser& p_;
    };

    struct Variable {
        std::string name;
        int slot;
    };

    // --- tokenizer ---------------------------------------------------------

    void tokenize() {
        std::size_t i = 0;
        const std::size_t n = text_.size();
        auto next_is = [&](char c) { return i + 1 < n && text_[i + 1] == c; };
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
            case '+': kind = next_is('=') ? Tok::AddAssign : Tok::Plus; len = next_is('=') ? 2 : 1; break;
            case '-': kind = next_is('=') ? Tok::SubAssign : Tok::Minus; len = next_is('=') ? 2 : 1; break;
            case '*':
                if (next_is('*')) {
                    kind = Tok::Caret;
                    len = 2;
                } else if (next_is('=')) {
                    kind = Tok::MulAssign;
                    len = 2;
                } else {
                    kind = Tok::Star;
                }
                break;
            case '/': kind = next_is('=') ? Tok::DivAssign : Tok::Slash; len = next_is('=') ? 2 : 1; break;
            case '%': kind = next_is('=') ? Tok::ModAssign : Tok::Percent; len = next_is('=') ? 2 : 1; break;
            case '^': kind = Tok::Caret; break;
            case '(': kind = Tok::LParen; break;
            case ')': kind = Tok::RParen; break;
            case '{': kind = Tok::LBrace; break;
            case '}': kind = Tok::RBrace; break;
            case ',': kind = Tok::Comma; break;
            case ';': kind = Tok::Semicolon; break;
            case '?': kind = Tok::Question; break;
            case ':': kind = next_is('=') ? Tok::Assign : Tok::Colon; len = next_is('=') ? 2 : 1; break;
            case '<':
                if (next_is('=')) {
                    kind = Tok::Le;
                    len = 2;
                } else if (next_is('>')) {
                    kind = Tok::Ne;
                    len = 2;
                } else {
                    kind = Tok::Lt;
                }
                break;
            case '>': kind = next_is('=') ? Tok::Ge : Tok::Gt; len = next_is('=') ? 2 : 1; break;
            case '=': kind = Tok::Eq; len = next_is('=') ? 2 : 1; break;
            case '!': kind = next_is('=') ? Tok::Ne : Tok::Bang; len = next_is('=') ? 2 : 1; break;
            case '&': kind = Tok::Amp; len = next_is('&') ? 2 : 1; break;
            case '|': kind = Tok::Pipe; len = next_is('|') ? 2 : 1; break;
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
        const auto [end, ec] = parse_double(first, last, value);
        if (ec == std::errc::result_out_of_range) throw SyntaxError{start, "number is too large"};
        if (ec != std::errc() || end != last) throw SyntaxError{start, "malformed number"};
        tokens_.push_back({Tok::Number, start, j - start, value});
        return j;
    }

    // --- token helpers -------------------------------------------------------

    const Token& peek(std::size_t ahead = 0) const { return tokens_[std::min(next_ + ahead, tokens_.size() - 1)]; }
    const Token& take() { return tokens_[next_++]; }
    std::string_view text_of(const Token& t) const { return text_.substr(t.pos, t.len); }
    bool at_name(std::string_view word, std::size_t ahead = 0) const {
        const Token& t = peek(ahead);
        return t.kind == Tok::Name && text_of(t) == word;
    }

    std::string describe(const Token& t) const {
        if (t.kind == Tok::End) return "the end of the formula";
        return "'" + std::string(text_of(t)) + "'";
    }

    // Called when a complete value has been parsed and the next token can not
    // continue it. Explains the most likely mistake.
    [[noreturn]] void reject_after_value(const Token& t) const {
        switch (t.kind) {
        case Tok::Number:
        case Tok::Name:
        case Tok::LParen:
            throw SyntaxError{t.pos, "missing operator before " + describe(t) +
                                         " (write products with '*', e.g. 2*x; separate statements with ';')"};
        case Tok::RParen: throw SyntaxError{t.pos, "unmatched ')'"};
        case Tok::RBrace: throw SyntaxError{t.pos, "unmatched '}'"};
        case Tok::Comma: throw SyntaxError{t.pos, "',' is only allowed between the arguments of a function"};
        case Tok::Colon: throw SyntaxError{t.pos, "':' is only allowed after '?' or 'case'"};
        default: throw SyntaxError{t.pos, "unexpected " + describe(t)};
        }
    }

    // Requires a token of the given kind. `what` names it for the message.
    void expect(Tok kind, const char* what) {
        const Token& t = peek();
        if (t.kind == kind) {
            take();
            return;
        }
        if (t.kind == Tok::End) throw SyntaxError{t.pos, std::string("the formula ends too early: expected ") + what};
        throw SyntaxError{t.pos, std::string("expected ") + what + " before " + describe(t)};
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

    // --- tree helpers --------------------------------------------------------

    int make_num(double v, std::size_t pos) {
        Node n;
        n.kind = K::Num;
        n.value = v;
        n.pos = pos;
        return tree_.add(std::move(n));
    }

    int make(K kind, int op, std::size_t pos, int a = -1, int b = -1) {
        Node n;
        n.kind = kind;
        n.op = op;
        n.pos = pos;
        n.a = a;
        n.b = b;
        return tree_.add(std::move(n));
    }

    // --- scopes and names ----------------------------------------------------

    void push_scope() { scope_marks_.push_back({vars_.size(), next_slot_}); }
    void pop_scope() {
        vars_.resize(scope_marks_.back().first);
        next_slot_ = scope_marks_.back().second;
        scope_marks_.pop_back();
    }

    const Variable* find_variable(std::string_view name) const {
        for (auto it = vars_.rbegin(); it != vars_.rend(); ++it)
            if (it->name == name) return &*it;
        return nullptr;
    }

    const Parameter* find_parameter(std::string_view name) const {
        for (const Parameter& p : params_)
            if (p.name == name) return &p;
        return nullptr;
    }

    // Names a user may not define: x, constants, functions, keywords, parameters.
    void check_definable(const Token& t) const {
        const std::string_view name = text_of(t);
        if (name == "x") throw SyntaxError{t.pos, "'x' is the plotted variable and cannot be assigned; copy it with var t := x"};
        if (find_constant(name)) throw SyntaxError{t.pos, "'" + std::string(name) + "' is a constant and cannot be assigned"};
        if (is_keyword(name)) throw SyntaxError{t.pos, "'" + std::string(name) + "' is a keyword and cannot be used as a variable name"};
        if (find_builtin(name)) throw SyntaxError{t.pos, "'" + std::string(name) + "' is a function and cannot be used as a variable name"};
        if (find_parameter(name))
            throw SyntaxError{t.pos, "'" + std::string(name) + "' is a parameter; change its value with its slider instead"};
    }

    int declare(const Token& t) {
        const std::string_view name = text_of(t);
        check_definable(t);
        if (next_slot_ >= kMaxVariables) throw SyntaxError{t.pos, "too many variables (the limit is " + std::to_string(kMaxVariables) + ")"};
        const int slot = next_slot_++;
        max_slots_ = std::max(max_slots_, next_slot_);
        vars_.push_back({std::string(name), slot});
        return slot;
    }

    // --- statements ------------------------------------------------------------

    // Statements up to (not including) `closer`: End at top level, '}' in a block.
    // Returns a Block node; its value is the value of its last statement.
    int parse_program(Tok closer) {
        const std::size_t start = peek().pos;
        Node block;
        block.kind = K::Block;
        block.pos = start;
        for (;;) {
            while (peek().kind == Tok::Semicolon) take();
            if (peek().kind == closer || peek().kind == Tok::End || peek().kind == Tok::RBrace) break;
            block.list.push_back(parse_statement());
            if (peek().kind == Tok::Semicolon || peek().kind == closer || peek().kind == Tok::End) continue;
            // A block, a conditional or a loop ends itself and needs no ';'.
            const Tok before = tokens_[next_ - 1].kind;
            if (before == Tok::RBrace || before == Tok::Semicolon) continue;
            reject_after_value(peek());
        }
        return tree_.add(std::move(block));
    }

    int parse_statement() {
        if (at_name("var")) return parse_declaration();
        return parse_assign();
    }

    int parse_declaration() {
        const Token keyword = take();
        const Token& name = peek();
        if (name.kind != Tok::Name) throw SyntaxError{name.pos, "expected a variable name after 'var'"};
        const Token name_token = take();
        int value;
        if (peek().kind == Tok::Assign) {
            take();
            value = parse_assign();  // parsed before the name exists: var a := a + 1 uses an outer a
        } else {
            value = make_num(0.0, keyword.pos);
        }
        // Redeclaring in the same scope is an error; shadowing an outer scope is fine.
        const std::size_t scope_start = scope_marks_.empty() ? 0 : scope_marks_.back().first;
        for (std::size_t i = scope_start; i < vars_.size(); ++i)
            if (vars_[i].name == text_of(name_token))
                throw SyntaxError{name_token.pos, "'" + std::string(text_of(name_token)) + "' is already declared in this block"};
        const int slot = declare(name_token);
        Node n;
        n.kind = K::Assign;
        n.slot = slot;
        n.pos = keyword.pos;
        n.a = value;
        return tree_.add(std::move(n));
    }

    static bool is_assign_op(Tok k) {
        return k == Tok::Assign || k == Tok::AddAssign || k == Tok::SubAssign || k == Tok::MulAssign ||
               k == Tok::DivAssign || k == Tok::ModAssign;
    }

    int parse_assign() {
        const Token& first = peek();
        NestingGuard guard(*this, first.pos);
        if (first.kind == Tok::Name && is_assign_op(peek(1).kind)) {
            const Token name = take();
            const Token op = take();
            return finish_assignment(name, op);
        }
        const int lhs = parse_ternary();
        if (is_assign_op(peek().kind))
            throw SyntaxError{peek().pos, "the left side of '" + std::string(text_of(peek())) + "' must be a variable name"};
        return lhs;
    }

    int finish_assignment(const Token& name, const Token& op) {
        const std::string_view id = text_of(name);
        int slot;
        if (const Variable* v = find_variable(id)) {
            slot = v->slot;
        } else if (op.kind == Tok::Assign) {
            check_definable(name);
            // The first assignment declares the variable in the current block.
            const int value = parse_assign();
            slot = declare(name);
            Node n;
            n.kind = K::Assign;
            n.slot = slot;
            n.pos = name.pos;
            n.a = value;
            return tree_.add(std::move(n));
        } else {
            check_definable(name);
            throw SyntaxError{name.pos, "unknown variable '" + std::string(id) + "' (create it first with " + std::string(id) + " := value)"};
        }
        const int value = parse_assign();
        Node n;
        n.kind = K::Assign;
        n.slot = slot;
        n.pos = name.pos;
        n.a = value;
        n.compound = op.kind != Tok::Assign;
        switch (op.kind) {
        case Tok::AddAssign: n.op = static_cast<int>(BinOp::Add); break;
        case Tok::SubAssign: n.op = static_cast<int>(BinOp::Sub); break;
        case Tok::MulAssign: n.op = static_cast<int>(BinOp::Mul); break;
        case Tok::DivAssign: n.op = static_cast<int>(BinOp::Div); break;
        case Tok::ModAssign: n.op = static_cast<int>(BinOp::Mod); break;
        default: break;
        }
        return tree_.add(std::move(n));
    }

    int parse_ternary() {
        const int condition = parse_or();
        if (peek().kind != Tok::Question) return condition;
        const Token q = take();
        NestingGuard guard(*this, q.pos);
        const int then_value = parse_assign();
        expect(Tok::Colon, "':' to complete the '?'");
        const int else_value = parse_assign();
        Node n;
        n.kind = K::If;
        n.pos = q.pos;
        n.a = condition;
        n.b = then_value;
        n.c = else_value;
        return tree_.add(std::move(n));
    }

    int parse_or() {
        int lhs = parse_and();
        for (;;) {
            const Token& t = peek();
            int kind = -1;  // 0 or, 1 nor, 2 xor, 3 xnor
            if (t.kind == Tok::Pipe) {
                kind = 0;
            } else if (t.kind == Tok::Name) {
                const std::string_view w = text_of(t);
                if (w == "or") kind = 0;
                else if (w == "nor") kind = 1;
                else if (w == "xor") kind = 2;
                else if (w == "xnor") kind = 3;
            }
            if (kind < 0) return lhs;
            const Token op = take();
            const int rhs = parse_and();
            if (kind == 0) {
                lhs = make(K::Or, 0, op.pos, lhs, rhs);
            } else if (kind == 1) {
                lhs = make(K::Unary, static_cast<int>(UnOp::Not), op.pos, make(K::Or, 0, op.pos, lhs, rhs));
            } else {
                lhs = make(K::Binary, static_cast<int>(kind == 2 ? BinOp::Xor : BinOp::Xnor), op.pos, lhs, rhs);
            }
        }
    }

    int parse_and() {
        int lhs = parse_not();
        for (;;) {
            const Token& t = peek();
            int kind = -1;  // 0 and, 1 nand
            if (t.kind == Tok::Amp) {
                kind = 0;
            } else if (t.kind == Tok::Name) {
                const std::string_view w = text_of(t);
                if (w == "and") kind = 0;
                else if (w == "nand") kind = 1;
            }
            if (kind < 0) return lhs;
            const Token op = take();
            const int rhs = parse_not();
            lhs = make(K::And, 0, op.pos, lhs, rhs);
            if (kind == 1) lhs = make(K::Unary, static_cast<int>(UnOp::Not), op.pos, lhs);
        }
    }

    int parse_not() {
        const Token& t = peek();
        if (t.kind == Tok::Bang || (t.kind == Tok::Name && text_of(t) == "not")) {
            const Token op = take();
            NestingGuard guard(*this, op.pos);
            return make(K::Unary, static_cast<int>(UnOp::Not), op.pos, parse_not());
        }
        return parse_comparison();
    }

    static std::optional<CmpOp> comparison_of(Tok k) {
        switch (k) {
        case Tok::Lt: return CmpOp::Lt;
        case Tok::Le: return CmpOp::Le;
        case Tok::Gt: return CmpOp::Gt;
        case Tok::Ge: return CmpOp::Ge;
        case Tok::Eq: return CmpOp::Eq;
        case Tok::Ne: return CmpOp::Ne;
        default: return std::nullopt;
        }
    }

    int parse_comparison() {
        const int lhs = parse_sum();
        const auto op = comparison_of(peek().kind);
        if (!op) return lhs;
        const Token op_token = take();
        const int rhs = parse_sum();
        if (comparison_of(peek().kind))
            throw SyntaxError{peek().pos, "comparisons cannot be chained; write 'a < b and b < c'"};
        return make(K::Compare, static_cast<int>(*op), op_token.pos, lhs, rhs);
    }

    int parse_sum() {
        int lhs = parse_product();
        while (peek().kind == Tok::Plus || peek().kind == Tok::Minus) {
            const Token op = take();
            const int rhs = parse_product();
            lhs = make(K::Binary, static_cast<int>(op.kind == Tok::Plus ? BinOp::Add : BinOp::Sub), op.pos, lhs, rhs);
        }
        return lhs;
    }

    int parse_product() {
        int lhs = parse_signed();
        while (peek().kind == Tok::Star || peek().kind == Tok::Slash || peek().kind == Tok::Percent) {
            const Token op = take();
            const int rhs = parse_signed();
            const BinOp code = op.kind == Tok::Star ? BinOp::Mul : (op.kind == Tok::Slash ? BinOp::Div : BinOp::Mod);
            lhs = make(K::Binary, static_cast<int>(code), op.pos, lhs, rhs);
        }
        return lhs;
    }

    int parse_signed() {
        const Token& t = peek();
        if (t.kind == Tok::Minus || t.kind == Tok::Plus) {
            const Token sign_token = take();
            NestingGuard guard(*this, sign_token.pos);
            const int operand = parse_signed();
            if (sign_token.kind == Tok::Minus) return make(K::Unary, static_cast<int>(UnOp::Neg), sign_token.pos, operand);
            return operand;
        }
        return parse_power();
    }

    int parse_power() {
        const int base = parse_primary();
        if (peek().kind == Tok::Caret) {
            const Token op = take();
            NestingGuard guard(*this, op.pos);
            const int exponent = parse_signed();
            return make(K::Binary, static_cast<int>(BinOp::Pow), op.pos, base, exponent);
        }
        return base;
    }

    int parse_primary() {
        const Token t = peek();
        switch (t.kind) {
        case Tok::Number:
            take();
            return make_num(t.number, t.pos);
        case Tok::Name: return parse_name_or_keyword();
        case Tok::LParen: {
            take();
            NestingGuard guard(*this, t.pos);
            const int inner = parse_assign();
            expect_close(t.pos);
            return inner;
        }
        case Tok::LBrace: return parse_block();
        case Tok::End: throw SyntaxError{t.pos, "the formula ends too early: expected a number, x, a function or '('"};
        default: throw SyntaxError{t.pos, "expected a value before " + describe(t)};
        }
    }

    // "{" program "}" in its own scope.
    int parse_block() {
        const Token open = take();
        NestingGuard guard(*this, open.pos);
        push_scope();
        const int block = parse_program(Tok::RBrace);
        pop_scope();
        const Token& t = peek();
        if (t.kind == Tok::RBrace) {
            take();
        } else {
            throw SyntaxError{t.pos, "missing '}' to close the '{' at column " + column_of(open.pos)};
        }
        return block;
    }

    // The body of an if, else, while or for: a block or a single expression.
    int parse_branch() {
        if (peek().kind == Tok::LBrace) return parse_block();
        return parse_assign();
    }

    int parse_name_or_keyword() {
        const Token t = peek();
        const std::string_view name = text_of(t);
        if (name == "if") return parse_if();
        if (name == "while") return parse_while();
        if (name == "for") return parse_for();
        if (name == "switch") return parse_switch();
        if (name == "var") throw SyntaxError{t.pos, "'var' can only start a statement (write var a := 1; a + x)"};
        if (is_keyword(name)) throw SyntaxError{t.pos, "unexpected keyword '" + std::string(name) + "'"};
        take();
        if (peek().kind == Tok::LParen) return parse_call(t);
        return parse_name(t);
    }

    int parse_name(const Token& t) {
        const std::string_view name = text_of(t);
        if (name == "x") {
            Node n;
            n.kind = K::X;
            n.pos = t.pos;
            return tree_.add(std::move(n));
        }
        if (const Variable* v = find_variable(name)) {
            Node n;
            n.kind = K::Var;
            n.slot = v->slot;
            n.pos = t.pos;
            return tree_.add(std::move(n));
        }
        if (const Parameter* p = find_parameter(name)) return make_num(p->value, t.pos);
        if (const auto value = find_constant(name)) return make_num(*value, t.pos);
        if (find_builtin(name) != nullptr)
            throw SyntaxError{t.pos + t.len, "'" + std::string(name) + "' is a function: write " + std::string(name) + "(...)"};
        throw SyntaxError{t.pos, "unknown name '" + std::string(name) +
                                     "' (the variable is x; constants are pi and e; create your own with " +
                                     std::string(name) + " := value)"};
    }

    int parse_call(const Token& name_token) {
        const std::string_view name = text_of(name_token);
        const Builtin* fn = find_builtin(name);
        const Token open = take();  // '('
        if (fn == nullptr) {
            if (name == "x" || find_constant(name) || find_variable(name) || find_parameter(name)) reject_after_value(open);
            throw SyntaxError{name_token.pos, "unknown function '" + std::string(name) + "'"};
        }
        NestingGuard guard(*this, open.pos);
        const std::string expects =
            fn->arity < 0 ? "'" + std::string(name) + "' expects at least 1 argument"
                          : "'" + std::string(name) + "' expects " + std::to_string(fn->arity) +
                                (fn->arity == 1 ? " argument" : " arguments");
        if (peek().kind == Tok::RParen) throw SyntaxError{peek().pos, expects};

        Node call;
        call.kind = fn->arity < 0 ? K::Vararg : K::Call;
        call.fn = fn;
        call.pos = name_token.pos;
        for (;;) {
            call.list.push_back(parse_assign());
            if (peek().kind != Tok::Comma) break;
            take();
        }
        expect_close(open.pos);
        const int count = static_cast<int>(call.list.size());
        if (fn->arity >= 0 && count != fn->arity) throw SyntaxError{name_token.pos, expects + ", got " + std::to_string(count)};
        if (fn->arity < 0 && call.list.size() > kMaxVarargs)
            throw SyntaxError{name_token.pos, "'" + std::string(name) + "' accepts at most " + std::to_string(kMaxVarargs) + " arguments"};
        return tree_.add(std::move(call));
    }

    // if (c, a, b) / if (c, a)  and  if (c) branch [;] [else branch]
    int parse_if() {
        const Token keyword = take();
        if (peek().kind != Tok::LParen) throw SyntaxError{peek().pos, "expected '(' after 'if'"};
        const Token open = take();
        NestingGuard guard(*this, open.pos);
        const int condition = parse_assign();
        Node n;
        n.kind = K::If;
        n.pos = keyword.pos;
        n.a = condition;
        if (peek().kind == Tok::Comma) {
            take();
            n.b = parse_assign();
            if (peek().kind == Tok::Comma) {
                take();
                n.c = parse_assign();
            }
            expect_close(open.pos);
            return tree_.add(std::move(n));
        }
        expect_close(open.pos);
        n.b = parse_branch();
        // "if (c) a; else b;" -- the ';' before else belongs to the conditional.
        if (peek().kind == Tok::Semicolon && at_name("else", 1)) take();
        if (at_name("else")) {
            take();
            n.c = parse_branch();
        }
        return tree_.add(std::move(n));
    }

    int parse_while() {
        const Token keyword = take();
        if (peek().kind != Tok::LParen) throw SyntaxError{peek().pos, "expected '(' after 'while'"};
        const Token open = take();
        NestingGuard guard(*this, open.pos);
        Node n;
        n.kind = K::While;
        n.pos = keyword.pos;
        n.a = parse_assign();
        expect_close(open.pos);
        n.b = parse_branch();
        return tree_.add(std::move(n));
    }

    // for (init; condition; step) body. The variables of init live in the loop.
    int parse_for() {
        const Token keyword = take();
        if (peek().kind != Tok::LParen) throw SyntaxError{peek().pos, "expected '(' after 'for'"};
        const Token open = take();
        NestingGuard guard(*this, open.pos);
        push_scope();
        Node n;
        n.kind = K::For;
        n.pos = keyword.pos;
        if (peek().kind != Tok::Semicolon) n.a = parse_statement();
        expect(Tok::Semicolon, "';' after the initial statement of the loop");
        if (peek().kind != Tok::Semicolon && peek().kind != Tok::RParen) n.b = parse_assign();
        expect(Tok::Semicolon, "';' after the condition of the loop");
        if (peek().kind != Tok::RParen) n.c = parse_assign();
        expect_close(open.pos);
        n.d = parse_branch();
        pop_scope();
        return tree_.add(std::move(n));
    }

    // switch { case c1: v1; case c2: v2; default: v3; } becomes nested conditionals.
    int parse_switch() {
        const Token keyword = take();
        if (peek().kind != Tok::LBrace) throw SyntaxError{peek().pos, "expected '{' after 'switch'"};
        const Token open = take();
        NestingGuard guard(*this, open.pos);
        std::vector<std::pair<int, int>> cases;  // condition, value
        int fallback = -1;
        for (;;) {
            while (peek().kind == Tok::Semicolon) take();
            if (peek().kind == Tok::RBrace) {
                take();
                break;
            }
            if (at_name("case")) {
                take();
                const int condition = parse_assign();
                expect(Tok::Colon, "':' after the case condition");
                cases.emplace_back(condition, parse_branch());
            } else if (at_name("default")) {
                if (fallback >= 0) throw SyntaxError{peek().pos, "a switch has only one default"};
                take();
                expect(Tok::Colon, "':' after 'default'");
                fallback = parse_branch();
            } else if (peek().kind == Tok::End) {
                throw SyntaxError{peek().pos, "missing '}' to close the '{' at column " + column_of(open.pos)};
            } else {
                throw SyntaxError{peek().pos, "expected 'case' or 'default' before " + describe(peek())};
            }
        }
        if (cases.empty() && fallback < 0) throw SyntaxError{keyword.pos, "the switch has no cases"};
        int chain = fallback;
        for (auto it = cases.rbegin(); it != cases.rend(); ++it) {
            Node n;
            n.kind = K::If;
            n.pos = keyword.pos;
            n.a = it->first;
            n.b = it->second;
            n.c = chain;
            chain = tree_.add(std::move(n));
        }
        return chain;
    }

    std::string_view text_;
    const std::vector<Parameter>& params_;
    std::vector<Token> tokens_;
    std::size_t next_ = 0;
    Tree tree_;
    std::vector<Variable> vars_;
    std::vector<std::pair<std::size_t, int>> scope_marks_;  // (variable count, next slot) at scope entry
    int next_slot_ = 0;
    int max_slots_ = 0;
    int nesting_ = 0;
};

// ---------------------------------------------------------------------------
// Simplifier: constant folding and a few identities
// ---------------------------------------------------------------------------

double apply_binary(BinOp op, double a, double b) {
    switch (op) {
    case BinOp::Add: return a + b;
    case BinOp::Sub: return a - b;
    case BinOp::Mul: return a * b;
    case BinOp::Div: return a / b;
    case BinOp::Mod: return floored_mod(a, b);
    case BinOp::Pow: return power(a, b);
    case BinOp::Xor: return flag(truth(a) != truth(b));
    case BinOp::Xnor: return flag(truth(a) == truth(b));
    }
    return kNaN;
}

double apply_compare(CmpOp op, double a, double b) {
    switch (op) {
    case CmpOp::Lt: return flag(a < b);
    case CmpOp::Le: return flag(a <= b);
    case CmpOp::Gt: return flag(a > b);
    case CmpOp::Ge: return flag(a >= b);
    case CmpOp::Eq: return flag(a == b);
    case CmpOp::Ne: return flag(a != b);
    }
    return kNaN;
}

double apply_unary(UnOp op, double a) {
    switch (op) {
    case UnOp::Neg: return -a;
    case UnOp::Not: return flag(!truth(a));
    case UnOp::Truth: return flag(truth(a));
    case UnOp::Square: return a * a;
    case UnOp::Cube: return a * a * a;
    }
    return kNaN;
}

class Simplifier {
public:
    explicit Simplifier(Tree& tree) : tree_(tree) {}
    void run() { tree_.root = simplify(tree_.root); }

private:
    bool is_num(int i) const { return tree_.at(i).kind == K::Num; }
    double num(int i) const { return tree_.at(i).value; }

    // Turns node i into a constant.
    int fold(int i, double value) {
        Node& n = tree_.at(i);
        const std::size_t pos = n.pos;
        n = Node{};
        n.kind = K::Num;
        n.value = value;
        n.pos = pos;
        return i;
    }

    int new_node(K kind, int op, std::size_t pos, int a, int b = -1) {
        Node n;
        n.kind = kind;
        n.op = op;
        n.pos = pos;
        n.a = a;
        n.b = b;
        return tree_.add(std::move(n));
    }

    int simplify(int i) {
        switch (tree_.at(i).kind) {
        case K::Num:
        case K::X:
        case K::Var: return i;
        case K::Unary: return simplify_unary(i);
        case K::Binary: return simplify_binary(i);
        case K::Compare: {
            tree_.at(i).a = simplify(tree_.at(i).a);
            tree_.at(i).b = simplify(tree_.at(i).b);
            const Node& n = tree_.at(i);
            if (is_num(n.a) && is_num(n.b)) return fold(i, apply_compare(static_cast<CmpOp>(n.op), num(n.a), num(n.b)));
            return i;
        }
        case K::And:
        case K::Or: return simplify_logic(i);
        case K::Call:
        case K::Vararg: {
            bool all_constant = true;
            for (std::size_t k = 0; k < tree_.at(i).list.size(); ++k) {
                const int child = simplify(tree_.at(i).list[k]);
                tree_.at(i).list[k] = child;
                all_constant = all_constant && is_num(child);
            }
            if (!all_constant) return i;
            const Node& n = tree_.at(i);
            std::array<double, kMaxVarargs> v{};
            for (std::size_t k = 0; k < n.list.size(); ++k) v[k] = num(n.list[k]);
            double result = kNaN;
            if (n.kind == K::Vararg) result = eval_vararg(n.fn->vararg, v.data(), n.list.size());
            else if (n.fn->arity == 1) result = n.fn->f1(v[0]);
            else if (n.fn->arity == 2) result = n.fn->f2(v[0], v[1]);
            else result = n.fn->f3(v[0], v[1], v[2]);
            return fold(i, result);
        }
        case K::If: {
            tree_.at(i).a = simplify(tree_.at(i).a);
            const int condition = tree_.at(i).a;
            if (is_num(condition) && !tree_.at(condition).effects) {
                const int taken = truth(num(condition)) ? tree_.at(i).b : tree_.at(i).c;
                if (taken < 0) return fold(i, kNaN);
                return simplify(taken);
            }
            tree_.at(i).b = simplify(tree_.at(i).b);
            if (tree_.at(i).c >= 0) tree_.at(i).c = simplify(tree_.at(i).c);
            return i;
        }
        case K::Assign: tree_.at(i).a = simplify(tree_.at(i).a); return i;
        case K::Block: {
            for (std::size_t k = 0; k < tree_.at(i).list.size(); ++k) {
                const int child = simplify(tree_.at(i).list[k]);
                tree_.at(i).list[k] = child;
            }
            // A block of one statement is that statement.
            if (tree_.at(i).list.size() == 1) return tree_.at(i).list[0];
            return i;
        }
        case K::While:
        case K::For:
            for (int Node::*field : {&Node::a, &Node::b, &Node::c, &Node::d})
                if (tree_.at(i).*field >= 0) tree_.at(i).*field = simplify(tree_.at(i).*field);
            return i;
        }
        return i;
    }

    int simplify_unary(int i) {
        tree_.at(i).a = simplify(tree_.at(i).a);
        const Node& n = tree_.at(i);
        const auto op = static_cast<UnOp>(n.op);
        if (is_num(n.a)) return fold(i, apply_unary(op, num(n.a)));
        const Node& child = tree_.at(n.a);
        if (op == UnOp::Neg && child.kind == K::Unary && static_cast<UnOp>(child.op) == UnOp::Neg) return child.a;
        return i;
    }

    int simplify_binary(int i) {
        tree_.at(i).a = simplify(tree_.at(i).a);
        tree_.at(i).b = simplify(tree_.at(i).b);
        const Node& n = tree_.at(i);
        const auto op = static_cast<BinOp>(n.op);
        const int a = n.a, b = n.b;
        if (is_num(a) && is_num(b)) return fold(i, apply_binary(op, num(a), num(b)));
        const bool right_const = is_num(b);
        const bool left_const = is_num(a);
        switch (op) {
        case BinOp::Add:
            if (right_const && num(b) == 0.0) return a;
            if (left_const && num(a) == 0.0) return b;
            break;
        case BinOp::Sub:
            if (right_const && num(b) == 0.0) return a;
            break;
        case BinOp::Mul:
            if (right_const && num(b) == 1.0) return a;
            if (left_const && num(a) == 1.0) return b;
            break;
        case BinOp::Div:
            if (right_const && num(b) == 1.0) return a;
            break;
        case BinOp::Pow:
            if (right_const) {
                const double e = num(b);
                if (e == 1.0) return a;
                if (e == 0.0 && !tree_.at(a).effects) return fold(i, 1.0);
                if (e == 2.0) return new_node(K::Unary, static_cast<int>(UnOp::Square), n.pos, a);
                if (e == 3.0) return new_node(K::Unary, static_cast<int>(UnOp::Cube), n.pos, a);
            }
            break;
        default: break;
        }
        return i;
    }

    // a and b / a or b, with short-circuit semantics and a 0-or-1 result.
    int simplify_logic(int i) {
        tree_.at(i).a = simplify(tree_.at(i).a);
        const bool is_and = tree_.at(i).kind == K::And;
        const int left = tree_.at(i).a;
        if (is_num(left)) {
            const bool l = truth(num(left));
            if (is_and && !l) return fold(i, 0.0);
            if (!is_and && l) return fold(i, 1.0);
            const int right = simplify(tree_.at(i).b);
            if (is_num(right)) return fold(i, flag(truth(num(right))));
            return new_node(K::Unary, static_cast<int>(UnOp::Truth), tree_.at(i).pos, right);
        }
        tree_.at(i).b = simplify(tree_.at(i).b);
        return i;
    }

    Tree& tree_;
};

}  // namespace

// ---------------------------------------------------------------------------
// Code generator
// ---------------------------------------------------------------------------

class Builder {
public:
    using Op = Expression::Op;
    using Instruction = Expression::Instruction;
    using Reg = std::uint16_t;

    static Expression build(const Tree& tree, std::string_view source) {
        Expression result;
        result.source_ = std::string(source);
        Builder(tree, result).run();
        return result;
    }

private:
    Builder(const Tree& tree, Expression& out) : tree_(tree), out_(out) {}

    void run() {
        const Reg result = gen(tree_.root, kNone);
        Instruction ret;
        ret.op = Op::Ret;
        ret.a = result;
        append(ret);
        finish();
    }

    // Register tags. They are renumbered into a dense frame by finish().
    static constexpr Reg kNone = 0xFFFF;
    static constexpr Reg kX = 0x0FFF;
    static constexpr Reg kTempBase = 0x400;
    static constexpr Reg kConstBase = 0x800;
    static constexpr int kMaxTemps = 192;
    static constexpr std::size_t kMaxConstants = 256;
    static constexpr std::size_t kNoInstruction = static_cast<std::size_t>(-1);

    static bool is_temp(Reg r) { return r >= kTempBase && r < kConstBase; }
    static bool is_var(Reg r) { return r < kTempBase; }
    static Reg var_reg(int slot) { return static_cast<Reg>(slot); }

    [[noreturn]] static void too_complex(std::size_t pos) { throw SyntaxError{pos, "the formula is too complex to evaluate"}; }

    Reg alloc_temp(std::size_t pos) {
        if (temps_in_use_ >= kMaxTemps) too_complex(pos);
        const Reg r = static_cast<Reg>(kTempBase + temps_in_use_);
        ++temps_in_use_;
        max_temps_ = std::max(max_temps_, temps_in_use_);
        return r;
    }

    Reg constant(double value, std::size_t pos) {
        std::uint64_t bits = 0;
        std::memcpy(&bits, &value, sizeof bits);
        const auto it = constant_index_.find(bits);
        if (it != constant_index_.end()) return it->second;
        if (out_.constants_.size() >= kMaxConstants) too_complex(pos);
        const Reg r = static_cast<Reg>(kConstBase + out_.constants_.size());
        out_.constants_.push_back(value);
        constant_index_.emplace(bits, r);
        return r;
    }

    std::size_t append(Instruction ins) {
        out_.code_.push_back(ins);
        return out_.code_.size() - 1;
    }

    // Emits an instruction whose result lands in a single register that may
    // be redirected later (see assign).
    std::size_t emit_value(Op op, Reg d, Reg a = kNone, Reg b = kNone, Reg c = kNone) {
        Instruction ins;
        ins.op = op;
        ins.d = d;
        ins.a = a;
        ins.b = b;
        ins.c = c;
        last_value_ = append(ins);
        return last_value_;
    }

    // A jump target is about to be defined here: the instruction before it is
    // no longer the only one that produces the value in its register.
    std::size_t label() {
        last_value_ = kNoInstruction;
        return out_.code_.size();
    }

    std::size_t emit_jump(Op op, Reg condition = kNone) {
        Instruction ins;
        ins.op = op;
        ins.a = condition;
        last_value_ = kNoInstruction;
        return append(ins);
    }

    void patch(std::size_t jump, std::size_t target) { out_.code_[jump].u.jump = static_cast<std::uint32_t>(target); }

    // Makes sure the value of an operand register is still intact when later
    // operands assign to variables: copies a variable into a temporary.
    Reg protect(Reg r, bool later_effects, std::size_t pos) {
        if (!later_effects || !is_var(r)) return r;
        const Reg t = alloc_temp(pos);
        emit_value(Op::Move, t, r);
        return t;
    }

    Reg place(Reg r, Reg dst) {
        if (dst == kNone || dst == r) return r;
        emit_value(Op::Move, dst, r);
        return dst;
    }

    Reg result_reg(Reg dst, std::size_t pos) { return dst != kNone ? dst : alloc_temp(pos); }

    static Op binary_op(BinOp op) {
        switch (op) {
        case BinOp::Add: return Op::Add;
        case BinOp::Sub: return Op::Sub;
        case BinOp::Mul: return Op::Mul;
        case BinOp::Div: return Op::Div;
        case BinOp::Mod: return Op::Mod;
        case BinOp::Pow: return Op::Pow;
        case BinOp::Xor: return Op::Xor;
        case BinOp::Xnor: return Op::Xnor;
        }
        return Op::Add;
    }

    static Op compare_op(CmpOp op) {
        switch (op) {
        case CmpOp::Lt: return Op::Lt;
        case CmpOp::Le: return Op::Le;
        case CmpOp::Gt: return Op::Gt;
        case CmpOp::Ge: return Op::Ge;
        case CmpOp::Eq: return Op::Eq;
        case CmpOp::Ne: return Op::Ne;
        }
        return Op::Eq;
    }

    // Generates code for node n. If dst is not kNone, the value ends up in dst
    // (always a temporary reserved by the caller); otherwise the returned
    // register holds it (a constant, a variable or a temporary).
    Reg gen(int n, Reg dst) {
        const Node& node = tree_.at(n);
        switch (node.kind) {
        case K::Num: return place(constant(node.value, node.pos), dst);
        case K::X:
            out_.uses_x_ = true;
            return place(kX, dst);
        case K::Var: return place(var_reg(node.slot), dst);
        case K::Unary: return gen_unary(node, dst);
        case K::Binary: return gen_binary(node, dst);
        case K::Compare: return gen_binary(node, dst);
        case K::And:
        case K::Or: return gen_logic(node, dst);
        case K::Call: return gen_call(node, dst);
        case K::Vararg: return gen_vararg(node, dst);
        case K::If: return gen_if(node, dst);
        case K::Assign: return gen_assign(node, dst);
        case K::Block: return gen_block(node, dst);
        case K::While:
        case K::For: return gen_loop(node, dst);
        }
        return kNone;
    }

    Reg gen_unary(const Node& node, Reg dst) {
        const int mark = temps_in_use_;
        const Reg a = gen(node.a, kNone);
        temps_in_use_ = mark;
        const Reg d = result_reg(dst, node.pos);
        Op op = Op::Move;
        switch (static_cast<UnOp>(node.op)) {
        case UnOp::Neg: op = Op::Neg; break;
        case UnOp::Not: op = Op::Not; break;
        case UnOp::Truth: op = Op::Truth; break;
        case UnOp::Square: op = Op::Square; break;
        case UnOp::Cube: op = Op::Cube; break;
        }
        emit_value(op, d, a);
        return d;
    }

    Reg gen_binary(const Node& node, Reg dst) {
        const int mark = temps_in_use_;
        const bool right_effects = tree_.at(node.b).effects;
        const Reg a = protect(gen(node.a, kNone), right_effects, node.pos);
        const Reg b = gen(node.b, kNone);
        temps_in_use_ = mark;
        const Reg d = result_reg(dst, node.pos);
        const Op op = node.kind == K::Compare ? compare_op(static_cast<CmpOp>(node.op)) : binary_op(static_cast<BinOp>(node.op));
        emit_value(op, d, a, b);
        return d;
    }

    // a and b / a or b with short-circuit evaluation; the result is 0 or 1.
    Reg gen_logic(const Node& node, Reg dst) {
        const Reg d = result_reg(dst, node.pos);
        const int mark = temps_in_use_;
        const Reg a = gen(node.a, kNone);
        temps_in_use_ = mark;
        emit_value(Op::Truth, d, a);
        const std::size_t skip = emit_jump(node.kind == K::And ? Op::JmpFalse : Op::JmpTrue, d);
        const Reg b = gen(node.b, kNone);
        temps_in_use_ = mark;
        emit_value(Op::Truth, d, b);
        patch(skip, label());
        return d;
    }

    Reg gen_call(const Node& node, Reg dst) {
        const int mark = temps_in_use_;
        std::array<Reg, 3> arg{kNone, kNone, kNone};
        for (std::size_t k = 0; k < node.list.size(); ++k) {
            bool later_effects = false;
            for (std::size_t j = k + 1; j < node.list.size(); ++j) later_effects = later_effects || tree_.at(node.list[j]).effects;
            arg[k] = protect(gen(node.list[k], kNone), later_effects, node.pos);
        }
        temps_in_use_ = mark;
        const Reg d = result_reg(dst, node.pos);
        Instruction ins;
        ins.d = d;
        ins.a = arg[0];
        ins.b = arg[1];
        ins.c = arg[2];
        if (node.fn->arity == 1) {
            ins.op = Op::Call1;
            ins.u.f1 = node.fn->f1;
        } else if (node.fn->arity == 2) {
            ins.op = Op::Call2;
            ins.u.f2 = node.fn->f2;
        } else {
            ins.op = Op::Call3;
            ins.u.f3 = node.fn->f3;
        }
        last_value_ = append(ins);
        return d;
    }

    // Arguments go to consecutive temporaries, then one instruction reduces them.
    Reg gen_vararg(const Node& node, Reg dst) {
        const int mark = temps_in_use_;
        Reg first = kNone;
        for (std::size_t k = 0; k < node.list.size(); ++k) {
            const Reg t = alloc_temp(node.pos);
            if (k == 0) first = t;
            gen(node.list[k], t);
        }
        temps_in_use_ = mark;
        const Reg d = result_reg(dst, node.pos);
        Instruction ins;
        ins.op = Op::Vararg;
        ins.kind = static_cast<std::uint8_t>(node.fn->vararg);
        ins.d = d;
        ins.a = first;
        ins.u.count = static_cast<std::uint32_t>(node.list.size());
        last_value_ = append(ins);
        return d;
    }

    Reg gen_if(const Node& node, Reg dst) {
        const Reg d = result_reg(dst, node.pos);
        const int mark = temps_in_use_;
        const Reg c = gen(node.a, kNone);
        temps_in_use_ = mark;
        const std::size_t to_else = emit_jump(Op::JmpFalse, c);
        gen(node.b, d);
        temps_in_use_ = mark;
        const std::size_t to_end = emit_jump(Op::Jmp);
        patch(to_else, label());
        if (node.c >= 0) {
            gen(node.c, d);
        } else {
            place(constant(kNaN, node.pos), d);
        }
        temps_in_use_ = mark;
        patch(to_end, label());
        return d;
    }

    Reg gen_assign(const Node& node, Reg dst) {
        const int mark = temps_in_use_;
        const Reg slot = var_reg(node.slot);
        const Reg v = gen(node.a, kNone);
        if (node.compound) {
            emit_value(binary_op(static_cast<BinOp>(node.op)), slot, slot, v);
        } else if (is_temp(v) && last_value_ != kNoInstruction && last_value_ + 1 == out_.code_.size() &&
                   out_.code_[last_value_].d == v) {
            out_.code_[last_value_].d = slot;  // compute straight into the variable
        } else {
            emit_value(Op::Move, slot, v);
        }
        temps_in_use_ = mark;
        return place(slot, dst);
    }

    Reg gen_block(const Node& node, Reg dst) {
        if (node.list.empty()) return place(constant(kNaN, node.pos), dst);
        const int mark = temps_in_use_;
        for (std::size_t k = 0; k + 1 < node.list.size(); ++k) {
            gen(node.list[k], kNone);
            temps_in_use_ = mark;
        }
        return gen(node.list.back(), dst);
    }

    // while and for: the value is that of the last pass through the body, NaN if none.
    Reg gen_loop(const Node& node, Reg dst) {
        const Reg r = result_reg(dst, node.pos);
        const int mark = temps_in_use_;
        place(constant(kNaN, node.pos), r);
        const int condition = node.kind == K::While ? node.a : node.b;
        if (node.kind == K::For && node.a >= 0) {
            gen(node.a, kNone);
            temps_in_use_ = mark;
        }
        const std::size_t top = label();
        std::size_t exit_jump = kNoInstruction;
        if (condition >= 0) {
            const Reg c = gen(condition, kNone);
            temps_in_use_ = mark;
            exit_jump = emit_jump(Op::JmpFalse, c);
        }
        gen(node.kind == K::While ? node.b : node.d, r);
        temps_in_use_ = mark;
        if (node.kind == K::For && node.c >= 0) {
            gen(node.c, kNone);
            temps_in_use_ = mark;
        }
        const std::size_t back = emit_jump(Op::JmpBack);
        patch(back, top);
        if (exit_jump != kNoInstruction) patch(exit_jump, label());
        out_.straight_line_ = false;
        return r;
    }

    // Renumbers the register tags into a dense frame: x, variables,
    // temporaries, constants.
    void finish() {
        const int variables = tree_.variable_count;
        const std::size_t total = 1 + static_cast<std::size_t>(variables) + static_cast<std::size_t>(max_temps_) + out_.constants_.size();
        if (total > Expression::kMaxRegisters) too_complex(0);
        const Reg temp_start = static_cast<Reg>(1 + variables);
        const Reg const_start = static_cast<Reg>(temp_start + max_temps_);
        auto map = [&](Reg r) -> Reg {
            if (r == kNone) return 0;
            if (r == kX) return 0;
            if (r >= kConstBase) return static_cast<Reg>(const_start + (r - kConstBase));
            if (r >= kTempBase) return static_cast<Reg>(temp_start + (r - kTempBase));
            return static_cast<Reg>(1 + r);
        };
        for (Instruction& ins : out_.code_) {
            ins.d = map(ins.d);
            ins.a = map(ins.a);
            ins.b = map(ins.b);
            ins.c = map(ins.c);
            if (ins.op == Op::Jmp || ins.op == Op::JmpBack || ins.op == Op::JmpFalse || ins.op == Op::JmpTrue) out_.straight_line_ = false;
        }
        out_.variable_count_ = static_cast<std::uint16_t>(variables);
        out_.constant_base_ = const_start;
        out_.register_count_ = static_cast<std::uint16_t>(total);
        out_.result_ = out_.code_.back().a;
    }

    const Tree& tree_;
    Expression& out_;
    int temps_in_use_ = 0;
    int max_temps_ = 0;
    std::map<std::uint64_t, Reg> constant_index_;
    std::size_t last_value_ = kNoInstruction;  // index of the latest instruction that produced a value
};

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

double Expression::operator()(double x) const {
    double r[kMaxRegisters];
    r[0] = x;
    for (std::size_t i = 0; i < variable_count_; ++i) r[1 + i] = 0.0;
    for (std::size_t i = 0; i < constants_.size(); ++i) r[constant_base_ + i] = constants_[i];
    unsigned budget = kMaxLoopIterations;
    const Instruction* const code = code_.data();
    std::size_t pc = 0;
    for (;;) {
        const Instruction& in = code[pc++];
        switch (in.op) {
        case Op::Move: r[in.d] = r[in.a]; break;
        case Op::Neg: r[in.d] = -r[in.a]; break;
        case Op::Not: r[in.d] = flag(!truth(r[in.a])); break;
        case Op::Truth: r[in.d] = flag(truth(r[in.a])); break;
        case Op::Add: r[in.d] = r[in.a] + r[in.b]; break;
        case Op::Sub: r[in.d] = r[in.a] - r[in.b]; break;
        case Op::Mul: r[in.d] = r[in.a] * r[in.b]; break;
        case Op::Div: r[in.d] = r[in.a] / r[in.b]; break;
        case Op::Mod: r[in.d] = floored_mod(r[in.a], r[in.b]); break;
        case Op::Pow: r[in.d] = power(r[in.a], r[in.b]); break;
        case Op::Square: r[in.d] = r[in.a] * r[in.a]; break;
        case Op::Cube: r[in.d] = r[in.a] * r[in.a] * r[in.a]; break;
        case Op::Lt: r[in.d] = flag(r[in.a] < r[in.b]); break;
        case Op::Le: r[in.d] = flag(r[in.a] <= r[in.b]); break;
        case Op::Gt: r[in.d] = flag(r[in.a] > r[in.b]); break;
        case Op::Ge: r[in.d] = flag(r[in.a] >= r[in.b]); break;
        case Op::Eq: r[in.d] = flag(r[in.a] == r[in.b]); break;
        case Op::Ne: r[in.d] = flag(r[in.a] != r[in.b]); break;
        case Op::Xor: r[in.d] = flag(truth(r[in.a]) != truth(r[in.b])); break;
        case Op::Xnor: r[in.d] = flag(truth(r[in.a]) == truth(r[in.b])); break;
        case Op::Call1: r[in.d] = in.u.f1(r[in.a]); break;
        case Op::Call2: r[in.d] = in.u.f2(r[in.a], r[in.b]); break;
        case Op::Call3: r[in.d] = in.u.f3(r[in.a], r[in.b], r[in.c]); break;
        case Op::Vararg: r[in.d] = eval_vararg(in.kind, r + in.a, in.u.count); break;
        case Op::Jmp: pc = in.u.jump; break;
        case Op::JmpBack:
            if (budget == 0) return kNaN;
            --budget;
            pc = in.u.jump;
            break;
        case Op::JmpFalse:
            if (!truth(r[in.a])) pc = in.u.jump;
            break;
        case Op::JmpTrue:
            if (truth(r[in.a])) pc = in.u.jump;
            break;
        case Op::Ret: return r[in.a];
        }
    }
}

void Expression::evaluate_many(const double* xs, double* out, std::size_t count) const {
    if (!straight_line_) {
        for (std::size_t i = 0; i < count; ++i) out[i] = (*this)(xs[i]);
        return;
    }
    constexpr std::size_t L = kLanes;
    // Register k holds the values of one block in frame[k][0..L).
    double frame[kMaxRegisters][L];
    for (std::size_t k = 1; k <= variable_count_; ++k)
        for (std::size_t i = 0; i < L; ++i) frame[k][i] = 0.0;
    for (std::size_t k = 0; k < constants_.size(); ++k)
        for (std::size_t i = 0; i < L; ++i) frame[constant_base_ + k][i] = constants_[k];

    for (std::size_t base = 0; base < count; base += L) {
        const std::size_t n = std::min(L, count - base);
        for (std::size_t i = 0; i < n; ++i) frame[0][i] = xs[base + i];
        for (const Instruction& in : code_) {
            double* const d = frame[in.d];
            const double* const a = frame[in.a];
            const double* const b = frame[in.b];
            const double* const c = frame[in.c];
            switch (in.op) {
            case Op::Move: for (std::size_t i = 0; i < n; ++i) d[i] = a[i]; break;
            case Op::Neg: for (std::size_t i = 0; i < n; ++i) d[i] = -a[i]; break;
            case Op::Not: for (std::size_t i = 0; i < n; ++i) d[i] = flag(!truth(a[i])); break;
            case Op::Truth: for (std::size_t i = 0; i < n; ++i) d[i] = flag(truth(a[i])); break;
            case Op::Add: for (std::size_t i = 0; i < n; ++i) d[i] = a[i] + b[i]; break;
            case Op::Sub: for (std::size_t i = 0; i < n; ++i) d[i] = a[i] - b[i]; break;
            case Op::Mul: for (std::size_t i = 0; i < n; ++i) d[i] = a[i] * b[i]; break;
            case Op::Div: for (std::size_t i = 0; i < n; ++i) d[i] = a[i] / b[i]; break;
            case Op::Mod: for (std::size_t i = 0; i < n; ++i) d[i] = floored_mod(a[i], b[i]); break;
            case Op::Pow: for (std::size_t i = 0; i < n; ++i) d[i] = power(a[i], b[i]); break;
            case Op::Square: for (std::size_t i = 0; i < n; ++i) d[i] = a[i] * a[i]; break;
            case Op::Cube: for (std::size_t i = 0; i < n; ++i) d[i] = a[i] * a[i] * a[i]; break;
            case Op::Lt: for (std::size_t i = 0; i < n; ++i) d[i] = flag(a[i] < b[i]); break;
            case Op::Le: for (std::size_t i = 0; i < n; ++i) d[i] = flag(a[i] <= b[i]); break;
            case Op::Gt: for (std::size_t i = 0; i < n; ++i) d[i] = flag(a[i] > b[i]); break;
            case Op::Ge: for (std::size_t i = 0; i < n; ++i) d[i] = flag(a[i] >= b[i]); break;
            case Op::Eq: for (std::size_t i = 0; i < n; ++i) d[i] = flag(a[i] == b[i]); break;
            case Op::Ne: for (std::size_t i = 0; i < n; ++i) d[i] = flag(a[i] != b[i]); break;
            case Op::Xor: for (std::size_t i = 0; i < n; ++i) d[i] = flag(truth(a[i]) != truth(b[i])); break;
            case Op::Xnor: for (std::size_t i = 0; i < n; ++i) d[i] = flag(truth(a[i]) == truth(b[i])); break;
            case Op::Call1: for (std::size_t i = 0; i < n; ++i) d[i] = in.u.f1(a[i]); break;
            case Op::Call2: for (std::size_t i = 0; i < n; ++i) d[i] = in.u.f2(a[i], b[i]); break;
            case Op::Call3: for (std::size_t i = 0; i < n; ++i) d[i] = in.u.f3(a[i], b[i], c[i]); break;
            case Op::Vararg:
                for (std::size_t i = 0; i < n; ++i) {
                    std::array<double, kMaxVarargs> v{};
                    for (std::size_t k = 0; k < in.u.count; ++k) v[k] = frame[in.a + k][i];
                    d[i] = eval_vararg(in.kind, v.data(), in.u.count);
                }
                break;
            case Op::Ret:
                for (std::size_t i = 0; i < n; ++i) out[base + i] = frame[in.a][i];
                break;
            case Op::Jmp:
            case Op::JmpBack:
            case Op::JmpFalse:
            case Op::JmpTrue: break;  // not reached: programs with jumps are not straight-line
            }
        }
    }
}

std::string Expression::disassemble() const {
    static constexpr const char* names[] = {"move", "neg", "not", "truth", "add", "sub", "mul", "div", "mod", "pow",
                                            "square", "cube", "lt", "le", "gt", "ge", "eq", "ne", "xor", "xnor",
                                            "call1", "call2", "call3", "vararg", "jmp", "jmpback", "jmpfalse", "jmptrue", "ret"};
    std::ostringstream out;
    auto reg = [&](std::size_t r) {
        std::ostringstream s;
        if (r == 0) s << "x";
        else if (r <= variable_count_) s << "v" << (r - 1);
        else if (r >= constant_base_) s << "#" << constants_[r - constant_base_];
        else s << "t" << (r - 1 - variable_count_);
        return s.str();
    };
    for (std::size_t i = 0; i < code_.size(); ++i) {
        const Instruction& in = code_[i];
        out << i << ": " << names[static_cast<int>(in.op)];
        switch (in.op) {
        case Op::Move: case Op::Neg: case Op::Not: case Op::Truth: case Op::Square: case Op::Cube: case Op::Call1:
            out << " " << reg(in.d) << ", " << reg(in.a); break;
        case Op::Call2: out << " " << reg(in.d) << ", " << reg(in.a) << ", " << reg(in.b); break;
        case Op::Call3: out << " " << reg(in.d) << ", " << reg(in.a) << ", " << reg(in.b) << ", " << reg(in.c); break;
        case Op::Vararg: out << " " << reg(in.d) << ", " << reg(in.a) << " x" << in.u.count; break;
        case Op::Jmp: case Op::JmpBack: out << " " << in.u.jump; break;
        case Op::JmpFalse: case Op::JmpTrue: out << " " << reg(in.a) << ", " << in.u.jump; break;
        case Op::Ret: out << " " << reg(in.a); break;
        default: out << " " << reg(in.d) << ", " << reg(in.a) << ", " << reg(in.b); break;
        }
        out << "\n";
    }
    return out.str();
}

// ---------------------------------------------------------------------------
// Public interface
// ---------------------------------------------------------------------------

std::optional<Expression> compile(std::string_view formula, ParseError* error, const CompileOptions& options) {
    try {
        Tree tree = Parser(formula, options.parameters).run();
        if (options.optimize) Simplifier(tree).run();
        return Builder::build(tree, formula);
    } catch (const SyntaxError& e) {
        if (error != nullptr) {
            error->position = e.position;
            error->message = e.message;
        }
        return std::nullopt;
    }
}

std::string parameter_name_problem(std::string_view name) {
    if (name.empty()) return "the name is empty";
    if (name.size() > 32) return "the name is longer than 32 characters";
    if (!is_name_start(name[0])) return "a name starts with a letter or '_'";
    for (char c : name)
        if (!is_name_char(c)) return std::string("'") + c + "' is not allowed in a name (use letters, digits and '_')";
    if (name == "x") return "x is the plotted variable";
    if (find_constant(name)) return "'" + std::string(name) + "' is a constant";
    if (is_keyword(name)) return "'" + std::string(name) + "' is a keyword";
    if (find_builtin(name)) return "'" + std::string(name) + "' is a function";
    return "";
}

const std::vector<std::string_view>& keywords() {
    static const std::vector<std::string_view> list(kKeywords.begin(), kKeywords.end());
    return list;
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
