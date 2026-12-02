// MathML output, so that the HTML log shows typeset formulas without scripts, fonts or a network
// connection (browsers render MathML natively), and the escaping that goes with it.

#pragma once

#include <string>
#include <string_view>

#include "expression.hpp"

namespace calc {

// `elements` in round brackets. Brackets around a fraction or a root stretch to its height; plain
// ones are drawn without the extra space browsers put around a stretchy operator.
std::string math_fenced(const std::string& elements);

// `<math>` element for an expression, with the plain-text form as its alternative text.
std::string to_mathml(const Expr& e);

// The MathML elements of an expression without the `<math>` wrapper, to be combined with other
// elements inside one `<math>`; wrap them with math_element().
std::string mathml_elements(const Expr& e);

// `<math alttext=...>` around already built elements.
std::string math_element(const std::string& elements, std::string_view alternative_text);

// The elements of a formula in the TeX subset below, without the `<math>` wrapper.
std::string tex_elements(std::string_view tex);

// `<math>` element for a formula written in the small TeX subset the rule table uses: letters,
// digits, + - = / ( ) ' , \cdot \frac{}{} \sqrt{} ^{} _{} \left \right, function names (\sin ...),
// \pi, \to, \quad, \, and \;. Anything else is shown as typed.
std::string tex_to_mathml(std::string_view tex);

// Text safe inside HTML content and attribute values (&, <, >, " and ').
std::string escape_html(std::string_view text);

}  // namespace calc
