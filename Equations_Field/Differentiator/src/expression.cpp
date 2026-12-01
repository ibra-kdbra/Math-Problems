#include "expression.hpp"

#include <atomic>
#include <bit>
#include <cmath>
#include <deque>
#include <limits>
#include <mutex>
#include <numbers>
#include <unordered_set>
#include <vector>

#include "limits.hpp"

namespace calc {

// ---------------------------------------------------------------------------------------------
// Budget
// ---------------------------------------------------------------------------------------------

namespace {
thread_local Budget* current_budget = nullptr;
}  // namespace

Budget::Budget(std::size_t max_new_nodes) : remaining_(max_new_nodes), outer_(current_budget) { current_budget = this; }

Budget::~Budget() { current_budget = outer_; }

void Budget::charge() {
    if (current_budget == nullptr) return;
    if (current_budget->remaining_ == 0) throw LimitExceeded();
    --current_budget->remaining_;
}

// ---------------------------------------------------------------------------------------------
// The node pool
// ---------------------------------------------------------------------------------------------

namespace {

constexpr double kNaN = std::numeric_limits<double>::quiet_NaN();
constexpr std::uint64_t kSizeCap = std::uint64_t{1} << 60;

constexpr std::array<std::string_view, 12> kFunctionNames = {"sin",  "cos",  "tan",  "asin", "acos", "atan",
                                                             "sinh", "cosh", "tanh", "exp",  "ln",   "sqrt"};

std::uint64_t mix(std::uint64_t h, std::uint64_t value) {
    h ^= value + 0x9e3779b97f4a7c15ULL + (h << 6) + (h >> 2);
    h *= 0xff51afd7ed558ccdULL;
    return h ^ (h >> 33);
}

bool same_number(const Number& a, const Number& b) {
    if (a.exact() != b.exact()) return false;
    if (a.exact()) return a.numerator() == b.numerator() && a.denominator() == b.denominator();
    return std::bit_cast<std::uint64_t>(a.value()) == std::bit_cast<std::uint64_t>(b.value());
}

struct NodeHash {
    std::size_t operator()(const Node* n) const noexcept { return static_cast<std::size_t>(n->hash); }
};

struct NodeEqual {
    bool operator()(const Node* a, const Node* b) const noexcept {
        if (a->kind != b->kind || a->left != b->left || a->right != b->right) return false;
        switch (a->kind) {
            case Kind::Number: return same_number(a->number, b->number);
            case Kind::Constant: return a->constant == b->constant;
            case Kind::Variable: return a->name == b->name;
            case Kind::Function: return a->function == b->function;
            default: return true;
        }
    }
};

class Pool {
public:
    Expr intern(Node node) {
        finish(node);
        const std::lock_guard<std::mutex> lock(mutex_);
        const auto found = index_.find(&node);
        if (found != index_.end()) return Expr(*found);
        Budget::charge();
        nodes_.push_back(std::move(node));
        const Node* stored = &nodes_.back();
        index_.insert(stored);
        return Expr(stored);
    }

    std::size_t size() const {
        const std::lock_guard<std::mutex> lock(mutex_);
        return nodes_.size();
    }

    void clear() {
        const std::lock_guard<std::mutex> lock(mutex_);
        index_.clear();
        nodes_.clear();
        generation_.fetch_add(1, std::memory_order_release);
    }

    std::uint64_t generation() const { return generation_.load(std::memory_order_acquire); }

private:
    // Fills in the cached fields from the payload and the operands.
    static void finish(Node& n) {
        std::uint64_t h = mix(0, static_cast<std::uint64_t>(n.kind));
        n.size = 1;
        n.depth = 1;
        n.letters = 0;
        switch (n.kind) {
            case Kind::Number:
                h = n.number.exact() ? mix(mix(mix(h, 1), static_cast<std::uint64_t>(n.number.numerator())),
                                           static_cast<std::uint64_t>(n.number.denominator()))
                                     : mix(mix(h, 2), std::bit_cast<std::uint64_t>(n.number.value()));
                break;
            case Kind::Constant: h = mix(h, static_cast<std::uint64_t>(n.constant)); break;
            case Kind::Variable:
                h = mix(h, static_cast<unsigned char>(n.name));
                if (n.name >= 'a' && n.name <= 'z') n.letters = std::uint32_t{1} << (n.name - 'a');
                break;
            case Kind::Function: h = mix(h, static_cast<std::uint64_t>(n.function)); break;
            default: break;
        }
        for (const Expr& child : {n.left, n.right}) {
            if (!child) continue;
            h = mix(h, child->hash);
            n.size = std::min(kSizeCap, n.size + child->size);
            n.depth = std::max(n.depth, child->depth + 1);
            n.letters |= child->letters;
        }
        n.hash = h;
    }

