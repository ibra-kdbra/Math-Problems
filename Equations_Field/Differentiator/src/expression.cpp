#include "expression.hpp"

#include <cmath>
#include <limits>
#include <numbers>

namespace calc {

namespace {

constexpr double kNaN = std::numeric_limits<double>::quiet_NaN();

constexpr std::array<std::string_view, 12> kFunctionNames = {"sin",  "cos",  "tan",  "asin", "acos", "atan",
                                                             "sinh", "cosh", "tanh", "exp",  "ln",   "sqrt"};

Expr make(Node node) { return std::make_shared<const Node>(std::move(node)); }

Expr binary(Kind kind, Expr a, Expr b) {
    Node node;
    node.kind = kind;
    node.left = std::move(a);
    node.right = std::move(b);
    return make(std::move(node));
}

double apply(Function f, double u) {
    switch (f) {
        case Function::Sin: return std::sin(u);
        case Function::Cos: return std::cos(u);
        case Function::Tan: return std::tan(u);
        case Function::Asin: return std::asin(u);
        case Function::Acos: return std::acos(u);
        case Function::Atan: return std::atan(u);
        case Function::Sinh: return std::sinh(u);
        case Function::Cosh: return std::cosh(u);
        case Function::Tanh: return std::tanh(u);
        case Function::Exp: return std::exp(u);
        case Function::Ln: return u < 0 ? kNaN : std::log(u);
        case Function::Sqrt: return u < 0 ? kNaN : std::sqrt(u);
    }
    return kNaN;
}

}  // namespace

std::string_view function_name(Function f) { return kFunctionNames[static_cast<std::size_t>(f)]; }

std::optional<Function> function_by_name(std::string_view name) {
    for (Function f : kAllFunctions)
        if (function_name(f) == name) return f;
    return std::nullopt;
}

Expr number(const Number& value) {
    Node node;
    node.kind = Kind::Number;
    node.number = value;
    return make(std::move(node));
}

Expr number(std::int64_t value) { return number(Number::integer(value)); }

Expr real(double value) { return number(Number(value)); }

Expr constant(Constant c) {
    Node node;
    node.kind = Kind::Constant;
    node.constant = c;
    return make(std::move(node));
}

Expr variable(char name) {
    Node node;
    node.kind = Kind::Variable;
    node.name = name;
    return make(std::move(node));
}

Expr negate(Expr operand) {
    Node node;
    node.kind = Kind::Negate;
    node.left = std::move(operand);
    return make(std::move(node));
}

Expr add(Expr a, Expr b) { return binary(Kind::Add, std::move(a), std::move(b)); }
Expr subtract(Expr a, Expr b) { return binary(Kind::Subtract, std::move(a), std::move(b)); }
Expr multiply(Expr a, Expr b) { return binary(Kind::Multiply, std::move(a), std::move(b)); }
Expr divide(Expr a, Expr b) { return binary(Kind::Divide, std::move(a), std::move(b)); }
Expr power(Expr base, Expr exponent) { return binary(Kind::Power, std::move(base), std::move(exponent)); }

Expr call(Function f, Expr argument) {
    Node node;
    node.kind = Kind::Function;
    node.function = f;
    node.left = std::move(argument);
    return make(std::move(node));
}

double Bindings::get(char letter) const {
    return letter >= 'a' && letter <= 'z' ? values[static_cast<std::size_t>(letter - 'a')] : 0.0;
}

void Bindings::set(char letter, double value) {
    if (letter >= 'a' && letter <= 'z') values[static_cast<std::size_t>(letter - 'a')] = value;
}

double evaluate(const Expr& e, double x, const Bindings& bindings, char variable) {
    switch (e->kind) {
        case Kind::Number: return e->number.value();
        case Kind::Constant: return e->constant == Constant::Pi ? std::numbers::pi : std::numbers::e;
        case Kind::Variable: return e->name == variable ? x : bindings.get(e->name);
        case Kind::Negate: return -evaluate(e->left, x, bindings, variable);
        case Kind::Function: return apply(e->function, evaluate(e->left, x, bindings, variable));
        default: break;
    }
    const double a = evaluate(e->left, x, bindings, variable);
    const double b = evaluate(e->right, x, bindings, variable);
    switch (e->kind) {
        case Kind::Add: return a + b;
        case Kind::Subtract: return a - b;
        case Kind::Multiply: return a * b;
        case Kind::Divide: return a / b;
        case Kind::Power: return std::pow(a, b);
        default: return kNaN;
    }
}

bool depends_on(const Expr& e, char variable) {
    switch (e->kind) {
        case Kind::Number:
        case Kind::Constant: return false;
        case Kind::Variable: return e->name == variable;
        default: return depends_on(e->left, variable) || (e->right && depends_on(e->right, variable));
    }
}

bool same(const Expr& a, const Expr& b) {
    if (a == b) return true;
    if (!a || !b || a->kind != b->kind) return false;
    switch (a->kind) {
        case Kind::Number: return a->number == b->number && a->number.exact() == b->number.exact();
        case Kind::Constant: return a->constant == b->constant;
        case Kind::Variable: return a->name == b->name;
        case Kind::Function: return a->function == b->function && same(a->left, b->left);
        case Kind::Negate: return same(a->left, b->left);
        default: return same(a->left, b->left) && same(a->right, b->right);
    }
}

std::size_t node_count(const Expr& e) {
    if (!e) return 0;
    return 1 + node_count(e->left) + node_count(e->right);
}

bool is_number(const Expr& e, std::int64_t value) { return e->kind == Kind::Number && e->number.is(value); }

}  // namespace calc
