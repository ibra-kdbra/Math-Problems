#include "runlog.hpp"

#include <algorithm>
#include <cmath>
#include <cstdio>

#include "mathml.hpp"
#include "printer.hpp"

namespace calc {

namespace {

const char* const kLevelNames[] = {"trace", "rules", "stages", "info", "warnings", "errors"};

const char* const kStyle = R"CSS(
:root{color-scheme:light dark;--bg:#fbfbfa;--fg:#1d2024;--muted:#566070;--card:#fff;--line:#d5dae1;--code:#eef0f3;
--derive:#1c63d5;--simplify:#2b8a3e;--warn:#9a5200;--err:#c92a2a;--note:#e8f0fe}
@media (prefers-color-scheme:dark){:root{--bg:#14171a;--fg:#e6e8eb;--muted:#a3adba;--card:#1c2025;--line:#363c44;--code:#242a31;
--derive:#7ab0ff;--simplify:#6fcf86;--warn:#ffb454;--err:#ff8787;--note:#1d2a40}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header,nav,main,footer{max-width:62rem;margin:0 auto;padding:0 1rem}
header{padding-top:1.5rem}h1{margin:0 0 .25rem;font-size:1.7rem}h2{margin:2rem 0 .5rem;font-size:1.3rem;border-bottom:1px solid var(--line);padding-bottom:.25rem}
.sub,figcaption,.meta,footer{color:var(--muted);font-size:.9rem}
nav ol{margin:.5rem 0 0;padding-left:1.2rem;columns:2 16rem}nav a{color:var(--derive)}
code,pre{font:.9rem/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:var(--code);border-radius:4px}
code{padding:.1rem .3rem;overflow-wrap:anywhere}pre{padding:.6rem;overflow-x:auto}
.formula{overflow-x:auto;padding:.4rem .2rem;margin:.3rem 0}.formula:focus{outline:2px solid var(--derive)}
math{font-size:1.15em}
.step{background:var(--card);border:1px solid var(--line);border-left:4px solid var(--derive);border-radius:4px;padding:.35rem .7rem;margin:.35rem 0 .35rem calc(min(var(--d,0),8)*1rem)}
.step.simplify{border-left-color:var(--simplify)}.step.trivial{opacity:.75}
.head{display:flex;flex-wrap:wrap;gap:.3rem .7rem;align-items:center}
.badge{display:inline-block;font-size:.8rem;font-weight:600;padding:.05rem .5rem;border-radius:999px;border:1px solid currentColor;color:var(--derive);white-space:nowrap}
.simplify .badge{color:var(--simplify)}
.rw{display:flex;flex-wrap:wrap;gap:.2rem .6rem;align-items:center;overflow-x:auto}
.parts{color:var(--muted);font-size:.9rem;display:flex;flex-wrap:wrap;gap:.2rem 1rem}
.elided{font-style:italic;color:var(--muted)}
details>summary{cursor:pointer;font-weight:600;margin:.4rem 0}
figure{margin:.5rem 0}figure img{max-width:100%;height:auto;background:#f8f9fa;border:1px solid var(--line);border-radius:4px}
.tree,.tree ul{list-style:none;margin:0;padding-left:1.1rem;border-left:1px solid var(--line)}.tree{border:0;padding:0}
.tree span{font:.85rem ui-monospace,monospace;background:var(--code);border-radius:3px;padding:0 .3rem}
table{border-collapse:collapse;max-width:100%;display:block;overflow-x:auto}th,td{border:1px solid var(--line);padding:.25rem .6rem;text-align:left}th{background:var(--code)}
.notes{background:var(--note);border:1px solid var(--line);border-radius:6px;padding:.4rem 1rem;margin:1rem 0}.notes li.warning{color:var(--warn)}.notes li.error{color:var(--err);font-weight:600}
.notes ul{margin:.2rem 0;padding-left:1.2rem}
@media (max-width:30rem){.step{margin-left:calc(min(var(--d,0),4)*.5rem)}h1{font-size:1.4rem}}
@media print{details{display:block}body{background:#fff;color:#000}}
)CSS";

std::string milliseconds_text(double ms) {
    char buffer[32];
    std::snprintf(buffer, sizeof buffer, ms < 10 ? "%.2f ms" : "%.0f ms", ms);
    return buffer;
}

std::string size_text(const Expr& e) {
    return std::to_string(node_count(e)) + " nodes (" + std::to_string(distinct_nodes(e)) + " distinct)";
}

std::string number_math(double v) { return mathml_elements(number(readable(v))); }

std::string text_tree(const Expr& e) {
    std::string label;
    switch (e->kind) {
        case Kind::Number: label = number_text(e->number); break;
        case Kind::Constant: label = e->constant == Constant::Pi ? "pi" : "e"; break;
        case Kind::Variable: label = std::string(1, e->name); break;
        case Kind::Negate: label = "neg"; break;
        case Kind::Add: label = "+"; break;
        case Kind::Subtract: label = "-"; break;
        case Kind::Multiply: label = "*"; break;
        case Kind::Divide: label = "/"; break;
        case Kind::Power: label = "^"; break;
        case Kind::Function: label = std::string(function_name(e->function)); break;
    }
    std::string out = "<li><span>" + escape_html(label) + "</span>";
    if (e->left) {
        out += "<ul>" + text_tree(e->left);
        if (e->right) out += text_tree(e->right);
        out += "</ul>";
    }
    return out + "</li>";
}

}  // namespace

RunLog::RunLog(int threshold, TreePictures* pictures)
    : threshold_(std::clamp(threshold, 0, kMaxLogThreshold)), pictures_(pictures) {}

RunLog::Section& RunLog::open_section(const std::string& id, const std::string& title) {
    sections_.push_back({id, title, {}});
    return sections_.back();
}

std::string RunLog::formula(const Expr& e) const {
    if (node_count(e) > kMaxFormulaNodes)
        return "<span class=\"elided\">an expression of " + std::to_string(node_count(e)) + " nodes, too large to typeset here</span>";
    return to_mathml(e);
}

std::string RunLog::tree_block(const Expr& e, const std::string& caption) {
    if (!shown(LogLevel::Rule)) return {};
    if (pictures_ != nullptr && pictures_->available()) {
        if (const auto picture = pictures_->draw(e)) {
            std::string alt = to_text(e);
            if (alt.size() > 200) alt.replace(200, std::string::npos, "...");
            return "<figure><img src=\"" + picture->data_uri + "\" alt=\"Expression tree of " + escape_html(alt) +
                   "\" loading=\"lazy\"><figcaption>" + escape_html(caption) + " &middot; " + escape_html(picture->file) +
                   "</figcaption></figure>\n";
        }
        if (node_count(e) > pictures_->max_nodes()) return {};
    }
    if (pictures_ != nullptr && !picture_note_ && !pictures_->problem().empty()) {
        picture_note_ = true;
        note(LogLevel::Warning, pictures_->problem());
    }
    if (node_count(e) > 150) return {};
    return "<details><summary>" + escape_html(caption) + " (text)</summary><ul class=\"tree\">" + text_tree(e) + "</ul></details>\n";
}

void RunLog::note(LogLevel level, const std::string& text) {
    if (shown(level)) notes_.emplace_back(level, text);
}

void RunLog::start(const std::string& text, const Expr& parsed, const RunSettings& settings) {
    if (pictures_ != nullptr) pictures_->available();       // look for dot now, so the note comes first
    Section& s = open_section("input", "Input");
    if (shown(LogLevel::Info)) {
        s.body += "<p>The input is <code>" + escape_html(text) + "</code>, read as</p>\n<div class=\"formula\" tabindex=\"0\">" +
                  math_element(tex_elements("f(x) =") + (node_count(parsed) > kMaxFormulaNodes ? std::string("<mtext>&#8230;</mtext>") : mathml_elements(parsed)), "f(x) = " + to_text(parsed)) + "</div>\n";
        char point[40];
        std::snprintf(point, sizeof point, "%.12g", settings.point);
        s.body += "<ul><li>derivatives up to order " + std::to_string(settings.derivative_order) + "</li><li>Taylor expansion of order " +
                  std::to_string(settings.series_order) + " at <code>x = " + point + "</code></li><li>log threshold " +
                  std::to_string(threshold_) + " (" + kLevelNames[threshold_] + ")</li></ul>\n";
        s.body += "<p class=\"meta\">The expression tree has " + size_text(parsed) + ".</p>\n";
    }
    s.body += tree_block(parsed, "Expression tree of the input");
}

void RunLog::parse_failed(const std::string& text, const ParseError& error) {
    note(LogLevel::Error, error.message + " at column " + std::to_string(error.column) + ".");
    Section& s = open_section("input", "Input");
    if (shown(LogLevel::Error))
        s.body += "<p>The input could not be read: " + escape_html(error.message) + " at column " + std::to_string(error.column) +
                  ".</p>\n<pre>" + escape_html(text) + "\n" + std::string(error.column > 0 ? error.column - 1 : 0, ' ') + "^</pre>\n";
}

void RunLog::rewrite(const Rewrite& step) {
    if (step.trivial && !shown(LogLevel::Trace)) return;
    std::vector<Rewrite>& list = step.phase == Phase::Derive ? derive_steps_ : simplify_steps_;
    if (list.size() >= kMaxRewritesPerStage) {
        ++dropped_;
        return;
    }
    list.push_back(step);
}

void RunLog::series_expanded(const Expr& e, const std::vector<double>& coefficients) {
    if (!shown(LogLevel::Trace) || series_steps_.size() >= 400) return;
    series_steps_.emplace_back(e, coefficients);
}

std::string RunLog::rewrite_block(const std::vector<Rewrite>& steps, bool derive) {
    std::vector<const Rewrite*> order;
    for (const Rewrite& step : steps)
        if (!(step.trivial && !shown(LogLevel::Trace))) order.push_back(&step);
    if (derive)
        std::stable_sort(order.begin(), order.end(), [](const Rewrite* a, const Rewrite* b) { return a->sequence < b->sequence; });
    if (order.empty()) return {};
    std::string out = "<details open><summary>" + std::string(derive ? "Differentiation" : "Simplification") + ": " +
                      std::to_string(order.size()) + (order.size() == 1 ? " rule applied" : " rules applied") + "</summary>\n";
    for (const Rewrite* step : order) {
        if (!room()) {
            if (!truncated_) note(LogLevel::Warning, "The log reached its size limit of " + std::to_string(kMaxPageBytes >> 20) + " MB; further rules are not listed.");
            truncated_ = true;
            break;
        }
        std::string block = std::string("<div class=\"step ") + (derive ? "derive" : "simplify") + (step->trivial ? " trivial" : "") +
                            "\" style=\"--d:" + std::to_string(derive ? step->depth : 0) + "\">\n<div class=\"head\"><span class=\"badge\">";
        const RuleInfo info = rule_info(step->rule);
        block += escape_html(std::string(info.title)) + "</span>";
        for (const std::string_view other : step->also) block += "<span class=\"badge\">" + escape_html(std::string(rule_info(other).title)) + "</span>";
        if (!info.tex.empty() && step->also.empty() && (derive || shown(LogLevel::Trace))) block += tex_to_mathml(info.tex);
        block += "</div>\n<div class=\"rw\">";
        if (derive) {
            block += math_element(tex_elements("\\frac{d}{dx}") +
                                      math_fenced(node_count(step->before) > kMaxFormulaNodes ? "<mtext>&#8230;</mtext>" : mathml_elements(step->before)),
                                  "d/dx of " + to_text(step->before));
            block += "<span>=</span>" + formula(step->after);
        } else {
            block += formula(step->before) + "<span aria-label=\"becomes\">&rarr;</span>" + formula(step->after);
        }
        block += "</div>\n";
        if (derive && shown(LogLevel::Trace) && !step->parts.empty()) {
            block += "<div class=\"parts\">";
            for (const auto& [name, part] : step->parts)
                block += "<span>" + math_element(tex_elements(name) + "<mo>=</mo>" + (node_count(part) > kMaxFormulaNodes ? "<mtext>&#8230;</mtext>" : mathml_elements(part)),
                                                 std::string(name) + " = " + to_text(part)) + "</span>";
            block += "</div>\n";
        }
        block += "</div>\n";
        bytes_ += block.size();
        out += block;
    }
    return out + "</details>\n";
}

void RunLog::input_simplified(const Expr& input, const Expr& simplified, double milliseconds) {
    Section& s = open_section("simplify-input", "Simplifying the input");
    if (shown(LogLevel::Stage)) {
        if (input == simplified)
            s.body += "<p>The input is already in simplified form (" + milliseconds_text(milliseconds) + ").</p>\n";
        else
            s.body += "<p>" + size_text(input) + " become " + size_text(simplified) + " (" + milliseconds_text(milliseconds) + ").</p>\n";
    }
    const std::string block = rewrite_block(simplify_steps_, false);
    s.body += block;
    if (block.empty() && !(input == simplified) && shown(LogLevel::Stage))
        s.body += "<p>Only the order of the terms and factors changed (rules that change nothing but the order are listed at level 0).</p>\n";
    if (shown(LogLevel::Info) && !(input == simplified))
        s.body += "<div class=\"formula\" tabindex=\"0\">" + math_element(tex_elements("f(x) =") + mathml_elements(simplified), "f(x) = " + to_text(simplified)) + "</div>\n";
    if (!(input == simplified)) s.body += tree_block(simplified, "Expression tree after simplification");
    simplify_steps_.clear();
    derive_steps_.clear();
    dropped_ = 0;
}

void RunLog::derivative_done(int order, const Expr& source, const Expr& raw, const Expr& simplified, double milliseconds) {
    Section& s = open_section("derivative-" + std::to_string(order), "Derivative of order " + std::to_string(order));
    if (shown(LogLevel::Stage))
        s.body += "<p>The derivative of the " + std::string(order == 1 ? "simplified function" : "derivative of order " + std::to_string(order - 1)) + ", " +
                  size_text(source) + ", has " + size_text(raw) + " before simplification and " + size_text(simplified) + " after it (" +
                  milliseconds_text(milliseconds) + ").</p>\n";
    s.body += rewrite_block(derive_steps_, true);
    s.body += rewrite_block(simplify_steps_, false);
    if (dropped_ > 0 && shown(LogLevel::Rule)) {
        truncated_ = true;
        s.body += "<p class=\"meta\">" + std::to_string(dropped_) + " further rules of this stage are not listed (limit " +
                  std::to_string(kMaxRewritesPerStage) + " per list).</p>\n";
        note(LogLevel::Warning, "Order " + std::to_string(order) + ": some rules are not listed because the stage applied too many.");
    }
    if (shown(LogLevel::Info))
        s.body += "<div class=\"formula\" tabindex=\"0\">" +
                  (node_count(simplified) > kMaxFormulaNodes
                       ? "<span class=\"elided\">The derivative has " + std::to_string(node_count(simplified)) + " nodes, too large to typeset here.</span>"
                       : math_element(tex_elements(derivative_tex(order) + " =") + mathml_elements(simplified), derivative_tex(order) + " = " + to_text(simplified))) +
                  "</div>\n";
    if (shown(LogLevel::Trace)) s.body += tree_block(raw, "Expression tree of the derivative before simplification");
    s.body += tree_block(simplified, "Expression tree of the derivative of order " + std::to_string(order));
    derive_steps_.clear();
    simplify_steps_.clear();
    dropped_ = 0;
}

void RunLog::derivatives_omitted(int first_order, const std::string& reason) {
    note(LogLevel::Warning, "Derivatives of order " + std::to_string(first_order) + " and higher are left out: " + reason + ".");
    Section& s = open_section("derivatives-omitted", "Higher derivatives");
    if (shown(LogLevel::Warning))
        s.body += "<p>Derivatives of order " + std::to_string(first_order) + " and higher are not computed: " + escape_html(reason) + ".</p>\n";
}

void RunLog::taylor_done(const std::vector<double>& coefficients, double point, double milliseconds) {
    Section& s = open_section("taylor", "Taylor expansion");
    const int n = static_cast<int>(coefficients.size()) - 1;
    char at[40];
    std::snprintf(at, sizeof at, "%.12g", point);
    if (shown(LogLevel::Stage)) {
        s.body += "<p>The coefficients <code>c<sub>k</sub> = f<sup>(k)</sup>(a)/k!</code> at <code>a = " + std::string(at) +
                  "</code> come from arithmetic on truncated power series, not from the symbolic derivatives (" + milliseconds_text(milliseconds) +
                  ").</p>\n<table><thead><tr><th>k</th><th>c<sub>k</sub></th><th>f<sup>(k)</sup>(a) = k!&middot;c<sub>k</sub></th></tr></thead><tbody>\n";
        double factorial = 1;
        for (int k = 0; k <= n; ++k) {
            if (k > 0) factorial *= k;
            const double c = coefficients[static_cast<std::size_t>(k)];
            s.body += "<tr><td>" + std::to_string(k) + "</td><td>" + (std::isfinite(c) ? math_element(number_math(c), "") : "<span class=\"elided\">undefined</span>") +
                      "</td><td>" + (std::isfinite(c) ? math_element(number_math(c * factorial), "") : "<span class=\"elided\">undefined</span>") + "</td></tr>\n";
        }
        s.body += "</tbody></table>\n";
    }
    if (!series_steps_.empty() && shown(LogLevel::Trace)) {
        s.body += "<details><summary>Power series of every sub-expression (" + std::to_string(series_steps_.size()) + ")</summary><table><thead><tr><th>sub-expression</th><th>coefficients of (x-a)<sup>k</sup></th></tr></thead><tbody>\n";
        for (const auto& [expression, series] : series_steps_) {
            std::string list;
            for (std::size_t k = 0; k < series.size(); ++k) {
                char value[32];
                std::snprintf(value, sizeof value, "%.6g", series[k]);
                list += (k ? ", " : "") + std::string(value);
            }
            s.body += "<tr><td>" + formula(expression) + "</td><td><code>" + escape_html(list) + "</code></td></tr>\n";
        }
        s.body += "</tbody></table></details>\n";
        series_steps_.clear();
    }
    if (all_finite(coefficients)) {
        if (shown(LogLevel::Info)) {
            const Expr polynomial = taylor_polynomial(coefficients, point);
            s.body += "<div class=\"formula\" tabindex=\"0\">" + (node_count(polynomial) > kMaxFormulaNodes ? std::string("<span class=\"elided\">polynomial too large</span>") : math_element(tex_elements("T_{" + std::to_string(n) + "}(x) =") + mathml_elements(polynomial), "T(x) = " + to_text(polynomial))) + "</div>\n";
        }
    } else {
        note(LogLevel::Warning, "There is no Taylor expansion of order " + std::to_string(n) + " at x = " + at + ": a coefficient is not a finite number.");
        if (shown(LogLevel::Warning)) s.body += "<p>There is no Taylor expansion of order " + std::to_string(n) + " at <code>x = " + std::string(at) + "</code>: a coefficient is not a finite number.</p>\n";
    }
}

void RunLog::tangent_done(const Analysis& a) {
    Section& s = open_section("tangent", "Tangent");
    char at[40];
    std::snprintf(at, sizeof at, "%.12g", a.point);
    std::string text;
    switch (a.tangent) {
        case TangentCase::Line:
            if (shown(LogLevel::Info)) {
                const Expr line = tangent_line(a.value, a.slope, a.point);
                s.body += "<p>With <code>f(a) = " + escape_html(number_text(readable(a.value))) + "</code> and <code>f'(a) = " + escape_html(number_text(readable(a.slope))) +
                          "</code> at <code>a = " + at + "</code> the tangent is</p>\n<div class=\"formula\" tabindex=\"0\">" +
                          math_element(tex_elements("y =") + mathml_elements(line), "y = " + to_text(line)) + "</div>\n";
            }
            return;
        case TangentCase::Vertical: text = "the derivative is infinite at x = " + std::string(at) + ", so the tangent is the vertical line x = " + at; break;
        case TangentCase::UndefinedValue: text = "f is not defined at x = " + std::string(at) + ", so there is no tangent"; break;
        case TangentCase::UndefinedSlope: text = "f is defined at x = " + std::string(at) + " but f' is not, so there is no tangent"; break;
    }
    note(LogLevel::Warning, text + ".");
    if (shown(LogLevel::Warning)) s.body += "<p>" + escape_html(text) + ".</p>\n";
}

std::string RunLog::html() const {
    std::string out =
        "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n"
        "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n"
        "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'\">\n"
        "<title>Differentiator log</title>\n<style>";
    out += kStyle;
    out += "</style>\n</head>\n<body>\n<header>\n<h1>Differentiator log</h1>\n<p class=\"sub\">Showing entries from level " + std::to_string(threshold_) + " (" +
           kLevelNames[threshold_] + ") up; the levels are 0 trace, 1 rules, 2 stages, 3 info, 4 warnings, 5 errors.</p>\n</header>\n";
    std::string nav;
    for (const Section& s : sections_)
        if (!s.body.empty()) nav += "<li><a href=\"#" + s.id + "\">" + escape_html(s.title) + "</a></li>";
    if (!nav.empty()) out += "<nav aria-label=\"Contents\"><ol>" + nav + "</ol></nav>\n";
    out += "<main>\n";
    if (!notes_.empty()) {
        out += "<div class=\"notes\" role=\"status\"><strong>Notes</strong><ul>";
        for (const auto& [level, text] : notes_)
            out += std::string("<li class=\"") + (level == LogLevel::Error ? "error" : "warning") + "\">" + escape_html(text) + "</li>";
        out += "</ul></div>\n";
    }
    for (const Section& s : sections_) {
        if (s.body.empty()) continue;
        out += "<section id=\"" + s.id + "\" aria-labelledby=\"" + s.id + "-title\">\n<h2 id=\"" + s.id + "-title\">" + escape_html(s.title) + "</h2>\n" + s.body + "</section>\n";
    }
    if (sections_.empty() || std::all_of(sections_.begin(), sections_.end(), [](const Section& s) { return s.body.empty(); }))
        if (notes_.empty()) out += "<p>Nothing to show at this threshold.</p>\n";
    out += "</main>\n<footer><p>Formulas are MathML and pictures are embedded, so this page needs no network and no scripts.</p></footer>\n</body>\n</html>\n";
    return out;
}

}  // namespace calc
