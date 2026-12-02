// Equa Plot: an interactive function plotter.
// SPDX-License-Identifier: MIT
//
// Usage: equa_plot [options] [formula ...]       (equa_plot --help for the list)
//
// A GLFW window with an OpenGL 3 context hosts a Dear ImGui interface: a panel
// of formulas and parameters on the left and an ImPlot plot on the right.
// Formulas are compiled only when their text or a parameter changes
// (expression.hpp) and sampled only when the formula, the visible window or the
// detail setting changes (sampling.hpp); every other frame just redraws the
// cached polylines. Command line, files, PNG and CSV output live in GL-free
// modules (cli, export, png, view) that the unit tests cover.
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <iostream>
#include <limits>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "imgui.h"
#include "imgui_impl_glfw.h"
#include "imgui_impl_opengl3.h"
#include "implot.h"
#include "misc/cpp/imgui_stdlib.h"

#include <GLFW/glfw3.h>  // after the ImGui headers; also declares the few GL 1.x calls used below

#include "cli.hpp"
#include "export.hpp"
#include "expression.hpp"
#include "png.hpp"
#include "sampling.hpp"
#include "view.hpp"

namespace {

using equaplot::Viewport;

constexpr double kNaN = std::numeric_limits<double>::quiet_NaN();

struct DefaultView {
    static constexpr double x_min = -10.0, x_max = 10.0, y_min = -4.0, y_max = 4.0;
};

// Okabe-Ito colour-blind-safe palette. The last entry is black on the light
// theme and light grey on the dark one.
ImVec4 palette_color(std::size_t index, bool light_theme) {
    static constexpr std::array<ImU32, 8> colors = {
        IM_COL32(0, 114, 178, 255),  IM_COL32(213, 94, 0, 255),   IM_COL32(0, 158, 115, 255),
        IM_COL32(204, 121, 167, 255), IM_COL32(230, 159, 0, 255), IM_COL32(86, 180, 233, 255),
        IM_COL32(150, 140, 0, 255),   IM_COL32(187, 187, 187, 255),
    };
    const std::size_t i = index % colors.size();
    if (i == 7 && light_theme) return ImGui::ColorConvertU32ToFloat4(IM_COL32(60, 60, 60, 255));
    return ImGui::ColorConvertU32ToFloat4(colors[i]);
}

// A sampled curve, kept until the formula, the view or the detail changes.
struct CachedCurve {
    std::vector<equaplot::Polyline> pieces;
    std::vector<double> xs, ys;  // the pieces flattened for ImPlot, separated by NaN (drawn as a gap)
    std::size_t points = 0;
    std::size_t evaluations = 0;
    bool valid = false;
    unsigned revision = 0;
    double detail = 0.0;
    Viewport view;
};

bool same_view(const Viewport& a, const Viewport& b) {
    return a.x_min == b.x_min && a.x_max == b.x_max && a.y_min == b.y_min && a.y_max == b.y_max &&
           a.width_px == b.width_px && a.height_px == b.height_px;
}

// Resamples `cache` unless it is up to date. Returns the time spent, in seconds.
double refresh(CachedCurve& cache, const equaplot::RealFunction& f, const equaplot::BatchFunction& batch,
               const Viewport& view, unsigned revision, const equaplot::SamplingOptions& options) {
    if (cache.valid && cache.revision == revision && cache.detail == options.samples_per_pixel && same_view(cache.view, view))
        return 0.0;
    const double start = glfwGetTime();
    equaplot::SampledCurve sampled = equaplot::sample_function(f, view, options, batch);
    cache.xs.clear();
    cache.ys.clear();
    cache.points = 0;
    for (const equaplot::Polyline& piece : sampled.pieces) {
        if (!cache.xs.empty()) {
            cache.xs.push_back(kNaN);
            cache.ys.push_back(kNaN);
        }
        cache.xs.insert(cache.xs.end(), piece.x.begin(), piece.x.end());
        cache.ys.insert(cache.ys.end(), piece.y.begin(), piece.y.end());
        cache.points += piece.x.size();
    }
    cache.pieces = std::move(sampled.pieces);
    cache.evaluations = sampled.evaluations;
    cache.valid = true;
    cache.revision = revision;
    cache.detail = options.samples_per_pixel;
    cache.view = view;
    return glfwGetTime() - start;
}

struct PlotFunction {
    int id = 0;                                    // stable ImGui id across insertions and removals
    std::string text;                              // what the user typed
    std::optional<equaplot::Expression> compiled;  // last formula that compiled; kept while the text has an error
    unsigned revision = 0;                         // bumped whenever `compiled` changes
    unsigned parameter_revision = 0;               // the parameter set `compiled` was built with
    std::string error;                             // empty when the current text compiled
    std::size_t error_position = 0;
    bool visible = true;
    bool show_derivative = false;
    bool automatic_color = true;                   // still the palette colour, so a theme change may recolour it
    ImVec4 color;
    CachedCurve curve;
    CachedCurve derivative;
};

struct ParameterSlot {
    int id = 0;
    std::string name;
    double value = 1.0;
};

struct App {
    std::vector<PlotFunction> functions;
    std::vector<ParameterSlot> parameters;
    int next_id = 0;
    int next_parameter_id = 0;
    unsigned parameter_revision = 1;  // bumped whenever a parameter changes

