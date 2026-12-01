// Output forms of an expression: LaTeX math, the input syntax, and a Graphviz graph of the tree.

#pragma once

#include <string>

#include "expression.hpp"

namespace calc {

// LaTeX math mode, with only the brackets the value needs: "x-(x+1)", "2x", "x\cdot2",
// "\frac{x}{x+1}", "(2^{3})^{2}", "e^{x}", "\sqrt{x}".
std::string to_tex(const Expr& e);

// The input syntax ("x^2*sin(x)/(1+x)"); parse(to_text(e)) gives an expression with the same value.
std::string to_text(const Expr& e);

// A Graphviz "digraph" of the tree.
std::string to_dot(const Expr& e);

// f'(x), f''(x), f'''(x), f^{(4)}(x), ... in TeX.
std::string derivative_tex(int order);

std::string number_tex(const Number& n);
std::string number_text(const Number& n);

}  // namespace calc
