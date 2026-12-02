// Expression trees. Nodes are immutable and interned: building the same node twice returns the
// same object, so structural equality is a pointer comparison and equal sub-trees are stored once.
// Derivatives and simplified forms therefore share everything they can, and results can be cached
// by node. Nodes live until the program ends (the pool is process-wide and thread-safe).

#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <functional>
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

// A handle to an interned node; a default-constructed Expr is null. Two handles are equal exactly
// when the trees they stand for are structurally equal.
class Expr {
public:
    Expr() = default;
    explicit Expr(const Node* node) : node_(node) {}

    const Node* operator->() const { return node_; }
    const Node& operator*() const { return *node_; }
    const Node* get() const { return node_; }
    explicit operator bool() const { return node_ != nullptr; }
    friend bool operator==(Expr a, Expr b) { return a.node_ == b.node_; }

private:
    const Node* node_ = nullptr;
};

struct Node {
    Kind kind = Kind::Number;
    Number number;                    // Kind::Number
    Constant constant = Constant::Pi; // Kind::Constant
    char name = 'x';                  // Kind::Variable: a lower-case letter
    Function function = Function::Sin;
    Expr left, right;                 // operands; unary nodes use `left` only

    // Cached when the node is created.
    std::uint64_t size = 1;           // nodes of the tree, counting shared sub-trees each time (saturates)
    std::uint32_t depth = 1;          // longest path to a leaf, counted in nodes
    std::uint32_t letters = 0;        // bit k set: the letter 'a' + k occurs
    std::uint64_t hash = 0;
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
bool same(const Expr& a, const Expr& b);    // structurally equal (a pointer comparison)
std::size_t node_count(const Expr& e);      // size of the tree, shared sub-trees counted each time
std::size_t distinct_nodes(const Expr& e);  // size of the graph: shared sub-trees counted once
bool is_number(const Expr& e, std::int64_t value);  // an exact number equal to `value`

// Number of distinct nodes created so far in this process.
std::size_t pool_size();

// Frees every node. Every Expr (and everything computed from one) is invalid afterwards, and the
// caches of the calculus are emptied. For fuzzing and tests that build very many expressions; the
// program itself never calls it.
void release_all_nodes();

// Increases whenever release_all_nodes() runs, so that caches keyed by node can tell they are stale.
std::uint64_t pool_generation();

}  // namespace calc

template <>
struct std::hash<calc::Expr> {
    std::size_t operator()(calc::Expr e) const noexcept { return std::hash<const calc::Node*>()(e.get()); }
};
