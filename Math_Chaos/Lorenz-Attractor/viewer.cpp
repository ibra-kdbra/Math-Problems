// viewer.cpp - animated 3D view of a Lorenz trajectory with OpenGL (fixed function) and GLUT.
//
//   ./lorenz [options]        keys are listed by ./lorenz --help and in the README
//
// SPDX-License-Identifier: MIT

#if defined(__APPLE__)
#define GL_SILENCE_DEPRECATION
#include <GLUT/glut.h>
#else
#define GL_GLEXT_PROTOTYPES 1
#include <GL/glut.h>
#include <GL/glext.h>
#endif

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <string>
#include <vector>

#include "lorenz.hpp"

namespace {

using lorenz::Method;
using lorenz::Vec3;

// ---------------------------------------------------------------------------------------------
// Settings and presets

enum class Draw { TriangleStrip, Points, LineStrip, Lines };
enum class Animation { Full, Growing, Trail };
enum class View { Figure, Graphs, Both };

constexpr int kMaxPoints = 1000000;
constexpr int kMinPoints = 100;
constexpr int kMaxSkip = 10;
constexpr int kTrailLength = 1000;
constexpr double kMinDt = 1e-6;
constexpr double kMaxDt = 0.1;

struct Preset {
    Vec3 start;
    double dt;
    int skip;
    int points;
    Draw draw;
    float opacity;
    Animation animation;
};

// Keys 1 to 5. All use sigma = 10, rho = 28, beta = 8/3. Presets 4 and 5 start 0.1 apart in every
// coordinate, to show two trajectories separating.
const Preset kPresets[5] = {
    {{1, -2, 1}, 0.001, 1, 50000, Draw::Points, 1.0f, Animation::Full},
    {{5, -30, 5}, 0.001, 2, 50000, Draw::Points, 0.2f, Animation::Full},
    {{0, 10, 0}, 0.005, 4, 100000, Draw::TriangleStrip, 0.08f, Animation::Growing},
    {{5, -30, 5}, 0.001, 1, 100000, Draw::LineStrip, 1.0f, Animation::Growing},
    {{5.1, -29.9, 5.1}, 0.001, 1, 100000, Draw::LineStrip, 1.0f, Animation::Trail},
};

const char* draw_name(Draw d) {
    switch (d) {
    case Draw::TriangleStrip: return "triangle strip";
    case Draw::Points: return "points";
    case Draw::LineStrip: return "line strip";
    case Draw::Lines: return "lines";
    }
    return "";
}

const char* animation_name(Animation a) {
    switch (a) {
    case Animation::Full: return "full graph";
    case Animation::Growing: return "start to current";
    case Animation::Trail: return "trail";
    }
    return "";
}

GLenum gl_primitive(Draw d) {
    switch (d) {
    case Draw::TriangleStrip: return GL_TRIANGLE_STRIP;
    case Draw::Points: return GL_POINTS;
    case Draw::LineStrip: return GL_LINE_STRIP;
    case Draw::Lines: return GL_LINES;
    }
    return GL_POINTS;
}

// ---------------------------------------------------------------------------------------------
// Application state (GLUT callbacks are plain functions, so it lives in one global object)

struct App {
    lorenz::Run run;
    std::vector<Vec3> path;   // the integrated trajectory
    bool diverged = false;    // integration produced a non-finite value (path cut there)

    // Render data: positions relative to the centre of the bounding box, and colours.
    std::vector<float> xyz, rgb;
    Vec3 centre, low, high;
    double radius = 1;

    GLuint buffers[2] = {0, 0};
    bool use_vbo = true;
    bool vbo_ready = false;

    Draw draw = Draw::Points;
    Animation animation = Animation::Full;
    View view = View::Figure;
    float opacity = 1.0f;

    bool playing = false;
    double cursor = 0;        // index of the animation head
    int speed = 60;           // points added per tick
    double zoom = 1.0;
    double yaw = 0, pitch = 10;  // degrees; yaw 0, pitch 0 looks along the y axis
    double spin = 0.2;        // auto-rotation, degrees per tick
    bool help = false;

    int width = 1024, height = 768;
    int drag_x = 0, drag_y = 0;
    bool dragging = false;

