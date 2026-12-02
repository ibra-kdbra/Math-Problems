#include "mathml.hpp"

#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstdlib>

#include "precedence.hpp"
#include "printer.hpp"

namespace calc {

std::string escape_html(std::string_view text) {
    std::string out;
    out.reserve(text.size() + text.size() / 8);
    for (const char c : text) {
        switch (c) {
            case '&': out += "&amp;"; break;
            case '<': out += "&lt;"; break;
            case '>': out += "&gt;"; break;
            case '"': out += "&quot;"; break;
            case '\'': out += "&#39;"; break;
            default: out += c;
        }
    }
    return out;
}

namespace {

using namespace detail;

constexpr const char* kMinus = "<mo>&#x2212;</mo>";   // U+2212 minus sign
constexpr const char* kOpen = "<mo form=\"prefix\" stretchy=\"false\">(</mo>";
constexpr const char* kClose = "<mo form=\"postfix\" stretchy=\"false\">)</mo>";
constexpr const char* kTallOpen = "<mo form=\"prefix\">(</mo>";
constexpr const char* kTallClose = "<mo form=\"postfix\">)</mo>";

std::string row(const std::string& inner) { return "<mrow>" + inner + "</mrow>"; }
std::string tag(const char* name, const std::string& text) { return std::string("<") + name + ">" + escape_html(text) + "</" + name + ">"; }

bool is_tall(const std::string& elements) { return elements.find("<mfrac") != std::string::npos || elements.find("<msqrt") != std::string::npos; }

std::string fenced(const std::string& elements) {
    return is_tall(elements) ? kTallOpen + elements + kTallClose : kOpen + elements + kClose;
}

// Number text with a mathematical minus sign.
std::string number_elements(std::string text) {
    std::string sign;
    if (!text.empty() && text[0] == '-') {
        sign = kMinus;
        text.erase(0, 1);
    }
    return sign + tag("mn", text);
}

std::string number_mathml(const Number& n) {
    const double v = n.value();
    if (n.exact()) {
        if (n.denominator() == 1) return number_elements(std::to_string(n.numerator()));
        const std::int64_t p = n.numerator() < 0 ? -n.numerator() : n.numerator();
        return std::string(n.is_negative() ? kMinus : "") + "<mfrac>" + tag("mn", std::to_string(p)) +
               tag("mn", std::to_string(n.denominator())) + "</mfrac>";
    }
    if (std::isnan(v)) return tag("mi", "NaN");
    if (std::isinf(v)) return std::string(v < 0 ? kMinus : "") + tag("mi", "\xE2\x88\x9E");
    char buffer[64];
    std::snprintf(buffer, sizeof buffer, "%.15g", v);
    std::string text = buffer;
    const auto e = text.find('e');
    if (e == std::string::npos) return number_elements(text);
    const int exponent = std::atoi(text.c_str() + e + 1);
    return number_elements(text.substr(0, e)) + tag("mo", "\xC2\xB7") + "<msup>" + tag("mn", "10") + row(number_elements(std::to_string(exponent))) +
           "</msup>";
}

// Leading and trailing characters of the printed form decide between juxtaposition and a dot.
bool bracketed(const Expr& e) { return level(e, true) < kProduct; }

bool starts_with_digit(const Expr& e) {
    if (bracketed(e)) return false;
    switch (e->kind) {
        case Kind::Number: return !(e->number.exact() && !e->number.is_integer());
        case Kind::Multiply: return starts_with_digit(e->left);
        case Kind::Power: return e->left->kind == Kind::Number && !e->left->number.is_negative() && starts_with_digit(e->left);
        default: return false;
    }
}

bool ends_with_digit(const Expr& e) {
    if (bracketed(e)) return false;
    switch (e->kind) {
        case Kind::Number: return !(e->number.exact() && !e->number.is_integer()) && !uses_exponent(e->number.value());
        case Kind::Multiply: return ends_with_digit(e->right);
        default: return false;
    }
}

bool starts_with_e(const Expr& e) {
    if (bracketed(e)) return false;
    switch (e->kind) {
        case Kind::Constant: return e->constant == Constant::E;
        case Kind::Function: return e->function == Function::Exp;
        case Kind::Multiply: return starts_with_e(e->left);
        case Kind::Power: return e->left->kind == Kind::Constant && e->left->constant == Constant::E;
        default: return false;
    }
}

std::string function_label(Function f) {
    switch (f) {
        case Function::Asin: return "arcsin";
        case Function::Acos: return "arccos";
        case Function::Atan: return "arctan";
        default: return std::string(function_name(f));
    }
}

class MathPrinter {
public:
    // The elements of `e`, in brackets when it binds more weakly than `need`.
    std::string print(const Expr& e, int need) {
        const std::string body = bare(e);
        if (level(e, true) < need) return fenced(body);
        return body;
    }

private:
    std::string bare(const Expr& e) {
        switch (e->kind) {
            case Kind::Number: return number_mathml(e->number);
            case Kind::Constant: return e->constant == Constant::Pi ? tag("mi", "\xCF\x80") : tag("mi", "e");
            case Kind::Variable: return tag("mi", std::string(1, e->name));
            case Kind::Negate: return kMinus + print(e->left, kProduct);
            case Kind::Add: return sum(e);
            case Kind::Subtract: return print(e->left, kSum) + kMinus + print(e->right, kProduct);
            case Kind::Multiply: return product(e);
            case Kind::Divide: return "<mfrac>" + row(print(e->left, 0)) + row(print(e->right, 0)) + "</mfrac>";
            case Kind::Power: return power(e);
            case Kind::Function: return function(e);
        }
        return "<mi>?</mi>";
    }

