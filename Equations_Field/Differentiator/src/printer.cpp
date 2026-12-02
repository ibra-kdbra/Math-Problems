#include "printer.hpp"

#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <functional>

#include "precedence.hpp"

namespace calc {

namespace detail {

bool uses_exponent(double v) {
    char buffer[64];
    std::snprintf(buffer, sizeof buffer, "%.15g", v);
    return std::string(buffer).find('e') != std::string::npos;
}

}  // namespace detail

namespace {

using namespace detail;

std::string plain_decimal(double v, int digits) {
    char buffer[64];
    std::snprintf(buffer, sizeof buffer, "%.*g", digits, v);
    return buffer;
}

std::string_view tex_function(Function f) {
    switch (f) {
        case Function::Sin: return "\\sin";
        case Function::Cos: return "\\cos";
        case Function::Tan: return "\\tan";
        case Function::Asin: return "\\arcsin";
        case Function::Acos: return "\\arccos";
        case Function::Atan: return "\\arctan";
        case Function::Sinh: return "\\sinh";
        case Function::Cosh: return "\\cosh";
        case Function::Tanh: return "\\tanh";
        case Function::Ln: return "\\ln";
        default: return "";
    }
}

class Printer {
public:
    explicit Printer(bool tex) : tex_(tex) {}

    std::string print(const Expr& e, int need) {
        std::string body = bare(e);
        if (level(e, tex_) < need) return "(" + body + ")";
        return body;
    }

private:
    std::string bare(const Expr& e) {
        switch (e->kind) {
            case Kind::Number: return tex_ ? number_tex(e->number) : number_text(e->number);
            case Kind::Constant: return e->constant == Constant::Pi ? (tex_ ? "\\pi" : "pi") : "e";
            case Kind::Variable: return std::string(1, e->name);
            case Kind::Negate: return "-" + print(e->left, kProduct);
            case Kind::Add: return sum(e);
            case Kind::Subtract: return print(e->left, kSum) + "-" + print(e->right, kProduct);
            case Kind::Multiply: return product(e);
            case Kind::Divide:
                if (tex_) return "\\frac{" + print(e->left, 0) + "}{" + print(e->right, 0) + "}";
                return print(e->left, kProduct) + "/" + print(e->right, kPower);
            case Kind::Power: return power(e);
            case Kind::Function: return function(e);
        }
        return "?";
    }

    std::string sum(const Expr& e) {
        const std::string left = print(e->left, kSum);
        const Expr& right = e->right;
        if (right->kind == Kind::Negate) return left + "-" + print(right->left, kProduct);
        if (is_negative_number(right)) return left + "-" + print(number(-right->number), kProduct);
        const bool flat = (right->kind == Kind::Add || right->kind == Kind::Subtract) && !starts_with_minus(right);
        return left + "+" + print(right, flat ? kSum : kSign);
    }

    std::string product(const Expr& e) {
        const std::string left = print(e->left, kProduct);
        const std::string right = print(e->right, kProduct);
        if (!tex_) return left + "*" + right;
        const char first = right.front();
        const bool digit_next = std::isdigit(static_cast<unsigned char>(first)) || first == '.';
        const bool after_digit = std::isdigit(static_cast<unsigned char>(left.back())) && first == 'e';
        const bool after_command = left.size() >= 3 && left.compare(left.size() - 3, 3, "\\pi") == 0 &&
                                   std::isalpha(static_cast<unsigned char>(first));
        if (digit_next || after_digit)   // a space after \cdot only before a letter
            return left + (std::isalpha(static_cast<unsigned char>(first)) ? "\\cdot " : "\\cdot") + right;
        if (after_command) return left + " " + right;
        return left + right;
    }

    std::string power(const Expr& e) {
        const Expr& base = e->left;
        const bool simple_base = base->kind == Kind::Variable || base->kind == Kind::Constant ||
                                 (!tex_ && base->kind == Kind::Function) ||
                                 (base->kind == Kind::Number && !base->number.is_negative() &&
                                  (!base->number.exact() || base->number.is_integer()) && level(base, tex_) == kAtom);
        const std::string shown = simple_base ? bare(base) : "(" + bare(base) + ")";
        if (tex_) return shown + "^{" + print(e->right, 0) + "}";
        return shown + "^" + print(e->right, kPower);
    }