    int frames = 0, fps = 0, fps_clock = 0;
    std::string snapshot; // write the first frame to this PPM file and exit
};

App app;

// Blue at the start, red at the end.
void colour_at(double t, float* c) {
    c[0] = static_cast<float>(0.15 + 0.85 * t);
    c[1] = static_cast<float>(0.30 * (1.0 - t) + 0.15 * t + 0.25 * t * (1.0 - t));
    c[2] = static_cast<float>(1.0 - 0.85 * t);
}

std::size_t visible_count() { return app.path.size(); }

// Range [first, last) of points drawn this frame.
void visible_range(std::size_t& first, std::size_t& last) {
    const std::size_t n = visible_count();
    const std::size_t head = std::min(n, static_cast<std::size_t>(app.cursor) + 1);
    switch (app.animation) {
    case Animation::Full: first = 0; last = n; break;
    case Animation::Growing: first = 0; last = head; break;
    case Animation::Trail:
        last = head;
        first = last > kTrailLength ? last - kTrailLength : 0;
        break;
    }
}

void upload() {
    if (!app.use_vbo) return;
    if (app.buffers[0] == 0) glGenBuffers(2, app.buffers);
    glBindBuffer(GL_ARRAY_BUFFER, app.buffers[0]);
    glBufferData(GL_ARRAY_BUFFER, static_cast<GLsizeiptr>(app.xyz.size() * sizeof(float)), app.xyz.data(),
                 GL_STATIC_DRAW);
    glBindBuffer(GL_ARRAY_BUFFER, app.buffers[1]);
    glBufferData(GL_ARRAY_BUFFER, static_cast<GLsizeiptr>(app.rgb.size() * sizeof(float)), app.rgb.data(),
                 GL_STATIC_DRAW);
    glBindBuffer(GL_ARRAY_BUFFER, 0);
    app.vbo_ready = true;
}

// Integrates the trajectory again and rebuilds the render data.
void recompute() {
    app.path = lorenz::integrate(app.run);
    app.diverged = false;
    for (std::size_t i = 0; i < app.path.size(); ++i) {
        const Vec3& p = app.path[i];
        if (!std::isfinite(p.x) || !std::isfinite(p.y) || !std::isfinite(p.z) ||
            std::fabs(p.x) + std::fabs(p.y) + std::fabs(p.z) > 1e6) {
            app.path.resize(i);
            app.diverged = true;
            break;
        }
    }
    if (app.path.empty()) app.path.push_back(app.run.start);

    app.low = app.high = app.path.front();
    for (const Vec3& p : app.path) {
        app.low = {std::min(app.low.x, p.x), std::min(app.low.y, p.y), std::min(app.low.z, p.z)};
        app.high = {std::max(app.high.x, p.x), std::max(app.high.y, p.y), std::max(app.high.z, p.z)};
    }
    app.centre = 0.5 * (app.low + app.high);
    app.radius = std::max(1e-6, 0.5 * lorenz::norm(app.high - app.low));

    const std::size_t n = app.path.size();
    app.xyz.resize(3 * n);
    app.rgb.resize(3 * n);
    for (std::size_t i = 0; i < n; ++i) {
        const Vec3 q = app.path[i] - app.centre;
        app.xyz[3 * i] = static_cast<float>(q.x);
        app.xyz[3 * i + 1] = static_cast<float>(q.y);
        app.xyz[3 * i + 2] = static_cast<float>(q.z);
        colour_at(n > 1 ? static_cast<double>(i) / static_cast<double>(n - 1) : 0.0, &app.rgb[3 * i]);
    }
    app.vbo_ready = false;
    app.cursor = std::min(app.cursor, static_cast<double>(n - 1));
}

void load_preset(int index) {
    const Preset& p = kPresets[index];
    app.run.params = lorenz::Params{};
    app.run.start = p.start;
    app.run.dt = p.dt;
    app.run.skip = p.skip;
    app.run.points = p.points;
    app.draw = p.draw;
    app.opacity = p.opacity;
    app.animation = p.animation;
    app.cursor = 0;
    app.playing = p.animation != Animation::Full; // animated presets start playing
    recompute();
}

// ---------------------------------------------------------------------------------------------
// Drawing

void text(int x, int y, const std::string& s, void* font = GLUT_BITMAP_HELVETICA_12) {
    glRasterPos2i(x, y);
    for (const char c : s) glutBitmapCharacter(font, c);
}

// Pixel coordinates with the origin at the bottom left of the current viewport.
void pixel_projection(int w, int h) {
    glMatrixMode(GL_PROJECTION);
    glLoadIdentity();
    glOrtho(0, w, 0, h, -1, 1);
    glMatrixMode(GL_MODELVIEW);
    glLoadIdentity();
}

void draw_points(std::size_t first, std::size_t last) {
    if (last <= first) return;
    const auto count = static_cast<GLsizei>(last - first);
    if (app.use_vbo) {
        if (!app.vbo_ready) upload();
        glEnableClientState(GL_VERTEX_ARRAY);
        glEnableClientState(GL_COLOR_ARRAY);
        glBindBuffer(GL_ARRAY_BUFFER, app.buffers[0]);
        glVertexPointer(3, GL_FLOAT, 0, nullptr);
        glBindBuffer(GL_ARRAY_BUFFER, app.buffers[1]);
        glColorPointer(3, GL_FLOAT, 0, nullptr);
        glBindBuffer(GL_ARRAY_BUFFER, 0);
        glDrawArrays(gl_primitive(app.draw), static_cast<GLint>(first), count);
        glDisableClientState(GL_COLOR_ARRAY);
        glDisableClientState(GL_VERTEX_ARRAY);
    } else {
        // Immediate mode: the same vertices, one call per vertex.
        glBegin(gl_primitive(app.draw));
        for (std::size_t i = first; i < last; ++i) {
            glColor3fv(&app.rgb[3 * i]);
            glVertex3fv(&app.xyz[3 * i]);
        }
        glEnd();
    }
}

void draw_figure(int x, int y, int w, int h) {
    glViewport(x, y, w, h);
    const double aspect = static_cast<double>(w) / std::max(1, h);
    // Orthographic view showing at least 0.8 radius (half the bounding-box diagonal) in both
    // directions around the centre.
    const double r = 0.8 * app.radius / app.zoom;
    const double half_w = r * std::max(aspect, 1.0);
    const double half_h = r * std::max(1.0 / aspect, 1.0);
    glMatrixMode(GL_PROJECTION);
    glLoadIdentity();
    glOrtho(-half_w, half_w, -half_h, half_h, -10 * app.radius, 10 * app.radius);
    glMatrixMode(GL_MODELVIEW);
    glLoadIdentity();
    glRotated(app.pitch, 1, 0, 0);
    glRotated(app.yaw, 0, 1, 0);
    glRotated(-90, 1, 0, 0); // the z axis of the system points up on screen

    // Every vertex colour is blended with the global opacity as a constant alpha.
    glEnable(GL_BLEND);
    glBlendColor(0, 0, 0, app.opacity);
    glBlendFunc(GL_CONSTANT_ALPHA, GL_ONE_MINUS_CONSTANT_ALPHA);
    glPointSize(1.5f);
    std::size_t first = 0, last = 0;
    visible_range(first, last);
    draw_points(first, last);
    glDisable(GL_BLEND);

    // The two non-trivial equilibria C+ and C-, around which the wings spiral.
    glPointSize(5.0f);
    glBegin(GL_POINTS);
    glColor3f(0.85f, 0.85f, 0.85f);
    for (const Vec3& e : lorenz::equilibria(app.run.params)) {
        if (e.z == 0.0 && e.x == 0.0) continue; // skip the origin
        const Vec3 q = e - app.centre;
        glVertex3d(q.x, q.y, q.z);
    }
    // The animation head.
    if (app.animation != Animation::Full || app.playing) {
        const std::size_t head = std::min(app.path.size() - 1, static_cast<std::size_t>(app.cursor));
        glColor3f(1, 1, 1);
        glVertex3fv(&app.xyz[3 * head]);
    }
    glEnd();
}

// x(t), y(t) and z(t) of the visible part of the trajectory, one panel each.
void draw_graphs(int x, int y, int w, int h) {
    std::size_t first = 0, last = 0;
    visible_range(first, last);
    const char* names[3] = {"x(t)", "y(t)", "z(t)"};
    const double lows[3] = {app.low.x, app.low.y, app.low.z};
    const double highs[3] = {app.high.x, app.high.y, app.high.z};
    const int panel_h = h / 3;
    const std::size_t n = app.path.size();
    for (int k = 0; k < 3; ++k) {
        const int py = y + h - (k + 1) * panel_h;
        glViewport(x, py, w, panel_h);
        pixel_projection(w, panel_h);
        const double left = 8, right = w - 8, bottom = 8, top = panel_h - 22;

        glColor3f(0.35f, 0.35f, 0.4f);
        glBegin(GL_LINE_LOOP);
        glVertex2d(left, bottom);
        glVertex2d(right, bottom);
        glVertex2d(right, top);
        glVertex2d(left, top);
        glEnd();
        glColor3f(0.8f, 0.8f, 0.85f);
        char label[96];
        std::snprintf(label, sizeof label, "%s   [%.1f, %.1f]", names[k], lows[k], highs[k]);
        text(static_cast<int>(left), panel_h - 16, label);

        if (last <= first + 1 || n < 2) continue;
        // Points are grouped by pixel column; each column contributes its minimum and maximum, so
        // fast oscillations show up as a filled band instead of an aliased sample.
        const double span = std::max(1e-9, highs[k] - lows[k]);
        const double columns = std::max(1.0, right - left);
        auto value = [k](const Vec3& p) { return k == 0 ? p.x : (k == 1 ? p.y : p.z); };
        auto screen_x = [&](std::size_t i) {
            return left + (right - left) * static_cast<double>(i) / static_cast<double>(n - 1);
        };
        auto screen_y = [&](double v) { return bottom + (top - bottom) * (v - lows[k]) / span; };
        glBegin(GL_LINE_STRIP);
        std::size_t i = first;
        while (i < last) {
            const auto column = static_cast<long>((screen_x(i) - left) / (right - left) * columns);
            double lo = value(app.path[i]), hi = lo;
            const std::size_t start = i;
            while (i < last && static_cast<long>((screen_x(i) - left) / (right - left) * columns) == column) {
                lo = std::min(lo, value(app.path[i]));
                hi = std::max(hi, value(app.path[i]));
                ++i;
            }
            glColor3fv(&app.rgb[3 * start]);
            glVertex2d(screen_x(start), screen_y(lo));
            glVertex2d(screen_x(start), screen_y(hi));
        }
        glEnd();
    }
}

// Time covered by the trajectory as drawn (shorter than requested when it diverged).
double shown_duration() {
    const double steps = static_cast<double>(app.path.size() - 1) * (app.run.skip + 1);
    return steps * app.run.dt;
}

void draw_status() {
    glViewport(0, 0, app.width, app.height);
    pixel_projection(app.width, app.height);
    char line1[256], line2[256];
    char fps[16] = "-- fps";
    if (app.fps > 0) std::snprintf(fps, sizeof fps, "%d fps", app.fps);
    std::snprintf(line1, sizeof line1, "%s | %s | %zu points%s | skip %d | dt %g | T %.2f | %s | %s",
                  fps, std::string(lorenz::method_name(app.run.method)).c_str(), app.path.size(),
                  app.diverged ? " (diverged)" : "", app.run.skip, app.run.dt, shown_duration(),
                  app.playing ? "playing" : "paused", app.use_vbo ? "VBO" : "immediate");
    std::snprintf(line2, sizeof line2,
                  "sigma %.4g | rho %.4g | beta %.4g | start (%g, %g, %g) | %s, %s, opacity %.2f | ? for keys",
                  app.run.params.sigma, app.run.params.rho, app.run.params.beta, app.run.start.x, app.run.start.y,
                  app.run.start.z, draw_name(app.draw), animation_name(app.animation), app.opacity);
    glColor3f(0.9f, 0.9f, 0.9f);
    text(10, 26, line1);
    text(10, 10, line2);

    if (!app.help) return;
    static const char* lines[] = {
        "Space  play / pause            Esc  quit",
        "1-5    presets                 mouse drag  rotate, wheel  zoom",
        "+ / -  zoom in / out           y    restart animation",
        "a / z  sigma x1.2 / /1.2       u    animation: full, start to current, trail",
        "s / x  beta  x1.2 / /1.2       o    draw: triangle strip, points, line strip, lines",
        "d / c  rho   x1.2 / /1.2       p    view: 3D, x/y/z graphs, both",
        "f / v  dt x2 / /2              k / l  auto-rotation faster / slower",
        "g / b  points x2 / /2          , / .  opacity -0.1 / +0.1",
        "h / n  skip x2 / /2            m    VBO / immediate-mode drawing",
        "i      next integrator         r / t  animation slower / faster",
        "?      hide this help",
    };
    const int rows = static_cast<int>(sizeof lines / sizeof lines[0]);
    const int top = app.height - 20;
    glEnable(GL_BLEND);
    glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
    glColor4f(0.05f, 0.05f, 0.08f, 0.85f);
    glRectd(10, top - rows * 16 - 10, 560, top + 6);
    glDisable(GL_BLEND);
    glColor3f(1.0f, 0.95f, 0.7f);
    for (int i = 0; i < rows; ++i) text(20, top - 10 - i * 16, lines[i], GLUT_BITMAP_8_BY_13);
}

void write_snapshot() {
    std::vector<unsigned char> pixels(static_cast<std::size_t>(app.width) * static_cast<std::size_t>(app.height) * 3);
    glPixelStorei(GL_PACK_ALIGNMENT, 1);
    glReadBuffer(GL_BACK);
    glReadPixels(0, 0, app.width, app.height, GL_RGB, GL_UNSIGNED_BYTE, pixels.data());
    std::ofstream f(app.snapshot, std::ios::binary);
    if (!f) {
        std::fprintf(stderr, "lorenz: cannot write %s\n", app.snapshot.c_str());
        std::exit(1);
    }
    f << "P6\n" << app.width << ' ' << app.height << "\n255\n";
    const std::size_t row = static_cast<std::size_t>(app.width) * 3;
    for (int y = app.height - 1; y >= 0; --y) { // OpenGL rows start at the bottom
        f.write(reinterpret_cast<const char*>(&pixels[static_cast<std::size_t>(y) * row]), static_cast<std::streamsize>(row));
    }
    f.close();
    if (!f) {
        std::fprintf(stderr, "lorenz: error writing %s\n", app.snapshot.c_str());
        std::exit(1);
    }
    std::printf("wrote %s (%d x %d)\n", app.snapshot.c_str(), app.width, app.height);
    std::exit(0);
}

void display() {
    glClearColor(0.02f, 0.02f, 0.04f, 1);
    glClear(GL_COLOR_BUFFER_BIT);
    const int status_h = 40;
    const int h = std::max(1, app.height - status_h);
    switch (app.view) {
    case View::Figure: draw_figure(0, status_h, app.width, h); break;
    case View::Graphs: draw_graphs(0, status_h, app.width, h); break;
    case View::Both: {
        const int split = app.width * 3 / 5;
        draw_figure(0, status_h, split, h);
        draw_graphs(split, status_h, app.width - split, h);
        break;
    }
    }
    draw_status();

    if (!app.snapshot.empty()) {
        glFinish();
        write_snapshot();
    }
    glutSwapBuffers();

    ++app.frames;
    const int now = glutGet(GLUT_ELAPSED_TIME);
    if (now - app.fps_clock >= 1000) {
        app.fps = app.frames * 1000 / (now - app.fps_clock);
        app.frames = 0;
        app.fps_clock = now;
    }
}

// ---------------------------------------------------------------------------------------------
// Input and animation

void tick(int) {
    if (app.playing && app.path.size() > 1) {
        const double end = static_cast<double>(app.path.size() - 1);
        app.cursor += app.speed;
        if (app.cursor >= end) {
            if (app.animation == Animation::Growing) {
                app.cursor = end; // hold the finished picture
                app.playing = false;
            } else {
                app.cursor = 0; // trail and head marker loop
            }
        }
    }
    app.yaw = std::fmod(app.yaw + app.spin, 360.0);
    glutPostRedisplay();
    glutTimerFunc(16, tick, 0);
}

void scale(double& value, double factor) {
    value *= factor;
    recompute();
}

void keyboard(unsigned char key, int, int) {
    lorenz::Run& r = app.run;
    switch (key) {
    case 27: std::exit(0);
    case ' ':
        if (!app.playing && app.animation == Animation::Growing &&
            static_cast<std::size_t>(app.cursor) + 1 >= app.path.size()) {
            app.cursor = 0; // replay a finished animation
        }
        app.playing = !app.playing;
        break;
    case '1': case '2': case '3': case '4': case '5': load_preset(key - '1'); break;
    case '+': case '=': app.zoom *= 1.1; break;
    case '-': case '_': app.zoom /= 1.1; break;
    case 'a': scale(r.params.sigma, 1.2); break;
    case 'z': scale(r.params.sigma, 1 / 1.2); break;
    case 's': scale(r.params.beta, 1.2); break;
    case 'x': scale(r.params.beta, 1 / 1.2); break;
    case 'd': scale(r.params.rho, 1.2); break;
    case 'c': scale(r.params.rho, 1 / 1.2); break;
    case 'f': r.dt = std::min(kMaxDt, r.dt * 2); recompute(); break;
    case 'v': r.dt = std::max(kMinDt, r.dt / 2); recompute(); break;
    case 'g': r.points = std::min(kMaxPoints, r.points * 2); recompute(); break;
    case 'b': r.points = std::max(kMinPoints, r.points / 2); recompute(); break;
    case 'h': r.skip = std::min(kMaxSkip, std::max(1, r.skip * 2)); recompute(); break;
    case 'n': r.skip /= 2; recompute(); break;
    case 'i': r.method = lorenz::next_method(r.method); recompute(); break;
    case 'r': app.speed = std::max(1, app.speed - 1); break;
    case 't': app.speed += 1; break;
    case 'y': app.cursor = 0; app.playing = true; break;
    case 'u': app.animation = static_cast<Animation>((static_cast<int>(app.animation) + 1) % 3); break;
    case 'o': app.draw = static_cast<Draw>((static_cast<int>(app.draw) + 1) % 4); break;
    case 'p': app.view = static_cast<View>((static_cast<int>(app.view) + 1) % 3); break;
    case 'k': app.spin += 0.1; break;
    case 'l': app.spin -= 0.1; break;
    case ',': case '<': app.opacity = std::max(0.02f, app.opacity - 0.1f); break;
    case '.': case '>': app.opacity = std::min(1.0f, app.opacity + 0.1f); break;
    case 'm': app.use_vbo = !app.use_vbo; app.vbo_ready = false; break;
    case '?': app.help = !app.help; break;
    default: return;
    }
    glutPostRedisplay();
}

void mouse(int button, int state, int x, int y) {
    if (button == GLUT_LEFT_BUTTON) {
        app.dragging = state == GLUT_DOWN;
        app.drag_x = x;
        app.drag_y = y;
    } else if (state == GLUT_DOWN && (button == 3 || button == 4)) { // wheel up / down
        app.zoom *= button == 3 ? 1.1 : 1 / 1.1;
    }
}

void motion(int x, int y) {
    if (!app.dragging) return;
    app.yaw += 0.4 * (x - app.drag_x);
    app.pitch = std::clamp(app.pitch + 0.4 * (y - app.drag_y), -90.0, 90.0);
    app.drag_x = x;
    app.drag_y = y;
    glutPostRedisplay();
}

void reshape(int w, int h) {
    app.width = std::max(1, w);
    app.height = std::max(1, h);
}

// ---------------------------------------------------------------------------------------------
// Command line

void usage() {
    std::printf(
        "usage: lorenz [options]\n"
        "  --preset N          start from preset 1-5 (default 1)\n"
        "  --method NAME       Euler, EulerMod, RungeKutta2, RungeKutta3 (default), RungeKutta4 or RKF45\n"
        "  --sigma S --rho R --beta B      parameters (default 10, 28, 8/3)\n"
        "  --start X,Y,Z       initial point\n"
        "  --dt H --skip K --points N      step size, steps skipped between points, number of points\n"
        "  --view 3d|graphs|both            what to show\n"
        "  --yaw DEG --pitch DEG --spin DEG  view angles and auto-rotation per frame\n"
        "  --size WxH          window size (default 1024x768)\n"
        "  --snapshot FILE     render the whole trajectory once, save it as a PPM image and exit\n"
        "Press ? in the window for the list of keys.\n");
}

bool parse_number(const char* s, double& out) {
    char* end = nullptr;
    out = std::strtod(s, &end);
    return end != s && *end == '\0' && std::isfinite(out);
}

// Applies the options to the global state; returns false (after a message) on a bad option.
bool parse_options(int argc, char** argv) {
    int preset = 1;
    // The preset is applied first so that the other options can override it.
    for (int i = 1; i + 1 < argc; ++i) {
        if (std::strcmp(argv[i], "--preset") == 0) preset = std::atoi(argv[i + 1]);
    }
    if (preset < 1 || preset > 5) {
        std::fprintf(stderr, "lorenz: --preset must be 1 to 5\n");
        return false;
    }
    load_preset(preset - 1);

    for (int i = 1; i < argc; ++i) {
        const std::string opt = argv[i];
        if (opt == "--help" || opt == "-h") {
            usage();
            std::exit(0);
        }
        if (i + 1 >= argc) {
            std::fprintf(stderr, "lorenz: unknown option or missing value: %s\n", opt.c_str());
            return false;
        }
        const char* value = argv[++i];
        double v = 0;
        bool ok = true;
        if (opt == "--preset") {
            // handled above
        } else if (opt == "--method") {
            ok = lorenz::method_from_name(value, app.run.method);
        } else if (opt == "--sigma") {
            ok = parse_number(value, app.run.params.sigma);
        } else if (opt == "--rho") {
            ok = parse_number(value, app.run.params.rho);
        } else if (opt == "--beta") {
            ok = parse_number(value, app.run.params.beta);
        } else if (opt == "--start") {
            ok = std::sscanf(value, "%lf,%lf,%lf", &app.run.start.x, &app.run.start.y, &app.run.start.z) == 3;
        } else if (opt == "--dt") {
            ok = parse_number(value, v) && v >= kMinDt && v <= kMaxDt;
            app.run.dt = v;
        } else if (opt == "--skip") {
            ok = parse_number(value, v) && v >= 0 && v <= kMaxSkip;
            app.run.skip = static_cast<int>(v);
        } else if (opt == "--points") {
            ok = parse_number(value, v) && v >= 2 && v <= kMaxPoints;
            app.run.points = static_cast<int>(v);
        } else if (opt == "--view") {
            const std::string s = value;
            ok = s == "3d" || s == "graphs" || s == "both";
            app.view = s == "graphs" ? View::Graphs : (s == "both" ? View::Both : View::Figure);
        } else if (opt == "--yaw") {
            ok = parse_number(value, app.yaw);
        } else if (opt == "--pitch") {
            ok = parse_number(value, app.pitch);
        } else if (opt == "--spin") {
            ok = parse_number(value, app.spin);
        } else if (opt == "--size") {
            ok = std::sscanf(value, "%dx%d", &app.width, &app.height) == 2 && app.width >= 200 && app.height >= 150 &&
                 app.width <= 8192 && app.height <= 8192;
        } else if (opt == "--snapshot") {
            app.snapshot = value;
        } else {
            std::fprintf(stderr, "lorenz: unknown option %s (see --help)\n", opt.c_str());
            return false;
        }
        if (!ok) {
            std::fprintf(stderr, "lorenz: bad value for %s: %s\n", opt.c_str(), value);
            return false;
        }
    }
    recompute();
    if (!app.snapshot.empty()) {
        app.cursor = static_cast<double>(app.path.size() - 1); // show the finished trajectory
        app.playing = false;
    }
    return true;
}

} // namespace

int main(int argc, char** argv) {
    glutInit(&argc, argv); // removes the X11 options it understands
    if (!parse_options(argc, argv)) return 1;

    glutInitDisplayMode(GLUT_DOUBLE | GLUT_RGBA);
    glutInitWindowSize(app.width, app.height);
    glutCreateWindow("Lorenz attractor");

    glutDisplayFunc(display);
    glutReshapeFunc(reshape);
    glutKeyboardFunc(keyboard);
    glutMouseFunc(mouse);
    glutMotionFunc(motion);
    if (app.snapshot.empty()) glutTimerFunc(16, tick, 0);

    app.fps_clock = glutGet(GLUT_ELAPSED_TIME);
    std::printf("Lorenz attractor: %zu points with %s. Press ? in the window for the keys, Esc to quit.\n",
                app.path.size(), std::string(lorenz::method_name(app.run.method)).c_str());
    glutMainLoop();
    return 0;
}
