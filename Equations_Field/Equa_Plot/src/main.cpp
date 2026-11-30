// Equa Plot: an interactive function plotter.
// SPDX-License-Identifier: MIT
//
// Usage: equa_plot [formula ...]     e.g.  equa_plot "sin(x)/x" "tan(x)"
//
// A GLFW window with an OpenGL 3 context hosts a Dear ImGui interface: a panel
// of formulas on the left and an ImPlot plot on the right. Formulas are
// compiled only when their text changes (expression.hpp) and sampled only
// when the formula or the visible window changes (sampling.hpp); every other
// frame just redraws the cached polylines.
//
// The GLFW / OpenGL 3 initialisation sequence follows Dear ImGui's example
// "example_glfw_opengl3" (MIT licence, Copyright (c) 2014-2026 Omar Cornut).
#include <array>
#include <cmath>
#include <cstdio>
#include <cstring>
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

#include <GLFW/glfw3.h>  // after the ImGui headers; also declares the few GL 1.x calls used below

#include "expression.hpp"
#include "sampling.hpp"

namespace {

using equaplot::Viewport;

constexpr std::size_t kMaxFunctions = 8;
constexpr double kNaN = std::numeric_limits<double>::quiet_NaN();

struct DefaultView {
    static constexpr double x_min = -10.0, x_max = 10.0, y_min = -4.0, y_max = 4.0;
};

// Okabe-Ito colour-blind-safe palette (light grey in place of black, for the
// dark theme).
ImVec4 palette_color(std::size_t index) {
    static constexpr std::array<ImU32, 8> colors = {
        IM_COL32(86, 180, 233, 255), IM_COL32(230, 159, 0, 255),  IM_COL32(0, 158, 115, 255),
        IM_COL32(204, 121, 167, 255), IM_COL32(240, 228, 66, 255), IM_COL32(213, 94, 0, 255),
        IM_COL32(0, 114, 178, 255),   IM_COL32(187, 187, 187, 255),
    };
    return ImGui::ColorConvertU32ToFloat4(colors[index % colors.size()]);
}

// A sampled curve flattened for ImPlot: pieces separated by NaN, which ImPlot
// draws as a gap. Kept until the formula or the view changes.
struct CachedCurve {
    std::vector<double> xs, ys;
    std::size_t pieces = 0;
    std::size_t points = 0;
    std::size_t evaluations = 0;
    bool valid = false;
    unsigned revision = 0;
    Viewport view;
};

bool same_view(const Viewport& a, const Viewport& b) {
    return a.x_min == b.x_min && a.x_max == b.x_max && a.y_min == b.y_min && a.y_max == b.y_max &&
           a.width_px == b.width_px && a.height_px == b.height_px;
}

void refresh(CachedCurve& cache, const equaplot::RealFunction& f, const Viewport& view, unsigned revision,
             const equaplot::SamplingOptions& options) {
    if (cache.valid && cache.revision == revision && same_view(cache.view, view)) return;
    const equaplot::SampledCurve sampled = equaplot::sample_function(f, view, options);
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
    cache.pieces = sampled.pieces.size();
    cache.evaluations = sampled.evaluations;
    cache.valid = true;
    cache.revision = revision;
    cache.view = view;
}

struct PlotFunction {
    int id = 0;                                    // stable ImGui id across insertions and removals
    std::array<char, 256> text{};                  // what the user typed
    std::optional<equaplot::Expression> compiled;  // last formula that compiled; kept while the text has an error
    unsigned revision = 0;                         // bumped whenever `compiled` changes
    std::string error;                             // empty when the current text compiled
    std::size_t error_position = 0;
    bool visible = true;
    bool show_derivative = false;
    ImVec4 color;
    CachedCurve curve;
    CachedCurve derivative;
};

// Compiles the current text. Called once at creation and then only when
// ImGui reports that the text was edited.
void recompile(PlotFunction& f) {
    const std::string_view text(f.text.data());
    if (text.find_first_not_of(" \t") == std::string_view::npos) {
        f.compiled.reset();  // an empty box plots nothing and is not an error
        f.error.clear();
        ++f.revision;
        return;
    }
    equaplot::ParseError error;
    if (auto compiled = equaplot::compile(text, &error)) {
        f.compiled = std::move(compiled);
        f.error.clear();
        ++f.revision;
    } else {
        f.error = std::move(error.message);
        f.error_position = error.position;
    }
}

struct App {
    std::vector<PlotFunction> functions;
    int next_id = 0;
    // The view as shown in the x/y range boxes; synchronised with the plot
    // every frame. `apply_view` pushes edited values to the plot.
    double x_min = DefaultView::x_min, x_max = DefaultView::x_max;
    double y_min = DefaultView::y_min, y_max = DefaultView::y_max;
    bool apply_view = true;