    mutable std::mutex mutex_;
    std::atomic<std::uint64_t> generation_{0};
    std::deque<Node> nodes_;                                      // stable addresses
    std::unordered_set<const Node*, NodeHash, NodeEqual> index_;
};

Pool& pool() {
    static Pool* const instance = new Pool;   // never destroyed: handles stay valid during exit
    return *instance;
}

Expr make(Node node) { return pool().intern(std::move(node)); }

Expr binary(Kind kind, Expr a, Expr b) {
    Node node;
    node.kind = kind;
    node.left = a;
    node.right = b;
    return make(std::move(node));
}

double apply(Function f, double u) {
    switch (f) {
        case Function::Sin: return std::sin(u);
        case Function::Cos: return std::cos(u);
        case Function::Tan: return std::tan(u);
        case Function::Asin: return std::asin(u);
        case Function::Acos: return std::acos(u);
        case Function::Atan: return std::atan(u);
        case Function::Sinh: return std::sinh(u);
        case Function::Cosh: return std::cosh(u);
        case Function::Tanh: return std::tanh(u);
        case Function::Exp: return std::exp(u);
        case Function::Ln: return u < 0 ? kNaN : std::log(u);
        case Function::Sqrt: return u < 0 ? kNaN : std::sqrt(u);
    }
    return kNaN;
}

}  // namespace

std::size_t pool_size() { return pool().size(); }

void release_all_nodes() { pool().clear(); }

std::uint64_t pool_generation() { return pool().generation(); }

std::string_view function_name(Function f) { return kFunctionNames[static_cast<std::size_t>(f)]; }

std::optional<Function> function_by_name(std::string_view name) {
    for (Function f : kAllFunctions)
        if (function_name(f) == name) return f;
    return std::nullopt;
}

Expr number(const Number& value) {
    Node node;
    node.kind = Kind::Number;
    node.number = value;
    return make(std::move(node));
}

Expr number(std::int64_t value) { return number(Number::integer(value)); }

Expr real(double value) { return number(Number(value)); }

Expr constant(Constant c) {
    Node node;
    node.kind = Kind::Constant;
    node.constant = c;
    return make(std::move(node));
}

Expr variable(char name) {
    Node node;
    node.kind = Kind::Variable;
    node.name = name;
    return make(std::move(node));
}

Expr negate(Expr operand) {
    Node node;
    node.kind = Kind::Negate;
    node.left = operand;
    return make(std::move(node));
}

Expr add(Expr a, Expr b) { return binary(Kind::Add, a, b); }
Expr subtract(Expr a, Expr b) { return binary(Kind::Subtract, a, b); }
Expr multiply(Expr a, Expr b) { return binary(Kind::Multiply, a, b); }
Expr divide(Expr a, Expr b) { return binary(Kind::Divide, a, b); }
Expr power(Expr base, Expr exponent) { return binary(Kind::Power, base, exponent); }

Expr call(Function f, Expr argument) {
    Node node;
    node.kind = Kind::Function;
    node.function = f;
    node.left = argument;
    return make(std::move(node));
}

double Bindings::get(char letter) const {
    return letter >= 'a' && letter <= 'z' ? values[static_cast<std::size_t>(letter - 'a')] : 0.0;
}

void Bindings::set(char letter, double value) {
    if (letter >= 'a' && letter <= 'z') values[static_cast<std::size_t>(letter - 'a')] = value;
}

double evaluate(const Expr& e, double x, const Bindings& bindings, char variable) {
    switch (e->kind) {
        case Kind::Number: return e->number.value();
        case Kind::Constant: return e->constant == Constant::Pi ? std::numbers::pi : std::numbers::e;
        case Kind::Variable: return e->name == variable ? x : bindings.get(e->name);
        case Kind::Negate: return -evaluate(e->left, x, bindings, variable);
        case Kind::Function: return apply(e->function, evaluate(e->left, x, bindings, variable));
        default: break;
    }
    const double a = evaluate(e->left, x, bindings, variable);
    const double b = evaluate(e->right, x, bindings, variable);
    switch (e->kind) {
        case Kind::Add: return a + b;
        case Kind::Subtract: return a - b;
        case Kind::Multiply: return a * b;
        case Kind::Divide: return a / b;
        case Kind::Power: return std::pow(a, b);
        default: return kNaN;
    }
}

bool depends_on(const Expr& e, char variable) {
    if (variable < 'a' || variable > 'z') return false;
    return (e->letters >> (variable - 'a') & 1U) != 0;
}

bool same(const Expr& a, const Expr& b) { return a == b; }

std::size_t node_count(const Expr& e) {
    if (!e) return 0;
    return static_cast<std::size_t>(std::min<std::uint64_t>(e->size, std::numeric_limits<std::size_t>::max()));
}

std::size_t distinct_nodes(const Expr& e) {
    std::unordered_set<const Node*> seen;
    std::vector<const Node*> pending;
    if (e) pending.push_back(e.get());
    while (!pending.empty()) {
        const Node* n = pending.back();
        pending.pop_back();
        if (!seen.insert(n).second) continue;
        if (n->left) pending.push_back(n->left.get());
        if (n->right) pending.push_back(n->right.get());
    }
    return seen.size();
}

bool is_number(const Expr& e, std::int64_t value) { return e->kind == Kind::Number && e->number.is(value); }

}  // namespace calc
