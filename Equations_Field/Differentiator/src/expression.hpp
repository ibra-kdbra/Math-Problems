// Expression trees. Nodes are immutable and shared, so derivatives and simplified forms can
// reuse sub-trees of the expression they come from.

#pragma once

#include <array>
#include <memory>
#include <optional>
#include <string>
#include <string_view>

#include "number.hpp"

namespace calc {

enum class Kind { Number, Constant, Variable, Negate, Add, Subtract, Multiply, Divide, Power, Function };

enum class Constant { Pi, E };

enum class Function { Sin, Cos, Tan, Asin, Acos, Atan, Sinh, Cosh, Tanh, Exp, Ln, Sqrt };

constexpr std::array<Function, 12> kAllFunctions = {
    Function::Sin,  Function::Cos,  Function::Tan,  Function::Asin, Function::Acos, Function::Atan,
    Function::Sinh, Function::Cosh, Function::Tanh, Function::Exp,  Function::Ln,   Function::Sqrt};

// Name in the input syntax ("sin", "ln", ...).
std::string_view function_name(Function f);
std::optional<Function> function_by_name(std::string_view name);

struct Node;
using Expr = std::shared_ptr<const Node>;

struct Node {
    Kind kind = Kind::Number;
    Number number;                    // Kind::Number
    Constant constant = Constant::Pi; // Kind::Constant
    char name = 'x';                  // Kind::Variable: a single letter
    Function function = Function::Sin;
    Expr left, right;                 // operands; unary nodes use `left` only
};

// Builders
Expr number(const Number& value);
Expr number(std::int64_t value);
Expr real(double value);              // an inexact number
Expr constant(Constant c);
Expr variable(char name);
Expr negate(Expr operand);
Expr add(Expr a, Expr b);
Expr subtract(Expr a, Expr b);
Expr multiply(Expr a, Expr b);
Expr divide(Expr a, Expr b);
Expr power(Expr base, Expr exponent);
Expr call(Function f, Expr argument);

// Values of the letters other than the variable of differentiation; unset letters are 0.
struct Bindings {
    std::array<double, 26> values{};
    double get(char letter) const;
    void set(char letter, double value);
};

// Value at `x` (the letter `variable`) with IEEE semantics: outside the domain the result is NaN
// or an infinity, never an exception.
double evaluate(const Expr& e, double x, const Bindings& bindings = {}, char variable = 'x');

bool depends_on(const Expr& e, char variable = 'x');
bool same(const Expr& a, const Expr& b);    // structurally equal
std::size_t node_count(const Expr& e);
bool is_number(const Expr& e, std::int64_t value);  // an exact number equal to `value`

}  // namespace calc