    std::string sum(const Expr& e) {
        const std::string left = print(e->left, kSum);
        const Expr& right = e->right;
        if (right->kind == Kind::Negate) return left + kMinus + print(right->left, kProduct);
        if (is_negative_number(right)) return left + kMinus + print(number(-right->number), kProduct);
        const bool flat = (right->kind == Kind::Add || right->kind == Kind::Subtract) && !starts_with_minus(right);
        return left + "<mo>+</mo>" + print(right, flat ? kSum : kSign);
    }

    std::string product(const Expr& e) {
        const std::string left = print(e->left, kProduct);
        const std::string right = print(e->right, kProduct);
        const bool dot = starts_with_digit(e->right) || (ends_with_digit(e->left) && starts_with_e(e->right));
        return left + (dot ? tag("mo", "\xC2\xB7") : "") + right;
    }

    std::string power(const Expr& e) {
        const Expr& base = e->left;
        const bool simple_base = base->kind == Kind::Variable || base->kind == Kind::Constant ||
                                 (base->kind == Kind::Number && !base->number.is_negative() &&
                                  (!base->number.exact() || base->number.is_integer()) && level(base, true) == kAtom);
        const std::string shown = simple_base ? bare(base) : fenced(bare(base));
        return "<msup>" + row(shown) + row(print(e->right, 0)) + "</msup>";
    }

    std::string function(const Expr& e) {
        if (e->function == Function::Exp) return "<msup>" + row(tag("mi", "e")) + row(print(e->left, 0)) + "</msup>";
        if (e->function == Function::Sqrt) return "<msqrt>" + row(print(e->left, 0)) + "</msqrt>";
        return tag("mi", function_label(e->function)) + "<mo>&#x2061;</mo>" + fenced(print(e->left, 0));
    }
};

// ---------------------------------------------------------------------------------------------
// The TeX subset of the rule table
// ---------------------------------------------------------------------------------------------

class TexReader {
public:
    explicit TexReader(std::string_view text) : text_(text) {}

    std::string all() { return sequence(false); }

private:
    bool at_end() const { return position_ >= text_.size(); }
    char peek() const { return at_end() ? '\0' : text_[position_]; }

