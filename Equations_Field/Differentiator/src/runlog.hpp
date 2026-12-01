// The HTML log of a run: the input, every derivative and simplification rule that was applied with
// the formulas before and after it, the Taylor coefficients and the tangent, as one self-contained
// page (inline style sheet, MathML for the formulas, pictures embedded as data: URIs, no scripts
// and no network use).

#pragma once

#include <cstddef>
#include <string>
#include <vector>

#include "analysis.hpp"
#include "graphviz.hpp"
#include "parser.hpp"

namespace calc {

// An entry is shown when its level is at least the threshold (-I<n>): 0 shows everything, 5 only errors.
enum class LogLevel {
    Trace = 0,     // every rule at every node, including the trivial ones; trees of the intermediate results
    Rule = 1,      // each derivative and simplification rule with its formulas; tree pictures
    Stage = 2,     // one block per stage: sizes, times and the resulting formula
    Info = 3,      // the input, the settings and the final results
    Warning = 4,   // omitted orders, missing programs, points outside the domain
    Error = 5,     // failures
};

constexpr int kMaxLogThreshold = 5;

struct RunSettings {
    int derivative_order = 2;
    int series_order = 5;
    double point = 0;
};

class RunLog : public Observer {
public:
    // `pictures` may be null (no tree pictures).
    RunLog(int threshold, TreePictures* pictures);

    // The input as typed and parsed; call before analyse().
    void start(const std::string& text, const Expr& parsed, const RunSettings& settings);
    // The input could not be parsed.
    void parse_failed(const std::string& text, const ParseError& error);
    // A line for the list of notes at the top of the page.
    void note(LogLevel level, const std::string& text);

    // The page.
    std::string html() const;

    // Observer
    bool wants_rewrites() const override { return threshold_ <= static_cast<int>(LogLevel::Rule); }
    void rewrite(const Rewrite& step) override;
    void series_expanded(const Expr& e, const std::vector<double>& coefficients) override;
    void input_simplified(const Expr& input, const Expr& simplified, double milliseconds) override;
    void derivative_done(int order, const Expr& source, const Expr& raw, const Expr& simplified, double milliseconds) override;
    void derivatives_omitted(int first_order, const std::string& reason) override;
    void taylor_done(const std::vector<double>& coefficients, double point, double milliseconds) override;
    void tangent_done(const Analysis& analysis) override;

    static constexpr std::size_t kMaxRewritesPerStage = 2000;
    static constexpr std::size_t kMaxFormulaNodes = 600;
    static constexpr std::size_t kMaxPageBytes = 16u << 20;

private:
    struct Section {
        std::string id, title, body;
    };

    bool shown(LogLevel level) const { return static_cast<int>(level) >= threshold_; }
    Section& open_section(const std::string& id, const std::string& title);
    std::string formula(const Expr& e) const;
    std::string tree_block(const Expr& e, const std::string& caption);
    std::string rewrite_block(const std::vector<Rewrite>& steps, bool derive);
    bool room() const { return bytes_ < kMaxPageBytes; }

    int threshold_;
    TreePictures* pictures_;
    std::vector<Section> sections_;
    std::vector<std::pair<LogLevel, std::string>> notes_;
    std::vector<Rewrite> derive_steps_, simplify_steps_;       // since the last stage event
    std::size_t dropped_ = 0;                                  // rewrites past the per-stage limit
    std::vector<std::pair<Expr, std::vector<double>>> series_steps_;
    bool truncated_ = false;
    std::size_t bytes_ = 0;
    bool picture_note_ = false;
};

}  // namespace calc