    std::string function(const Expr& e) {
        if (!tex_) return std::string(function_name(e->function)) + "(" + print(e->left, 0) + ")";
        if (e->function == Function::Exp) return "e^{" + print(e->left, 0) + "}";
        if (e->function == Function::Sqrt) return "\\sqrt{" + print(e->left, 0) + "}";
        return std::string(tex_function(e->function)) + "(" + print(e->left, 0) + ")";
    }

    bool tex_;
};

}  // namespace

std::string number_tex(const Number& n) {
    const double v = n.value();
    if (n.exact()) {
        if (n.denominator() == 1) return std::to_string(n.numerator());
        const auto p = n.numerator() < 0 ? -n.numerator() : n.numerator();
        return std::string(n.is_negative() ? "-" : "") + "\\frac{" + std::to_string(p) + "}{" + std::to_string(n.denominator()) + "}";
    }
    if (std::isnan(v)) return "\\mathrm{NaN}";
    if (std::isinf(v)) return v < 0 ? "-\\infty" : "\\infty";
    std::string text = plain_decimal(v, 15);
    const auto e = text.find('e');
    if (e == std::string::npos) return text;
    const int exponent = std::atoi(text.c_str() + e + 1);
    return text.substr(0, e) + "\\cdot10^{" + std::to_string(exponent) + "}";
}

std::string number_text(const Number& n) {
    if (n.exact()) {
        if (n.denominator() == 1) return std::to_string(n.numerator());
        return "(" + std::to_string(n.numerator()) + "/" + std::to_string(n.denominator()) + ")";
    }
    // the shortest of %.15g, %.16g and %.17g that reads back as the same double
    for (int digits = 15; digits < 17; ++digits) {
        const std::string text = plain_decimal(n.value(), digits);
        if (std::strtod(text.c_str(), nullptr) == n.value()) return text;
    }
    return plain_decimal(n.value(), 17);
}

std::string derivative_tex(int order) {
    if (order == 1) return "f'(x)";
    if (order == 2) return "f''(x)";
    if (order == 3) return "f'''(x)";
    return "f^{(" + std::to_string(order) + ")}(x)";
}

std::string to_tex(const Expr& e) { return Printer(true).print(e, 0); }

std::string to_text(const Expr& e) { return Printer(false).print(e, 0); }

std::string to_dot(const Expr& e) {
    std::string out =
        "digraph expression {\n"
        "  graph [ordering=out, nodesep=0.25, ranksep=0.35];\n"
        "  node [shape=box, style=\"rounded,filled\", fillcolor=\"#e9ecef\", color=\"#495057\", fontname=\"Helvetica\"];\n"
        "  edge [color=\"#868e96\", arrowsize=0.6];\n";
    int next = 0;
    std::function<int(const Expr&)> visit = [&](const Expr& node) -> int {
        const int id = next++;
        std::string label;
        const char* style = "";
        switch (node->kind) {
            case Kind::Number: label = number_text(node->number); style = "shape=ellipse, fillcolor=\"#f1f3f5\""; break;
            case Kind::Constant:
                label = node->constant == Constant::Pi ? "pi" : "e";
                style = "shape=ellipse, fillcolor=\"#fff3bf\"";
                break;
            case Kind::Variable: label = std::string(1, node->name); style = "shape=ellipse, fillcolor=\"#d0ebff\""; break;
            case Kind::Negate: label = "neg"; break;
            case Kind::Add: label = "+"; break;
            case Kind::Subtract: label = "-"; break;
            case Kind::Multiply: label = "*"; break;
            case Kind::Divide: label = "/"; break;
            case Kind::Power: label = "^"; break;
            case Kind::Function: label = std::string(function_name(node->function)); style = "fillcolor=\"#d3f9d8\""; break;
        }
        out += "  n" + std::to_string(id) + " [label=\"" + label + "\"" + (*style != '\0' ? ", " : "") + style + "];\n";
        for (const Expr* child : {&node->left, &node->right}) {
            if (!*child) continue;
            const int child_id = visit(*child);
            out += "  n" + std::to_string(id) + " -> n" + std::to_string(child_id) + ";\n";
        }
        return id;
    };
    visit(e);
    return out + "}\n";
}

}  // namespace calc