    // The view as shown in the x/y range boxes; synchronised with the plot
    // every frame. `apply_view` pushes edited values to the plot.
    double x_min = DefaultView::x_min, x_max = DefaultView::x_max;
    double y_min = DefaultView::y_min, y_max = DefaultView::y_max;
    bool apply_view = true;
    bool fit_pending = false;

    // Appearance and quality.
    bool light_theme = false;
    bool anti_aliasing = true;
    bool equal_aspect = false;
    bool crosshair = false;
    float line_width = 2.0f;
    float detail = 1.0f;  // samples per pixel

    // Interaction.
    bool show_help = false;
    bool want_png = false;
    bool want_csv = false;
    bool want_light_theme_switch = false;
    std::string notice;
    double notice_until = 0.0;
    double last_sampling_ms = 0.0;
    std::size_t total_points = 0;

    equaplot::CompileOptions compile_options() const {
        equaplot::CompileOptions options;
        for (const ParameterSlot& p : parameters) {
            if (!equaplot::parameter_name_problem(p.name).empty()) continue;
            const bool duplicate = std::any_of(options.parameters.begin(), options.parameters.end(),
                                               [&](const equaplot::Parameter& q) { return q.name == p.name; });
            if (!duplicate) options.parameters.push_back({p.name, p.value});
        }
        return options;
    }

