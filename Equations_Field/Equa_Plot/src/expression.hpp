// Equa Plot: formula language, compiler and evaluator.
// SPDX-License-Identifier: MIT
//
// A formula is a small program in one variable x. It is tokenized, parsed by
// recursive descent into a syntax tree, simplified (constant folding and a few
// algebraic identities), and translated to a register bytecode. Evaluating the
// bytecode is one loop over a flat array of instructions working on a frame of
// doubles that lives on the stack, so it never allocates, it is cheap enough
// to run hundreds of thousands of times per frame, and the compiled object can
// be copied freely and shared between threads (evaluation does not modify it).
//
// The language is described in the README ("Formula language"): arithmetic,
// comparisons and logic (values 1 and 0), `c ? a : b` and `if`, statements
// separated by `;`, variables with `:=`, loops, and about eighty functions.
#pragma once

#include <cstddef>
#include <cstdint>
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
    int arity;  // number of arguments, or -1 for "one or more" (sum, min, ...)
    std::string_view description;
};

// A named constant that formulas may use: the plotter's parameter sliders.
// Its value is folded into the program when the formula is compiled.
struct Parameter {
    std::string name;
    double value = 0.0;
};

struct CompileOptions {
    std::vector<Parameter> parameters;
    // Run the simplifier. Switching it off exists for tests, which check that
    // simplified and plain programs give the same values.
    bool optimize = true;
};

class Expression {
public:
    // Evaluates the formula at x. Nothing is thrown: arguments outside a
    // function's domain give NaN and poles give +-inf, exactly as in IEEE 754.
    // A formula whose loops run longer than kMaxLoopIterations in total gives NaN.
    double operator()(double x) const;

    // Same values as calling operator() for every xs[i], but programs without
    // loops or branches run each instruction over a block of values at a time,
    // which is faster for the long uniform grids the sampler evaluates.
    void evaluate_many(const double* xs, double* out, std::size_t count) const;

    // The text the expression was compiled from.
    const std::string& source() const { return source_; }

    // Size of the compiled program, for tests and diagnostics.
    std::size_t instruction_count() const { return code_.size(); }
    // Human-readable listing of the bytecode, one instruction per line.
    std::string disassemble() const;
    // False if the program does not depend on x (a constant such as pi/2).
    bool uses_x() const { return uses_x_; }
    // True if the program has no jumps, so evaluate_many can run it blockwise.
    bool is_straight_line() const { return straight_line_; }

    // Total number of loop iterations one evaluation may take.
    static constexpr unsigned kMaxLoopIterations = 2000;
    // Number of values evaluate_many processes per instruction dispatch.
    static constexpr std::size_t kLanes = 16;

private:
    friend class Builder;

    enum class Op : std::uint8_t {
        Move, Neg, Not, Truth,
        Add, Sub, Mul, Div, Mod, Pow, Square, Cube,
        Lt, Le, Gt, Ge, Eq, Ne, Xor, Xnor,
        Call1, Call2, Call3, Vararg,
        Jmp, JmpBack, JmpFalse, JmpTrue,
        Ret,
    };

    union Target {
        double (*f1)(double);
        double (*f2)(double, double);
        double (*f3)(double, double, double);
        std::uint32_t jump;  // index of the instruction to continue with
        std::uint32_t count; // number of arguments of a Vararg
    };

    struct Instruction {
        Op op = Op::Ret;
        std::uint8_t kind = 0;  // which variadic function, for Vararg
        std::uint16_t d = 0;    // destination register
        std::uint16_t a = 0, b = 0, c = 0;  // operand registers (or the first argument of a Vararg)
        Target u{nullptr};
    };

    // Registers: 0 is x, then the user variables, then temporaries, then the
    // constants, which are copied in at the start of every evaluation.
    static constexpr std::size_t kMaxRegisters = 512;

    std::string source_;
    std::vector<Instruction> code_;
    std::vector<double> constants_;
    std::uint16_t variable_count_ = 0;
    std::uint16_t constant_base_ = 0;  // register of constants_[0]
    std::uint16_t register_count_ = 1;
    std::uint16_t result_ = 0;         // register that holds the value when Ret runs
    bool uses_x_ = false;
    bool straight_line_ = true;
};

// Compiles a formula in the variable x. On failure returns std::nullopt and, if
// `error` is not null, stores the position and a human-readable explanation.
std::optional<Expression> compile(std::string_view formula, ParseError* error = nullptr,
                                  const CompileOptions& options = {});

// All built-in functions, in the order the help lists them.
const std::vector<BuiltinInfo>& builtin_functions();

// Why `name` cannot be a parameter (empty, not an identifier, too long, or
// already meaning something: x, pi, a function, a keyword), or an empty string
// if it can.
std::string parameter_name_problem(std::string_view name);

// The keywords of the language (and, or, if, while, ...), for the in-app help.
const std::vector<std::string_view>& keywords();

// Longest formula the compiler accepts, in bytes.
inline constexpr std::size_t kMaxFormulaLength = 4096;

}  // namespace equaplot