    void add(const char* formula) {
        PlotFunction f;
        f.id = next_id++;
        std::snprintf(f.text.data(), f.text.size(), "%s", formula);
        f.color = palette_color(static_cast<std::size_t>(f.id));
        recompile(f);
        functions.push_back(std::move(f));
    }
};

const ImVec4 kErrorColor(1.0f, 0.42f, 0.42f, 1.0f);

// One row of the formula list. Returns false if the user removed it.
bool draw_function_row(PlotFunction& f) {
    ImGui::PushID(f.id);
    ImGui::ColorEdit4("##color", &f.color.x, ImGuiColorEditFlags_NoInputs | ImGuiColorEditFlags_NoLabel);
    ImGui::SameLine();
    ImGui::Checkbox("##visible", &f.visible);
    ImGui::SetItemTooltip("Show or hide this function");
    ImGui::SameLine();
    const float remove_width = ImGui::GetFrameHeight();
    ImGui::SetNextItemWidth(-(remove_width + ImGui::GetStyle().ItemSpacing.x));
    if (ImGui::InputTextWithHint("##formula", "f(x), e.g. sin(x)/x", f.text.data(), f.text.size())) recompile(f);
    ImGui::SameLine();
    const bool keep = !ImGui::Button("x", ImVec2(remove_width, 0.0f));
    ImGui::SetItemTooltip("Remove this function");

    ImGui::Checkbox("f'(x)", &f.show_derivative);
    ImGui::SetItemTooltip("Overlay the numerical derivative (central difference)");
    if (f.compiled && f.visible) {
        ImGui::SameLine();
        ImGui::TextDisabled("%zu points, %zu piece%s", f.curve.points, f.curve.pieces, f.curve.pieces == 1 ? "" : "s");
        ImGui::SetItemTooltip("%zu evaluations for the current view", f.curve.evaluations);
    }

    if (!f.error.empty()) {
        // The default ImGui font is monospaced, so a caret line under a copy
        // of the formula points at the offending character.
        ImGui::PushStyleColor(ImGuiCol_Text, kErrorColor);
        ImGui::TextUnformatted(f.text.data());
        const std::string caret = std::string(f.error_position, ' ') + "^";
        ImGui::TextUnformatted(caret.c_str());
        ImGui::TextWrapped("column %zu: %s", f.error_position + 1, f.error.c_str());
        if (f.compiled) ImGui::TextWrapped("(still showing %s)", f.compiled->source().c_str());
        ImGui::PopStyleColor();
    }
    ImGui::Spacing();
    ImGui::PopID();
    return keep;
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
    ImGui::PushStyleColor(ImGuiCol_Text, style.Colors[ImGuiCol_TextDisabled]);
    ImGui::TextWrapped("Drag to pan, scroll to zoom, right-drag to zoom into a box, double-click to fit, "
                       "scroll over an axis to zoom only that axis.");
    ImGui::PopStyleColor();
}

void draw_syntax_help() {
    if (!ImGui::CollapsingHeader("Formula syntax")) return;
    ImGui::TextWrapped("Variable x; constants pi and e. Operators + - * / %% (floored modulo) and ^ or ** "
                       "(power, right associative: 2^3^2 = 512; -x^2 = -(x^2)). Products need '*': write 2*x.");
    if (ImGui::BeginTable("functions", 2, ImGuiTableFlags_RowBg)) {
        ImGui::TableSetupColumn("function", ImGuiTableColumnFlags_WidthFixed);
        ImGui::TableSetupColumn("meaning", ImGuiTableColumnFlags_WidthStretch);
        for (const equaplot::BuiltinInfo& b : equaplot::builtin_functions()) {
            ImGui::TableNextRow();
            ImGui::TableNextColumn();
            const char* args = b.arity == 1 ? "(v)" : (b.arity == 2 ? "(a, b)" : "(a, b, c)");
            ImGui::Text("%.*s%s", static_cast<int>(b.name.size()), b.name.data(), args);
            ImGui::TableNextColumn();
            ImGui::TextWrapped("%.*s", static_cast<int>(b.description.size()), b.description.data());
        }
        ImGui::EndTable();
    }
}

void draw_controls(App& app) {
    ImGui::SeparatorText("Functions of x");
    for (std::size_t i = 0; i < app.functions.size();) {
        if (draw_function_row(app.functions[i])) {
            ++i;
        } else {
            app.functions.erase(app.functions.begin() + static_cast<std::ptrdiff_t>(i));
        }
    }
    ImGui::BeginDisabled(app.functions.size() >= kMaxFunctions);
    if (ImGui::Button("+ Add function")) app.add("");
    ImGui::EndDisabled();

    ImGui::Spacing();
    draw_view_controls(app);
    ImGui::Spacing();
    draw_syntax_help();
}

void plot_curve(const char* label, const CachedCurve& c, const ImVec4& color, float weight) {
    if (c.xs.empty()) return;
    ImPlotSpec spec;
    spec.LineColor = color;
    spec.LineWeight = weight;
    ImPlot::PlotLine(label, c.xs.data(), c.ys.data(), static_cast<int>(c.xs.size()), spec);
}

void draw_plot(App& app) {
    if (!ImPlot::BeginPlot("##plot", ImVec2(-1.0f, -1.0f), ImPlotFlags_NoTitle)) return;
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
    axis_spec.LineColor = ImVec4(0.6f, 0.6f, 0.6f, 0.6f);
    axis_spec.Flags = ImPlotItemFlags_NoLegend | ImPlotItemFlags_NoFit;
    ImPlot::PlotInfLines("##y axis", &zero, 1, axis_spec);
    axis_spec.Flags |= ImPlotInfLinesFlags_Horizontal;
    ImPlot::PlotInfLines("##x axis", &zero, 1, axis_spec);

    equaplot::SamplingOptions function_options;
    equaplot::SamplingOptions derivative_options;
    derivative_options.jump_resolution = equaplot::kDerivativeJumpResolution;

    for (PlotFunction& f : app.functions) {
        if (!f.compiled || !f.visible) continue;
        const equaplot::RealFunction fn = *f.compiled;
        refresh(f.curve, fn, view, f.revision, function_options);
        const std::string label = f.compiled->source() + "##f" + std::to_string(f.id);
        plot_curve(label.c_str(), f.curve, f.color, 2.0f);

        if (f.show_derivative) {
            const equaplot::RealFunction derivative = [&fn](double x) { return equaplot::central_difference(fn, x); };
            refresh(f.derivative, derivative, view, f.revision, derivative_options);
            const std::string d_label = "d/dx " + f.compiled->source() + "##d" + std::to_string(f.id);
            ImVec4 faded = f.color;
            faded.w = 0.7f;
            plot_curve(d_label.c_str(), f.derivative, faded, 1.5f);
        }
    }
    ImPlot::EndPlot();
}

void draw_app(App& app) {
    const ImGuiViewport* viewport = ImGui::GetMainViewport();
    ImGui::SetNextWindowPos(viewport->WorkPos);
    ImGui::SetNextWindowSize(viewport->WorkSize);
    constexpr ImGuiWindowFlags flags = ImGuiWindowFlags_NoDecoration | ImGuiWindowFlags_NoMove |
                                       ImGuiWindowFlags_NoSavedSettings | ImGuiWindowFlags_NoBringToFrontOnFocus;
    ImGui::Begin("Equa Plot", nullptr, flags);
    const float panel_width = 25.0f * ImGui::GetFontSize();
    ImGui::BeginChild("controls", ImVec2(panel_width, 0.0f), ImGuiChildFlags_Borders | ImGuiChildFlags_ResizeX);
    draw_controls(app);
    ImGui::EndChild();
    ImGui::SameLine();
    draw_plot(app);
    ImGui::End();
}

void glfw_error(int code, const char* description) { std::fprintf(stderr, "GLFW error %d: %s\n", code, description); }

}  // namespace

