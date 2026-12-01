// The node pool: interning, cached sizes, the node budget, and that shared sub-trees keep the
// calculus from blowing up.

#include <cmath>
#include <string>

#include "calculus.hpp"
#include "check.hpp"
#include "limits.hpp"
#include "parser.hpp"
#include "printer.hpp"
#include "stack.hpp"

using namespace calc;

namespace {

Expr read(const char* text) { return parse(text).expression; }

// s_0 = x, s_k = s_{k-1} * s_{k-1} + 1: a graph of 2k + 1 nodes standing for a tree of 2^k leaves.
Expr squares(int k) {
    Expr s = variable('x');
    for (int i = 0; i < k; ++i) s = add(multiply(s, s), number(1));
    return s;
}

}  // namespace

int main() {
    // Interning: the same structure is the same node
    CHECK(add(variable('x'), number(1)) == add(variable('x'), number(1)), "equal trees are one node");
    CHECK(!(add(variable('x'), number(1)) == add(number(1), variable('x'))), "operand order matters");
    CHECK(read("sin(x)+2*x") == read("sin( x ) + 2 * x"), "parsing the same formula twice gives one tree");
    CHECK(number(*Number::rational(1, 2)) != real(0.5), "the exact 1/2 and the double 0.5 are different nodes");
    CHECK(real(0.0) != real(-0.0), "0.0 and -0.0 are different inexact numbers");
    CHECK(constant(Constant::E) != variable('e'), "Euler's number and the letter e differ");
    CHECK(call(Function::Sin, variable('x')) != call(Function::Cos, variable('x')), "functions differ");
    CHECK(same(read("x^2"), read("x^2")) && !same(read("x^2"), read("x^3")), "same() compares structure");
    CHECK(!Expr() && Expr() == Expr(), "a default Expr is null");

    // Cached properties
    const Expr f = read("(x + y) * sin(x)");
    CHECK(node_count(f) == 6, "node_count of (x+y)*sin(x) = %zu (expected 6)", node_count(f));
    CHECK(f->depth == 3, "depth %u (expected 3)", f->depth);
    CHECK(depends_on(f, 'x') && depends_on(f, 'y') && !depends_on(f, 'z'), "depends_on reads the letters");
    CHECK(!depends_on(f, '#') && !depends_on(f, 'A'), "characters other than a-z are never variables");
    CHECK(node_count(Expr()) == 0, "a null tree has no nodes");

    // Sharing
    const Expr s = squares(40);
    CHECK(distinct_nodes(s) == 82, "squares(40) stores %zu nodes (expected 82)", distinct_nodes(s));
    CHECK(node_count(s) > (std::size_t{1} << 40), "its tree has more than 2^40 nodes (%zu)", node_count(s));
    CHECK(node_count(squares(70)) == (std::size_t{1} << 60), "node_count saturates instead of overflowing");

    // Derivative and simplification of a graph that would be 2^40 nodes as a tree: linear in the graph
    const std::size_t before = pool_size();
    const Expr d = simplify(derivative(s));
    const std::size_t created = pool_size() - before;
    CHECK(created < 5000, "derivative + simplification of squares(40) created %zu nodes (expected a few hundred)", created);
    CHECK(distinct_nodes(d) < 1000, "its derivative has %zu distinct nodes", distinct_nodes(d));
    const Expr d_small = simplify(derivative(squares(6)));
    CHECK(std::fabs(evaluate(d_small, 1.01) - ((evaluate(squares(6), 1.01 + 1e-7) - evaluate(squares(6), 1.01 - 1e-7)) / 2e-7)) < 1e-2 * std::fabs(evaluate(d_small, 1.01)),
          "the derivative of squares(6) agrees with a difference quotient");

    // The budget
    bool thrown = false;
    {
        const Budget budget(10);
        try {
            for (int i = 0; i < 100; ++i) (void)add(number(i + 1000), variable('x'));
        } catch (const LimitExceeded&) {
            thrown = true;
        }
    }
    CHECK(thrown, "a budget of 10 nodes stops the eleventh new node");
    bool reused = true;
    {
        const Budget budget(0);
        try {
            (void)add(number(1000), variable('x'));   // exists from the loop above
        } catch (const LimitExceeded&) {
            reused = false;
        }
    }
    CHECK(reused, "nodes that exist already cost nothing");
    bool free_again = true;
    try {
        (void)add(number(5000), variable('x'));
    } catch (const LimitExceeded&) {
        free_again = false;
    }
    CHECK(free_again, "the budget ends with its scope");

    // A budget turns a runaway computation into an exception: the sum of 400 different powers,
    // differentiated 6 times, creates far more than 500 nodes
    bool runaway = false;
    {
        const Budget budget(500);
        try {
            std::string text = "x";
            for (int i = 2; i <= 400; ++i) text += "+x^" + std::to_string(i);
            (void)nth_derivative(read(text.c_str()), 6);
        } catch (const LimitExceeded&) {
            runaway = true;
        }
    }
    CHECK(runaway, "nth_derivative of a long sum stops at a small budget");

    // Printers on a deep tree: the parser allows chains up to limits::kMaxTreeDepth
    std::string chain = "x";
    for (int i = 1; i < limits::kMaxTreeDepth - 10; ++i) chain += "+x";
    const ParseResult deep = parse(chain);
    CHECK(deep.ok(), "a chain of %d terms is accepted", limits::kMaxTreeDepth - 10);
    if (deep.ok()) {
        std::string text, tex, simple, slope;
        run_with_large_stack([&] {                        // the program does its work on such a stack
            text = to_text(deep.expression);
            tex = to_tex(deep.expression);
            simple = to_text(simplify(deep.expression));
            slope = to_text(simplify(derivative(deep.expression)));
        });
        const std::string terms = std::to_string(limits::kMaxTreeDepth - 10);
        CHECK(text.size() > 1500 && tex.size() > 1500 && simple == terms + "*x" && slope == terms,
              "printing, simplifying and differentiating the longest chain works (x+x+... = %s)", simple.c_str());
    }
    bool rethrown = false;
    try {
        run_with_large_stack([] { throw LimitExceeded(); });
    } catch (const LimitExceeded&) {
        rethrown = true;
    }
    CHECK(rethrown, "an exception of the task is rethrown to the caller");

    return check::finish();
}
