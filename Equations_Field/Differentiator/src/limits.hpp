// Limits that keep the program's time and memory bounded, and the budget that enforces them while
// expressions are built.

#pragma once

#include <cstddef>
#include <stdexcept>

namespace calc {

namespace limits {

inline constexpr std::size_t kMaxInputChars = 100'000;      // an expression given with -e or in a file
inline constexpr std::size_t kMaxFileBytes = 1 << 20;       // an input file (comments included)
inline constexpr int kMaxTreeDepth = 1000;                  // depth of a parsed expression tree
inline constexpr int kMaxNesting = 500;                     // nested brackets / unary operators
inline constexpr std::size_t kMaxNodesPerStage = 1'500'000; // new tree nodes one derivative order may create
inline constexpr std::size_t kMaxPrintedNodes = 4000;       // longer derivatives are left out of the article

}  // namespace limits

// Thrown when a computation would create more nodes than its Budget allows.
class LimitExceeded : public std::runtime_error {
public:
    LimitExceeded() : std::runtime_error("the expression grew beyond the size limit") {}
};

// While a Budget lives on a thread, creating more than `max_new_nodes` new expression nodes on
// that thread throws LimitExceeded. Budgets nest: the innermost one counts.
class Budget {
public:
    explicit Budget(std::size_t max_new_nodes);
    ~Budget();
    Budget(const Budget&) = delete;
    Budget& operator=(const Budget&) = delete;

    // Called by the node factory for every node it creates.
    static void charge();

private:
    std::size_t remaining_;
    Budget* outer_;
};

}  // namespace calc
