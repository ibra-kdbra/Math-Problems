// Parser of the input syntax:
//
//   expression = term { ("+" | "-") term }
//   term       = unary { ("*" | "/") unary }
//   unary      = "-" unary | power
//   power      = primary [ "^" unary ]          (right associative: 2^3^2 = 2^9)
//   primary    = number | letter | "pi" | "e" | function "(" expression ")" | "(" expression ")"
//
// so "-x^2" is -(x^2) and "2^-x" is 2^(-x). Numbers are written 2, 0.5, .5 or 1e-3; a single
// letter is a variable ("e" is Euler's number); functions are listed in expression.hpp.

#pragma once

#include <cstddef>
#include <optional>
#include <string>
#include <string_view>

#include "expression.hpp"

namespace calc {

struct ParseError {
    std::size_t column = 1;   // 1-based position of the offending character
    std::string message;
};

struct ParseResult {
    Expr expression;          // null when there is an error
    std::optional<ParseError> error;
    bool ok() const { return static_cast<bool>(expression); }
};

ParseResult parse(std::string_view text);

// "Error: <message> at column <n>." followed by the text and a caret under the column.
std::string describe(const ParseError& error, std::string_view text);

}  // namespace calc
