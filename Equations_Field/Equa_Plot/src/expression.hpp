// Equa Plot: formula parser and evaluator.
// SPDX-License-Identifier: MIT
//
// A formula such as "sin(x)/x" is parsed by recursive descent and compiled to a
// short postfix (reverse Polish) program. Evaluating the program is a single
// loop over an array of instructions with a fixed-size value stack, so it is
// cheap enough to run hundreds of thousands of times per frame, it never
// allocates, and the compiled object can be copied freely.
#pragma once

#include <cstddef>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace equaplot {

// Why and where a formula failed to compile.
struct ParseError {
    std::size_t position = 0;  // byte offset into the formula, 0-based
    std::string message;
};

// One built-in function, as listed in the in-app help.
struct BuiltinInfo {
    std::string_view name;
    int arity;
    std::string_view description;
};

class Expression {
public:
    // Evaluates the formula at x. Nothing is thrown: arguments outside a
    // function's domain give NaN and poles give +-inf, exactly as in IEEE 754.
    double operator()(double x) const;

    // The text the expression was compiled from.
    const std::string& source() const { return source_; }

private:
    friend class Compiler;

    enum class Op : unsigned char {
        PushConstant,
        PushX,
        Negate,
        Add,
        Subtract,
        Multiply,
        Divide,
        Modulo,
        Power,
        Call1,
        Call2,
        Call3,
    };

    struct Instruction {
        Op op = Op::PushConstant;
        double constant = 0.0;
        double (*fn1)(double) = nullptr;
        double (*fn2)(double, double) = nullptr;
        double (*fn3)(double, double, double) = nullptr;
    };

    // Most values that can be alive at once while evaluating; the compiler
    // rejects formulas that would need more.
    static constexpr std::size_t kStackCapacity = 64;

    std::string source_;
    std::vector<Instruction> code_;
};

// Compiles a formula in the variable x. On failure returns std::nullopt and, if
// `error` is not null, stores the position and a human-readable explanation.
std::optional<Expression> compile(std::string_view formula, ParseError* error = nullptr);

// All built-in functions, in the order the help lists them.
const std::vector<BuiltinInfo>& builtin_functions();

}  // namespace equaplot