    void say(const std::string& text) {
        notice = text;
        notice_until = glfwGetTime() + 8.0;
    }
};

// Compiles the current text with the current parameters. Called when the text
// or a parameter changes.
void recompile(App& app, PlotFunction& f) {
    f.parameter_revision = app.parameter_revision;
    const std::string_view text(f.text);
    if (text.find_first_not_of(" \t\r\n") == std::string_view::npos) {
        f.compiled.reset();  // an empty box plots nothing and is not an error
        f.error.clear();
        ++f.revision;
        return;
    }
    equaplot::ParseError error;
    if (auto compiled = equaplot::compile(text, &error, app.compile_options())) {
        f.compiled = std::move(compiled);
        f.error.clear();
        ++f.revision;
    } else {
        f.error = std::move(error.message);
        f.error_position = error.position;
    }
}

void add_function(App& app, const std::string& formula, bool derivative = false) {
    PlotFunction f;
    f.id = app.next_id++;
    f.text = formula;
    f.show_derivative = derivative;
    f.color = palette_color(static_cast<std::size_t>(f.id), app.light_theme);
    recompile(app, f);
    app.functions.push_back(std::move(f));
}

void add_parameter(App& app, const std::string& name, double value) {
    ParameterSlot p;
    p.id = app.next_parameter_id++;
    p.name = name;
    p.value = value;
    app.parameters.push_back(std::move(p));
    ++app.parameter_revision;
}

// The first of a, b, c, ... that no parameter uses yet.
std::string free_parameter_name(const App& app) {
    for (char c = 'a'; c <= 'z'; ++c) {
        const std::string name(1, c);
        if (!equaplot::parameter_name_problem(name).empty()) continue;
        const bool used = std::any_of(app.parameters.begin(), app.parameters.end(), [&](const ParameterSlot& p) { return p.name == name; });
        if (!used) return name;
    }
    return "p";
}

void apply_theme(App& app) {
    if (app.light_theme) {
        ImGui::StyleColorsLight();
        ImPlot::StyleColorsLight();
    } else {
        ImGui::StyleColorsDark();
        ImPlot::StyleColorsDark();
    }
    for (PlotFunction& f : app.functions)
        if (f.automatic_color) f.color = palette_color(static_cast<std::size_t>(f.id), app.light_theme);
}

const ImVec4 kErrorColor(1.0f, 0.42f, 0.42f, 1.0f);

// One row of the formula list. Returns false if the user removed it.
bool draw_function_row(App& app, PlotFunction& f) {
    ImGui::PushID(f.id);
    if (ImGui::ColorEdit4("##color", &f.color.x, ImGuiColorEditFlags_NoInputs | ImGuiColorEditFlags_NoLabel)) f.automatic_color = false;
    ImGui::SetItemTooltip("Curve colour");
    ImGui::SameLine();
    ImGui::Checkbox("##visible", &f.visible);
    ImGui::SetItemTooltip("Show or hide this function");
    ImGui::SameLine();
    const float remove_width = ImGui::GetFrameHeight();
    ImGui::SameLine(0.0f, ImGui::GetContentRegionAvail().x - remove_width);
    const bool keep = !ImGui::Button("x", ImVec2(remove_width, 0.0f));
    ImGui::SetItemTooltip("Remove this function");

    // The formula box grows with its text, up to eight lines.
    const ImGuiStyle& frame_style = ImGui::GetStyle();
    const float wrap_width = ImGui::GetContentRegionAvail().x - frame_style.FramePadding.x * 2.0f;
    const ImVec2 measured = ImGui::CalcTextSize(f.text.c_str(), nullptr, false, wrap_width);
    const int newlines = static_cast<int>(std::count(f.text.begin(), f.text.end(), '\n')) + 1;
    const int wrapped = static_cast<int>(std::ceil(measured.y / ImGui::GetTextLineHeight() - 0.01f));
    const int lines = std::clamp(std::max(newlines, wrapped), 1, 8);
    const float height = ImGui::GetTextLineHeight() * static_cast<float>(lines) + frame_style.FramePadding.y * 2.0f;
    ImGui::SetNextItemWidth(-1.0f);
    if (ImGui::InputTextMultiline("##formula", &f.text, ImVec2(-1.0f, height),
                                  ImGuiInputTextFlags_WordWrap | ImGuiInputTextFlags_CtrlEnterForNewLine))
        recompile(app, f);
    ImGui::SetItemTooltip("f(x). Enter confirms, Ctrl+Enter starts a new line. F1 shows the language.");

    ImGui::Checkbox("f'(x)", &f.show_derivative);
    ImGui::SetItemTooltip("Overlay the numerical derivative (central difference)");
    if (f.compiled && f.visible) {
        ImGui::SameLine();
        ImGui::TextDisabled("%zu points, %zu piece%s", f.curve.points, f.curve.pieces.size(), f.curve.pieces.size() == 1 ? "" : "s");
        ImGui::SetItemTooltip("%zu evaluations for the current view", f.curve.evaluations);
    }

    if (!f.error.empty()) {
        // The default ImGui font is monospaced, so a caret line under the line
        // of the formula that holds the error points at the offending character.
        const equaplot::SourcePosition where = equaplot::locate(f.text, f.error_position);
        ImGui::PushStyleColor(ImGuiCol_Text, kErrorColor);
        ImGui::TextUnformatted(where.line_text.c_str());
        const std::string caret = std::string(where.column - 1, ' ') + "^";
        ImGui::TextUnformatted(caret.c_str());
        if (where.line > 1)
            ImGui::TextWrapped("line %zu, column %zu: %s", where.line, where.column, f.error.c_str());
        else
            ImGui::TextWrapped("column %zu: %s", where.column, f.error.c_str());
        if (f.compiled) ImGui::TextWrapped("(still showing %s)", f.compiled->source().c_str());
        ImGui::PopStyleColor();
    }
    ImGui::Spacing();
    ImGui::PopID();
    return keep;
}

void draw_parameters(App& app) {
    ImGui::SeparatorText("Parameters");
    const float name_width = ImGui::CalcTextSize("mmmmmmmm").x;
    for (std::size_t i = 0; i < app.parameters.size();) {
        ParameterSlot& p = app.parameters[i];
        ImGui::PushID(p.id);
        const std::string problem = equaplot::parameter_name_problem(p.name);
        ImGui::SetNextItemWidth(name_width);
        if (!problem.empty()) ImGui::PushStyleColor(ImGuiCol_Text, kErrorColor);
        if (ImGui::InputText("##name", &p.name, ImGuiInputTextFlags_CharsNoBlank)) ++app.parameter_revision;
        if (!problem.empty()) {
            ImGui::PopStyleColor();
            ImGui::SetItemTooltip("%s", problem.c_str());
        } else {
            ImGui::SetItemTooltip("The name formulas use for this value");
        }
        ImGui::SameLine();
        ImGui::SetNextItemWidth(-ImGui::GetFrameHeight() - ImGui::GetStyle().ItemSpacing.x);
        const double speed = std::max(0.001, std::fabs(p.value) * 0.01);
        if (ImGui::DragScalar("##value", ImGuiDataType_Double, &p.value, static_cast<float>(speed), nullptr, nullptr, "%.6g")) {
            if (!std::isfinite(p.value)) p.value = 0.0;
            ++app.parameter_revision;
        }
        ImGui::SetItemTooltip("Drag to change, Ctrl+click to type a value");
        ImGui::SameLine();
        const bool remove = ImGui::Button("x", ImVec2(ImGui::GetFrameHeight(), 0.0f));
        ImGui::SetItemTooltip("Remove this parameter");
        ImGui::PopID();
        if (remove) {
            app.parameters.erase(app.parameters.begin() + static_cast<std::ptrdiff_t>(i));
            ++app.parameter_revision;
        } else {
            ++i;
        }
    }
    ImGui::BeginDisabled(app.parameters.size() >= equaplot::kMaxParameters);
    if (ImGui::Button("+ Add parameter")) add_parameter(app, free_parameter_name(app), 1.0);
    ImGui::EndDisabled();
    if (app.parameters.empty()) {
        ImGui::SameLine();
        ImGui::TextDisabled("e.g. a*sin(b*x)");
    }
}

void draw_view_controls(App& app) {
    ImGui::SeparatorText("Visible range");
    // Two boxes with their labels per row.
    const ImGuiStyle& style = ImGui::GetStyle();
    const float label = ImGui::CalcTextSize("x max").x + style.ItemInnerSpacing.x;
    ImGui::PushItemWidth((ImGui::GetContentRegionAvail().x - style.ItemSpacing.x) * 0.5f - label);
    bool edited = false;
    edited |= ImGui::InputDouble("x min", &app.x_min, 0.0, 0.0, "%.6g");
    ImGui::SameLine();
    edited |= ImGui::InputDouble("x max", &app.x_max, 0.0, 0.0, "%.6g");
    edited |= ImGui::InputDouble("y min", &app.y_min, 0.0, 0.0, "%.6g");
    ImGui::SameLine();
    edited |= ImGui::InputDouble("y max", &app.y_max, 0.0, 0.0, "%.6g");
    ImGui::PopItemWidth();
    if (edited && app.x_min < app.x_max && app.y_min < app.y_max) app.apply_view = true;
    if (ImGui::Button("Reset view")) {
        app.x_min = DefaultView::x_min;
        app.x_max = DefaultView::x_max;
        app.y_min = DefaultView::y_min;
        app.y_max = DefaultView::y_max;
        app.apply_view = true;
    }
    ImGui::SetItemTooltip("Back to x in [-10, 10], y in [-4, 4] (R)");
    ImGui::SameLine();
    if (ImGui::Button("Fit")) app.fit_pending = true;
    ImGui::SetItemTooltip("Show the bulk of the curves; poles and huge values are ignored (F)");
    ImGui::SameLine();
    ImGui::Checkbox("Equal axes", &app.equal_aspect);
    ImGui::SetItemTooltip("The same number of pixels per unit on x and y, so circles look round");
}

void draw_appearance(App& app) {
    if (!ImGui::CollapsingHeader("Appearance and quality")) return;
    ImGui::SliderFloat("Detail", &app.detail, 0.5f, 4.0f, "%.1f / px");
    ImGui::SetItemTooltip("Samples per pixel on the initial grid. More samples catch thin features; "
                          "curves are refined between samples either way.");
    ImGui::SliderFloat("Line width", &app.line_width, 1.0f, 6.0f, "%.1f px");
    ImGui::Checkbox("Smooth lines", &app.anti_aliasing);
    ImGui::SetItemTooltip("Anti-aliased lines");
    ImGui::SameLine();
    ImGui::Checkbox("Crosshair", &app.crosshair);
    if (ImGui::Checkbox("Light theme", &app.light_theme)) app.want_light_theme_switch = true;
    ImGui::SetItemTooltip("T");
}

void draw_syntax_help() {
    ImGui::TextWrapped("Variable x. Constants pi, e, inf, nan, true, false.");
    ImGui::TextWrapped("Operators + - * / %% (floored modulo) ^ or ** (power, right associative: 2^3^2 = 512; -x^2 = -(x^2)). "
                       "Products need '*': write 2*x.");
    ImGui::TextWrapped("Comparisons < <= > >= == != (also = and <>) give 1 or 0. Logic: and or not xor nand nor xnor "
                       "(also & | ! && ||). A condition is true when it is neither 0 nor NaN.");
    ImGui::TextWrapped("Conditionals: c ? a : b, if(c, a, b), if (c) a; else b;  and switch { case c: a; default: b; }. "
                       "Without an else the value is NaN, which leaves a gap in the curve.");
    ImGui::TextWrapped("Statements are separated by ';' and the last one is the value. Variables: a := 3; "
                       "var b := a*x; b += 1. Blocks { ... } have their own scope.");
    ImGui::TextWrapped("Loops: for (var i := 0; i < 10; i += 1) s += i;  while (c) body. A loop runs at most %u passes "
                       "per value; beyond that the value is NaN.",
                       equaplot::Expression::kMaxLoopIterations);
    ImGui::TextWrapped("Parameters (left panel) are named values, usable like constants.");
    if (ImGui::TreeNode("Functions")) {
        if (ImGui::BeginTable("functions", 2, ImGuiTableFlags_RowBg)) {
            ImGui::TableSetupColumn("function", ImGuiTableColumnFlags_WidthFixed);
            ImGui::TableSetupColumn("meaning", ImGuiTableColumnFlags_WidthStretch);
            for (const equaplot::BuiltinInfo& b : equaplot::builtin_functions()) {
                ImGui::TableNextRow();
                ImGui::TableNextColumn();
                const char* args = b.arity == 1 ? "(v)" : (b.arity == 2 ? "(a, b)" : (b.arity == 3 ? "(a, b, c)" : "(a, b, ...)"));
                ImGui::Text("%.*s%s", static_cast<int>(b.name.size()), b.name.data(), args);
                ImGui::TableNextColumn();
                ImGui::TextWrapped("%.*s", static_cast<int>(b.description.size()), b.description.data());
            }
            ImGui::EndTable();
        }
        ImGui::TreePop();
    }
}

void draw_help_window(App& app) {
    if (!app.show_help) return;
    const ImGuiViewport* viewport = ImGui::GetMainViewport();
    ImGui::SetNextWindowSize(ImVec2(viewport->WorkSize.x * 0.5f, viewport->WorkSize.y * 0.8f), ImGuiCond_Appearing);
    ImGui::SetNextWindowPos(ImVec2(viewport->WorkPos.x + viewport->WorkSize.x * 0.5f, viewport->WorkPos.y + viewport->WorkSize.y * 0.5f),
                            ImGuiCond_Appearing, ImVec2(0.5f, 0.5f));
    if (ImGui::Begin("Help", &app.show_help)) {
        ImGui::SeparatorText("Mouse");
        for (const char* line : {"Left-drag pans, the wheel zooms around the cursor (over an axis: only that axis).",
                                 "Right-drag zooms into a box. Double-click fits the axes to the curves.",
                                 "Right-click opens the plot menu (axes, legend, grid). Click a legend entry to hide a curve."}) {
            ImGui::Bullet();
            ImGui::TextWrapped("%s", line);
        }
        ImGui::SeparatorText("Keys");
        if (ImGui::BeginTable("keys", 2, ImGuiTableFlags_RowBg)) {
            const std::pair<const char*, const char*> keys[] = {
                {"F1", "this window"},
                {"Ctrl+S", "save the window as equa_plot-001.png (next free number)"},
                {"Ctrl+E", "export the plotted points as equa_plot-001.csv"},
                {"Ctrl+N", "add a function"},
                {"F", "fit the view to the curves (when no text box has focus)"},
                {"R", "reset the view (when no text box has focus)"},
                {"T", "switch between the dark and the light theme (when no text box has focus)"},
                {"Tab", "move between the controls; Space or Enter activate them"},
            };
            for (const auto& [key, what] : keys) {
                ImGui::TableNextRow();
                ImGui::TableNextColumn();
                ImGui::TextUnformatted(key);
                ImGui::TableNextColumn();
                ImGui::TextWrapped("%s", what);
            }
            ImGui::EndTable();
        }
        ImGui::SeparatorText("Formula language");
        draw_syntax_help();
    }
    ImGui::End();
}

void draw_controls(App& app) {
    ImGui::SeparatorText("Functions of x");
    for (std::size_t i = 0; i < app.functions.size();) {
        if (draw_function_row(app, app.functions[i])) {
            ++i;
        } else {
            app.functions.erase(app.functions.begin() + static_cast<std::ptrdiff_t>(i));
        }
    }
    ImGui::BeginDisabled(app.functions.size() >= equaplot::kMaxFunctions);
    if (ImGui::Button("+ Add function")) add_function(app, "");
    ImGui::SetItemTooltip("Ctrl+N");
    ImGui::EndDisabled();

    ImGui::Spacing();
    draw_parameters(app);
    ImGui::Spacing();
    draw_view_controls(app);
    ImGui::Spacing();
    ImGui::SeparatorText("Output");
    if (ImGui::Button("Save PNG")) app.want_png = true;
    ImGui::SetItemTooltip("Ctrl+S");
    ImGui::SameLine();
    if (ImGui::Button("Export CSV")) app.want_csv = true;
    ImGui::SetItemTooltip("Ctrl+E: series, piece, x, y of every plotted point");
    ImGui::SameLine();
    if (ImGui::Button("Help")) app.show_help = !app.show_help;
    ImGui::SetItemTooltip("F1");
    ImGui::Spacing();
    draw_appearance(app);

    if (ImGui::GetTime() < app.notice_until) {
        ImGui::Spacing();
        ImGui::TextWrapped("%s", app.notice.c_str());
    }
    ImGui::Spacing();
    ImGui::TextDisabled("%zu points, sampled in %.2f ms", app.total_points, app.last_sampling_ms);
    ImGui::TextDisabled("F1: help");
}

void plot_curve(const char* label, const CachedCurve& c, const ImVec4& color, float weight) {
    if (c.xs.empty()) return;
    ImPlotSpec spec;
    spec.LineColor = color;
    spec.LineWeight = weight;
    ImPlot::PlotLine(label, c.xs.data(), c.ys.data(), static_cast<int>(c.xs.size()), spec);
}

// The derivative of a function over a batch of points: two blockwise
// evaluations at x + h and x - h with the same step as central_difference.
equaplot::BatchFunction derivative_batch(const equaplot::Expression& e) {
    return [&e](const double* xs, double* ys, std::size_t n) {
        std::vector<double> left(n), right(n), fl(n), fr(n);
        for (std::size_t i = 0; i < n; ++i) {
            const double h = equaplot::kDifferenceStep * std::max(1.0, std::fabs(xs[i]));
            right[i] = xs[i] + h;
            left[i] = xs[i] - h;
        }
        e.evaluate_many(right.data(), fr.data(), n);
        e.evaluate_many(left.data(), fl.data(), n);
        for (std::size_t i = 0; i < n; ++i) ys[i] = (fr[i] - fl[i]) / (right[i] - left[i]);
    };
}

void draw_plot(App& app) {
    ImPlotFlags flags = ImPlotFlags_NoTitle;
    if (app.equal_aspect) flags |= ImPlotFlags_Equal;
    if (app.crosshair) flags |= ImPlotFlags_Crosshairs;
    if (!ImPlot::BeginPlot("##plot", ImVec2(-1.0f, -1.0f), flags)) return;
    ImPlot::SetupAxes("x", "y");
    if (app.apply_view) {
        ImPlot::SetupAxesLimits(app.x_min, app.x_max, app.y_min, app.y_max, ImPlotCond_Always);
        app.apply_view = false;
    }
    ImPlot::SetupLegend(ImPlotLocation_NorthEast);

    // Reading the limits finishes the setup and applies this frame's pan/zoom.
    const ImPlotRect limits = ImPlot::GetPlotLimits();
    const ImVec2 size = ImPlot::GetPlotSize();
    app.x_min = limits.X.Min;
    app.x_max = limits.X.Max;
    app.y_min = limits.Y.Min;
    app.y_max = limits.Y.Max;

    Viewport view;
    view.x_min = limits.X.Min;
    view.x_max = limits.X.Max;
    view.y_min = limits.Y.Min;
    view.y_max = limits.Y.Max;
    view.width_px = static_cast<int>(size.x);
    view.height_px = static_cast<int>(size.y);

    // Coordinate axes through the origin.
    const double zero = 0.0;
    ImPlotSpec axis_spec;
    axis_spec.LineColor = app.light_theme ? ImVec4(0.3f, 0.3f, 0.3f, 0.6f) : ImVec4(0.6f, 0.6f, 0.6f, 0.6f);
    axis_spec.Flags = ImPlotItemFlags_NoLegend | ImPlotItemFlags_NoFit;
    ImPlot::PlotInfLines("##y axis", &zero, 1, axis_spec);
    axis_spec.Flags |= ImPlotInfLinesFlags_Horizontal;
    ImPlot::PlotInfLines("##x axis", &zero, 1, axis_spec);

    equaplot::SamplingOptions function_options;
    function_options.samples_per_pixel = static_cast<double>(app.detail);
    equaplot::SamplingOptions derivative_options = function_options;
    derivative_options.jump_resolution = equaplot::kDerivativeJumpResolution;

    double spent = 0.0;
    std::size_t points = 0;
    for (PlotFunction& f : app.functions) {
        if (f.parameter_revision != app.parameter_revision) recompile(app, f);
        if (!f.compiled || !f.visible) continue;
        const equaplot::Expression& e = *f.compiled;
        const equaplot::RealFunction fn = e;
        const equaplot::BatchFunction batch = [&e](const double* xs, double* ys, std::size_t n) { e.evaluate_many(xs, ys, n); };
        spent += refresh(f.curve, fn, batch, view, f.revision, function_options);
        points += f.curve.points;
        const std::string label = e.source() + "##f" + std::to_string(f.id);
        plot_curve(label.c_str(), f.curve, f.color, app.line_width);

        if (f.show_derivative) {
            const equaplot::RealFunction derivative = [&fn](double x) { return equaplot::central_difference(fn, x); };
            spent += refresh(f.derivative, derivative, derivative_batch(e), view, f.revision, derivative_options);
            points += f.derivative.points;
            const std::string d_label = "d/dx " + e.source() + "##d" + std::to_string(f.id);
            ImVec4 faded = f.color;
            faded.w = 0.7f;
            plot_curve(d_label.c_str(), f.derivative, faded, std::max(1.0f, app.line_width * 0.75f));
        }
    }
    if (spent > 0.0) app.last_sampling_ms = spent * 1000.0;
    app.total_points = points;
    ImPlot::EndPlot();
}

// Applies a pending fit request: a vertical range that shows the bulk of the
// visible curves (poles and huge values do not count).
void fit_view(App& app) {
    std::vector<const std::vector<equaplot::Polyline>*> curves;
    for (const PlotFunction& f : app.functions) {
        if (!f.compiled || !f.visible) continue;
        curves.push_back(&f.curve.pieces);
        if (f.show_derivative) curves.push_back(&f.derivative.pieces);
    }
    if (const auto range = equaplot::robust_y_range(curves, app.x_min, app.x_max)) {
        app.y_min = range->low;
        app.y_max = range->high;
        app.apply_view = true;
    } else {
        app.say("Nothing to fit: no curve is visible in this range.");
    }
}

void handle_keys(App& app) {
    const ImGuiIO& io = ImGui::GetIO();
    if (ImGui::IsKeyPressed(ImGuiKey_F1, false)) app.show_help = !app.show_help;
    if (io.KeyCtrl && ImGui::IsKeyPressed(ImGuiKey_S, false)) app.want_png = true;
    if (io.KeyCtrl && ImGui::IsKeyPressed(ImGuiKey_E, false)) app.want_csv = true;
    if (io.KeyCtrl && ImGui::IsKeyPressed(ImGuiKey_N, false) && app.functions.size() < equaplot::kMaxFunctions) add_function(app, "");
    if (!io.WantTextInput && !io.KeyCtrl) {
        if (ImGui::IsKeyPressed(ImGuiKey_F, false)) app.fit_pending = true;
        if (ImGui::IsKeyPressed(ImGuiKey_T, false)) {
            app.light_theme = !app.light_theme;
            app.want_light_theme_switch = true;
        }
        if (ImGui::IsKeyPressed(ImGuiKey_R, false)) {
            app.x_min = DefaultView::x_min;
            app.x_max = DefaultView::x_max;
            app.y_min = DefaultView::y_min;
            app.y_max = DefaultView::y_max;
            app.apply_view = true;
        }
    }
}

void draw_app(App& app) {
    handle_keys(app);
    if (app.want_light_theme_switch) {
        apply_theme(app);
        app.want_light_theme_switch = false;
    }
    ImGui::GetStyle().AntiAliasedLines = app.anti_aliasing;
    ImGui::GetStyle().AntiAliasedFill = app.anti_aliasing;
    if (app.fit_pending) {
        fit_view(app);
        app.fit_pending = false;
    }

    const ImGuiViewport* viewport = ImGui::GetMainViewport();
    ImGui::SetNextWindowPos(viewport->WorkPos);
    ImGui::SetNextWindowSize(viewport->WorkSize);
    constexpr ImGuiWindowFlags flags = ImGuiWindowFlags_NoDecoration | ImGuiWindowFlags_NoMove |
                                       ImGuiWindowFlags_NoSavedSettings | ImGuiWindowFlags_NoBringToFrontOnFocus;
    ImGui::Begin("Equa Plot", nullptr, flags);
    const float panel_width = std::min(26.0f * ImGui::GetFontSize(), viewport->WorkSize.x * 0.45f);
    ImGui::BeginChild("controls", ImVec2(panel_width, 0.0f), ImGuiChildFlags_Borders | ImGuiChildFlags_ResizeX);
    draw_controls(app);
    ImGui::EndChild();
    ImGui::SameLine();
    draw_plot(app);
    ImGui::End();
    draw_help_window(app);
}

// Writes the plotted points of every visible curve to a new CSV file.
void export_csv(App& app) {
    std::vector<equaplot::ExportCurve> curves;
    for (const PlotFunction& f : app.functions) {
        if (!f.compiled || !f.visible) continue;
        curves.push_back({f.compiled->source(), f.curve.pieces});
        if (f.show_derivative) curves.push_back({"d/dx " + f.compiled->source(), f.derivative.pieces});
    }
    if (curves.empty()) {
        app.say("Nothing to export: no curve is visible.");
        return;
    }
    const std::string csv = equaplot::curves_to_csv(curves);
    const std::string path = equaplot::unused_file_name("equa_plot", "csv");
    std::string error;
    if (equaplot::write_file_atomic(path, csv.data(), csv.size(), &error)) app.say("Saved " + path);
    else app.say("Could not save the CSV: " + error);
}

// Reads the frame that was just drawn and writes it as a PNG file.
bool save_framebuffer(GLFWwindow* window, const std::string& path, std::string* error) {
    int width = 0, height = 0;
    glfwGetFramebufferSize(window, &width, &height);
    if (width <= 0 || height <= 0) {
        *error = "the window has no size";
        return false;
    }
    const std::size_t stride = static_cast<std::size_t>(width) * 3;
    std::vector<unsigned char> bottom_up(stride * static_cast<std::size_t>(height));
    glPixelStorei(GL_PACK_ALIGNMENT, 1);
    glReadPixels(0, 0, width, height, GL_RGB, GL_UNSIGNED_BYTE, bottom_up.data());
    std::vector<unsigned char> top_down(bottom_up.size());
    for (int y = 0; y < height; ++y)
        std::copy_n(bottom_up.begin() + static_cast<std::ptrdiff_t>(static_cast<std::size_t>(height - 1 - y) * stride), stride,
                    top_down.begin() + static_cast<std::ptrdiff_t>(static_cast<std::size_t>(y) * stride));
    const std::vector<std::uint8_t> png = equaplot::encode_png(top_down.data(), top_down.size(), width, height);
    if (png.empty()) {
        *error = "the image could not be encoded";
        return false;
    }
    return equaplot::write_file_atomic(path, png.data(), png.size(), error);
}

void glfw_error(int code, const char* description) { std::fprintf(stderr, "GLFW error %d: %s\n", code, description); }

}  // namespace