    // Elements up to the end of the text (or up to a '}' when `in_group`).
    std::string sequence(bool in_group) {
        std::string out;
        while (!at_end()) {
            if (peek() == '}') {
                if (in_group) break;
                ++position_;                          // a stray brace is ignored
                continue;
            }
            out += item();
        }
        return out;
    }

    // An atom with its scripts.
    std::string item() {
        std::string atom = primary();
        for (;;) {
            if (peek() == '^') {
                ++position_;
                atom = "<msup>" + row(atom) + row(argument()) + "</msup>";
            } else if (peek() == '_') {
                ++position_;
                atom = "<msub>" + row(atom) + row(argument()) + "</msub>";
            } else {
                return atom;
            }
        }
    }

    // `{...}` or a single token.
    std::string argument() {
        if (peek() == '{') {
            ++position_;
            std::string inner = sequence(true);
            if (peek() == '}') ++position_;
            return inner;
        }
        return primary();
    }

    std::string primary() {
        if (at_end()) return "";
        const char c = text_[position_++];
        if (c == ' ') return "";
        if (c == '{') {
            --position_;
            return row(argument());
        }
        if (std::isdigit(static_cast<unsigned char>(c))) {
            std::string digits(1, c);
            while (std::isdigit(static_cast<unsigned char>(peek()))) digits += text_[position_++];
            return tag("mn", digits);
        }
        if (std::isalpha(static_cast<unsigned char>(c))) return tag("mi", std::string(1, c));
        if (c == '\'') return tag("mo", "\xE2\x80\xB2");
        if (c == '(') return kOpen;
        if (c == ')') return kClose;
        if (c == '-') return kMinus;
        if (c == '\\') return command();
        return tag("mo", std::string(1, c));
    }

    std::string command() {
        std::string name;
        if (!at_end() && !std::isalpha(static_cast<unsigned char>(peek()))) {
            name = std::string(1, text_[position_++]);
        } else {
            while (std::isalpha(static_cast<unsigned char>(peek()))) name += text_[position_++];
        }
        if (name == "frac") {
            const std::string a = argument();
            const std::string b = argument();
            return "<mfrac>" + row(a) + row(b) + "</mfrac>";
        }
        if (name == "sqrt") return "<msqrt>" + row(argument()) + "</msqrt>";
        if (name == "left" || name == "right") {
            if (at_end()) return "";
            const char bracket = text_[position_++];
            return bracket == '(' ? kTallOpen : bracket == ')' ? kTallClose : tag("mo", std::string(1, bracket));
        }
        if (name == "cdot") return tag("mo", "\xC2\xB7");
        if (name == "pi") return tag("mi", "\xCF\x80");
        if (name == "to") return tag("mo", "\xE2\x86\x92");
        if (name == "ne") return tag("mo", "\xE2\x89\xA0");
        if (name == "infty") return tag("mi", "\xE2\x88\x9E");
        if (name == "quad") return "<mspace width=\"1em\"></mspace>";
        if (name == "," || name == ";") return "<mspace width=\"0.25em\"></mspace>";
        static const char* const kFunctions[] = {"sin", "cos", "tan", "ln", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh"};
        for (const char* f : kFunctions)
            if (name == f) return tag("mi", name);
        return tag("mtext", "\\" + name);
    }

    std::string_view text_;
    std::size_t position_ = 0;
};

}  // namespace

std::string math_fenced(const std::string& elements) { return fenced(elements); }

std::string mathml_elements(const Expr& e) { return row(MathPrinter().print(e, 0)); }

std::string math_element(const std::string& elements, std::string_view alternative_text) {
    return "<math alttext=\"" + escape_html(alternative_text) + "\">" + elements + "</math>";
}

std::string to_mathml(const Expr& e) { return math_element(mathml_elements(e), to_text(e)); }

std::string tex_elements(std::string_view tex) { return row(TexReader(tex).all()); }

std::string tex_to_mathml(std::string_view tex) { return math_element(tex_elements(tex), tex); }

}  // namespace calc