int main(int argc, char** argv) {
    glfwSetErrorCallback(glfw_error);
    if (!glfwInit()) return 1;

    // OpenGL 3.3 core profile; forward compatibility is required on macOS.
    const char* glsl_version = "#version 150";
    glfwWindowHint(GLFW_CONTEXT_VERSION_MAJOR, 3);
    glfwWindowHint(GLFW_CONTEXT_VERSION_MINOR, 3);
    glfwWindowHint(GLFW_OPENGL_PROFILE, GLFW_OPENGL_CORE_PROFILE);
    glfwWindowHint(GLFW_OPENGL_FORWARD_COMPAT, GLFW_TRUE);

    GLFWmonitor* monitor = glfwGetPrimaryMonitor();
    const float scale = monitor != nullptr ? ImGui_ImplGlfw_GetContentScaleForMonitor(monitor) : 1.0f;
    GLFWwindow* window = glfwCreateWindow(static_cast<int>(1280 * scale), static_cast<int>(800 * scale), "Equa Plot",
                                          nullptr, nullptr);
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
    ImGui::StyleColorsDark();
    ImGuiStyle& style = ImGui::GetStyle();
    style.FrameRounding = 3.0f;
    style.ScaleAllSizes(scale);
    style.FontScaleDpi = scale;
    ImGui_ImplGlfw_InitForOpenGL(window, true);
    ImGui_ImplOpenGL3_Init(glsl_version);

    App app;
    for (int i = 1; i < argc && app.functions.size() < kMaxFunctions; ++i) app.add(argv[i]);
    if (app.functions.empty()) {
        app.add("sin(x)/x");
        app.add("tan(x)");
    }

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
        glClearColor(0.1f, 0.1f, 0.12f, 1.0f);
        glClear(GL_COLOR_BUFFER_BIT);
        ImGui_ImplOpenGL3_RenderDrawData(ImGui::GetDrawData());
        glfwSwapBuffers(window);
    }

    // Shut down in reverse order of creation: ImPlot's context before ImGui's.
    ImGui_ImplOpenGL3_Shutdown();
    ImGui_ImplGlfw_Shutdown();
    ImPlot::DestroyContext();
    ImGui::DestroyContext();
    glfwDestroyWindow(window);
    glfwTerminate();
    return 0;
}