int main(int argc, char** argv) {
    const equaplot::ParseResult parsed = equaplot::parse_arguments(std::vector<std::string>(argv + 1, argv + argc));
    if (!parsed.error.empty()) {
        std::cerr << "equa_plot: " << parsed.error << "\n\n" << equaplot::usage();
        return 2;
    }
    const equaplot::Options& options = parsed.options;
    if (options.help) {
        std::cout << equaplot::usage();
        return 0;
    }
    if (options.version) {
        std::cout << equaplot::version_string() << "\n";
        return 0;
    }
    if (options.eval_formula) return equaplot::run_eval(options, std::cout, std::cerr);

    glfwSetErrorCallback(glfw_error);
    if (!glfwInit()) return 1;

    // OpenGL 3.3 core profile; forward compatibility is required on macOS.
    const char* glsl_version = "#version 150";
    glfwWindowHint(GLFW_CONTEXT_VERSION_MAJOR, 3);
    glfwWindowHint(GLFW_CONTEXT_VERSION_MINOR, 3);
    glfwWindowHint(GLFW_OPENGL_PROFILE, GLFW_OPENGL_CORE_PROFILE);
    glfwWindowHint(GLFW_OPENGL_FORWARD_COMPAT, GLFW_TRUE);
    glfwWindowHint(GLFW_SAMPLES, 4);

    GLFWmonitor* monitor = glfwGetPrimaryMonitor();
    const float scale = monitor != nullptr ? ImGui_ImplGlfw_GetContentScaleForMonitor(monitor) : 1.0f;
    GLFWwindow* window = glfwCreateWindow(static_cast<int>(static_cast<float>(options.width) * scale),
                                          static_cast<int>(static_cast<float>(options.height) * scale), "Equa Plot", nullptr, nullptr);
    if (window == nullptr) {
        glfwTerminate();
        return 1;
    }
    glfwMakeContextCurrent(window);
    glfwSwapInterval(1);  // vsync

    IMGUI_CHECKVERSION();
    ImGui::CreateContext();
    ImPlot::CreateContext();
    ImGuiIO& io = ImGui::GetIO();
    io.IniFilename = nullptr;  // the layout is fixed; do not write imgui.ini
    io.ConfigFlags |= ImGuiConfigFlags_NavEnableKeyboard;
    ImGuiStyle& style = ImGui::GetStyle();
    style.FrameRounding = 3.0f;
    style.ScaleAllSizes(scale);
    style.FontScaleDpi = scale;
    ImGui_ImplGlfw_InitForOpenGL(window, true);
    ImGui_ImplOpenGL3_Init(glsl_version);

    App app;
    app.light_theme = options.light_theme;
    app.show_help = options.open_help;
    apply_theme(app);
    for (const equaplot::Parameter& p : options.parameters) add_parameter(app, p.name, p.value);
    if (options.formulas.empty()) {
        add_function(app, "sin(x)/x", options.derivative);
        add_function(app, "tan(x)", options.derivative);
    } else {
        for (const std::string& formula : options.formulas) add_function(app, formula, options.derivative);
    }
    if (options.view) {
        app.x_min = (*options.view)[0];
        app.x_max = (*options.view)[1];
        app.y_min = (*options.view)[2];
        app.y_max = (*options.view)[3];
    }
    for (const PlotFunction& f : app.functions)
        if (!f.error.empty()) {
            const equaplot::SourcePosition where = equaplot::locate(f.text, f.error_position);
            std::fprintf(stderr, "equa_plot: formula '%s': %s (line %zu, column %zu)\n", f.text.c_str(), f.error.c_str(), where.line,
                         where.column);
        }

    int exit_status = 0;
    int frame = 0;
    constexpr int kScreenshotFrame = 6;  // let the layout and the first resampling settle
    while (!glfwWindowShouldClose(window)) {
        glfwPollEvents();
        if (glfwGetWindowAttrib(window, GLFW_ICONIFIED) != 0) {
            ImGui_ImplGlfw_Sleep(10);
            continue;
        }
        ImGui_ImplOpenGL3_NewFrame();
        ImGui_ImplGlfw_NewFrame();
        ImGui::NewFrame();
        draw_app(app);
        ImGui::Render();

        int width = 0, height = 0;
        glfwGetFramebufferSize(window, &width, &height);
        glViewport(0, 0, width, height);
        const ImVec4 clear = app.light_theme ? ImVec4(0.94f, 0.94f, 0.94f, 1.0f) : ImVec4(0.1f, 0.1f, 0.12f, 1.0f);
        glClearColor(clear.x, clear.y, clear.z, 1.0f);
        glClear(GL_COLOR_BUFFER_BIT);
        ImGui_ImplOpenGL3_RenderDrawData(ImGui::GetDrawData());

        ++frame;
        if (app.want_csv) {
            app.want_csv = false;
            export_csv(app);
        }
        if (options.screenshot && frame == kScreenshotFrame) {
            std::string error;
            if (save_framebuffer(window, *options.screenshot, &error)) {
                std::printf("saved %s\n", options.screenshot->c_str());
            } else {
                std::fprintf(stderr, "equa_plot: cannot save %s: %s\n", options.screenshot->c_str(), error.c_str());
                exit_status = 1;
            }
            glfwSetWindowShouldClose(window, GLFW_TRUE);
        } else if (app.want_png) {
            app.want_png = false;
            const std::string path = equaplot::unused_file_name("equa_plot", "png");
            std::string error;
            if (save_framebuffer(window, path, &error)) app.say("Saved " + path);
            else app.say("Could not save the PNG: " + error);
        }
        glfwSwapBuffers(window);
    }

    // Shut down in reverse order of creation: ImPlot's context before ImGui's.
    ImGui_ImplOpenGL3_Shutdown();
    ImGui_ImplGlfw_Shutdown();
    ImPlot::DestroyContext();
    ImGui::DestroyContext();
    glfwDestroyWindow(window);
    glfwTerminate();
    return exit_status;
}
