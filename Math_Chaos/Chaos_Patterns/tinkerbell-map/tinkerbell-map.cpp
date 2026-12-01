// Tinkerbell map: plots an orbit of the map with OpenGL (GLFW window), coloured from red (first points)
// to blue (last points). The view fits the whole orbit and keeps its aspect ratio when the window is resized.
// Mouse: drag with the left button to pan, scroll to zoom; press R to reset the view.
//   tinkerbell-map [--points N] [--frames N]
//     --points  number of orbit points (default 100000)
//     --frames  close after this many frames (default 0: run until the window is closed)

#include <GLFW/glfw3.h>

#include <cmath>
#include <cstdio>
#include <vector>

#include "../common/options.h"
#include "tinkerbell.h"

static const char USAGE[] =
    "usage: tinkerbell-map [--points N] [--frames N]\n"
    "  --points  number of orbit points, starting from (-0.72, -0.64) (default 100000)\n"
    "  --frames  close the window after this many frames (default 0: run until it is closed)\n"
    "Drag with the left mouse button to pan, scroll to zoom, press R to reset the view.\n";

struct ViewState {
    tinkerbell::Box box{};
    double zoom = 1.0;
    double pan_x = 0.0;
    double pan_y = 0.0;
    bool dragging = false;
    double last_x = 0.0;
    double last_y = 0.0;
};

static tinkerbell::View current_view(GLFWwindow* window, const ViewState& state) {
    int width = 0, height = 0;
    glfwGetFramebufferSize(window, &width, &height);
    const double aspect = height > 0 ? static_cast<double>(width) / height : 1.0;
    return tinkerbell::fit(state.box, aspect, 0.05, state.zoom, state.pan_x, state.pan_y);
}

static void on_scroll(GLFWwindow* window, double, double offset) {
    auto* state = static_cast<ViewState*>(glfwGetWindowUserPointer(window));
    state->zoom *= std::pow(1.15, offset);
}

static void on_key(GLFWwindow* window, int key, int, int action, int) {
    auto* state = static_cast<ViewState*>(glfwGetWindowUserPointer(window));
    if (key == GLFW_KEY_R && action == GLFW_PRESS) {
        state->zoom = 1.0;
        state->pan_x = state->pan_y = 0.0;
    }
}

static void on_mouse_button(GLFWwindow* window, int button, int action, int) {
    auto* state = static_cast<ViewState*>(glfwGetWindowUserPointer(window));
    if (button != GLFW_MOUSE_BUTTON_LEFT) return;
    state->dragging = action == GLFW_PRESS;
    glfwGetCursorPos(window, &state->last_x, &state->last_y);
}

static void on_cursor(GLFWwindow* window, double x, double y) {
    auto* state = static_cast<ViewState*>(glfwGetWindowUserPointer(window));
    if (!state->dragging) return;
    int width = 0, height = 0;
    glfwGetWindowSize(window, &width, &height);
    if (width > 0 && height > 0) {
        const tinkerbell::View view = current_view(window, *state);
        // move the picture with the cursor: shift the view the other way
        state->pan_x -= (x - state->last_x) / width * (view.right - view.left);
        state->pan_y += (y - state->last_y) / height * (view.top - view.bottom);
    }
    state->last_x = x;
    state->last_y = y;
}

int main(int argc, char** argv) {
    const chaos::Options options(argc, argv, {"points", "frames"}, USAGE);
    const int count = static_cast<int>(options.integer("points", 100000, 1, 100000000));
    const long long frames = options.integer("frames", 0, 0, 1000000000);

    const std::vector<tinkerbell::Point> points = tinkerbell::orbit({-0.72f, -0.64f}, count);

    if (!glfwInit()) {
        std::fprintf(stderr, "Failed to initialize GLFW\n");
        return 1;
    }
    GLFWwindow* window = glfwCreateWindow(800, 600, "Tinkerbell map", nullptr, nullptr);
    if (!window) {
        std::fprintf(stderr, "Failed to create GLFW window\n");
        glfwTerminate();
        return 1;
    }
    glfwMakeContextCurrent(window);

    ViewState state;
    state.box = tinkerbell::bounds(points);
    glfwSetWindowUserPointer(window, &state);
    glfwSetScrollCallback(window, on_scroll);
    glfwSetKeyCallback(window, on_key);
    glfwSetMouseButtonCallback(window, on_mouse_button);
    glfwSetCursorPosCallback(window, on_cursor);

    for (long long frame = 0; !glfwWindowShouldClose(window) && (frames == 0 || frame < frames); ++frame) {
        // The projection is recomputed every frame, so resizing keeps the aspect ratio
        int width = 0, height = 0;
        glfwGetFramebufferSize(window, &width, &height);
        glViewport(0, 0, width, height);
        const tinkerbell::View view = current_view(window, state);
        glMatrixMode(GL_PROJECTION);
        glLoadIdentity();
        glOrtho(view.left, view.right, view.bottom, view.top, -1.0, 1.0);
        glMatrixMode(GL_MODELVIEW);
        glLoadIdentity();

        glClear(GL_COLOR_BUFFER_BIT);
        glBegin(GL_POINTS);
        for (std::size_t i = 0; i < points.size(); ++i) {
            const float t = points.size() > 1 ? static_cast<float>(i) / static_cast<float>(points.size() - 1) : 0.0f;
            glColor3f(1 - t, 0, t);  // red to blue
            glVertex2f(points[i].x, points[i].y);
        }
        glEnd();

        glfwSwapBuffers(window);
        glfwPollEvents();
    }

    glfwDestroyWindow(window);
    glfwTerminate();
    return 0;
}
