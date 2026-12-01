package particlelife;

import imgui.ImDrawList;
import imgui.ImColor;
import imgui.ImGui;
import imgui.ImGuiIO;
import imgui.gl3.ImGuiImplGl3;
import imgui.glfw.ImGuiImplGlfw;
import org.lwjgl.glfw.GLFWErrorCallback;
import org.lwjgl.glfw.GLFWVidMode;
import org.lwjgl.opengl.GL;
import org.lwjgl.system.MemoryStack;
import particlelife.gfx.Camera;
import particlelife.gfx.ParticleRenderer;
import particlelife.gfx.Screenshot;
import particlelife.gfx.TrailBuffer;
import particlelife.gui.ControlPanel;
import particlelife.gui.Tool;
import particlelife.sim.Simulation;

import java.io.IOException;
import java.nio.IntBuffer;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;

import static org.lwjgl.glfw.Callbacks.glfwFreeCallbacks;
import static org.lwjgl.glfw.GLFW.*;
import static org.lwjgl.system.MemoryUtil.NULL;

/** The window: GLFW events, the frame loop, OpenGL drawing and the Dear ImGui panel. */
public final class App implements AutoCloseable {

    /** Particles added per frame while the spawn tool is held. */
    private static final int SPAWN_PER_FRAME = 12;
    private static final double SCROLL_ZOOM = 1.15;

    private final Session session;
    private final Options options;
    private final Camera camera;
    private final ImGuiImplGlfw imguiGlfw = new ImGuiImplGlfw();
    private final ImGuiImplGl3 imguiGl3 = new ImGuiImplGl3();

    private long window = NULL;
    private ParticleRenderer particleRenderer;
    private TrailBuffer trailBuffer;
    private ControlPanel panel;
    private boolean imguiReady;

    private double mouseX;
    private double mouseY;
    private boolean toolHeld;
    private double toolX;
    private double toolY;
    private boolean panning;
    private boolean fullscreen;
    private final int[] windowed = new int[4];
    private boolean screenshotRequested;
    private double physicsMillis;

    public App(Session session, Options options) {
        this.session = session;
        this.options = options;
        this.camera = new Camera(session.params.worldSize());
    }

    /** Opens the window and runs until it is closed (or the frame limit is reached). */
    public void run() throws IOException {
        open();
        loop();
    }

    private void open() {
        GLFWErrorCallback.createPrint(System.err).set();
        // On an X11-only display (e.g. Xvfb) skip probing for Wayland, which only prints noise.
        if (System.getenv("WAYLAND_DISPLAY") == null && System.getenv("DISPLAY") != null
                && glfwPlatformSupported(GLFW_PLATFORM_X11)) {
            glfwInitHint(GLFW_PLATFORM, GLFW_PLATFORM_X11);
        }
        if (!glfwInit()) {
            throw new IllegalStateException("GLFW could not be initialised (is a display available?)");
        }
        glfwDefaultWindowHints();
        glfwWindowHint(GLFW_VISIBLE, GLFW_FALSE);
        glfwWindowHint(GLFW_CONTEXT_VERSION_MAJOR, 3);
        glfwWindowHint(GLFW_CONTEXT_VERSION_MINOR, 3);
        glfwWindowHint(GLFW_OPENGL_PROFILE, GLFW_OPENGL_CORE_PROFILE);
        glfwWindowHint(GLFW_OPENGL_FORWARD_COMPAT, GLFW_TRUE);
        window = glfwCreateWindow(options.width, options.height, "Particle Life", NULL, NULL);
        if (window == NULL) {
            throw new IllegalStateException("could not create a window with OpenGL 3.3 (core profile)");
        }
        glfwMakeContextCurrent(window);
        GL.createCapabilities();
        glfwSwapInterval(1);

        // Our callbacks first: ImGui's backend installs its own and forwards to these.
        glfwSetKeyCallback(window, (w, key, scancode, action, mods) -> onKey(key, action, mods));
        glfwSetCharCallback(window, (w, codepoint) -> onChar(codepoint));
        glfwSetMouseButtonCallback(window, (w, button, action, mods) -> onMouseButton(button, action));
        glfwSetCursorPosCallback(window, (w, x, y) -> onCursor(x, y));
        glfwSetScrollCallback(window, (w, dx, dy) -> onScroll(dx, dy));

        ImGui.createContext();
        ImGuiIO io = ImGui.getIO();
        io.setIniFilename(null); // do not write imgui.ini into the working directory
        ImGui.styleColorsDark();
        imguiGlfw.init(window, true);
        imguiGl3.init("#version 330 core");
        imguiReady = true;

        particleRenderer = new ParticleRenderer();
        trailBuffer = new TrailBuffer();
        panel = new ControlPanel(session);
        session.setClipboard(new Session.Clipboard() {
            @Override
            public String get() {
                String text = glfwGetClipboardString(window);
                return text == null ? "" : text;
            }

            @Override
            public void set(String text) {
                glfwSetClipboardString(window, text);
            }
        });
        glfwShowWindow(window);
    }

    private void loop() throws IOException {
        int frame = 0;
        double last = glfwGetTime();
        while (!glfwWindowShouldClose(window)) {
            glfwPollEvents();
            double now = glfwGetTime();
            double frameSeconds = Math.min(0.1, now - last);
            last = now;

            int[] win = size(true);
            int[] fb = size(false);
            camera.setWindow(win[0], win[1]);
            keyboardPan(frameSeconds);
            applyTool();

            long t0 = System.nanoTime();
            long stepsBefore = session.sim.steps();
            session.advance();
            long steps = session.sim.steps() - stepsBefore;
            if (steps > 0) {
                double ms = (System.nanoTime() - t0) / 1e6 / steps;
                physicsMillis = physicsMillis == 0 ? ms : 0.9 * physicsMillis + 0.1 * ms;
            }
            if (session.params.wrap()) {
                camera.wrapCentre();
            }

            trailBuffer.begin(fb[0], fb[1], session.render);
            particleRenderer.draw(session.sim, camera, session.render, session.typeColours());
            trailBuffer.present(fb[0], fb[1]);

            imguiGl3.newFrame();
            imguiGlfw.newFrame();
            ImGui.newFrame();
            overlay();
            panel.draw(physicsMillis, ImGui.getIO().getFramerate());
            ImGui.render();
            imguiGl3.renderDrawData(ImGui.getDrawData());

            frame++;
            boolean finalFrame = options.frames > 0 && frame >= options.frames;
            if (screenshotRequested) {
                screenshotRequested = false;
                Path file = Path.of("particle-life-"
                        + LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss")) + ".png");
                Screenshot.save(file, fb[0], fb[1]);
                session.say("saved " + file);
            }
            if (finalFrame && options.screenshot != null) {
                Screenshot.save(options.screenshot, fb[0], fb[1]);
                System.out.println("saved " + options.screenshot);
            }
            glfwSwapBuffers(window);
            if (finalFrame) {
                break;
            }
        }
    }

    /** Window size (logical pixels) or framebuffer size (device pixels). */
    private int[] size(boolean logical) {
        try (MemoryStack stack = MemoryStack.stackPush()) {
            IntBuffer w = stack.mallocInt(1);
            IntBuffer h = stack.mallocInt(1);
            if (logical) {
                glfwGetWindowSize(window, w, h);
            } else {
                glfwGetFramebufferSize(window, w, h);
            }
            return new int[]{Math.max(1, w.get(0)), Math.max(1, h.get(0))};
        }
    }

    /** World border and cursor circle, drawn behind the panel. */
    private void overlay() {
        ImDrawList dl = ImGui.getBackgroundDrawList();
        double size = session.params.worldSize();
        if (session.render.border) {
            int colour = session.params.wrap() ? ImColor.rgba(1f, 1f, 1f, 0.10f) : ImColor.rgba(1f, 1f, 1f, 0.35f);
            dl.addRect((float) camera.toScreenX(0), (float) camera.toScreenY(0),
                    (float) camera.toScreenX(size), (float) camera.toScreenY(size), colour);
        }
        boolean overPanel = ImGui.getIO().getWantCaptureMouse();
        if (toolHeld || !overPanel) {
            float r = (float) (session.cursorRadius * camera.scale());
            int colour = switch (session.tool) {
                case DRAG -> ImColor.rgba(1f, 1f, 1f, 0.45f);
                case SPAWN -> ImColor.rgba(0.4f, 1f, 0.5f, 0.6f);
                case ERASE -> ImColor.rgba(1f, 0.4f, 0.4f, 0.6f);
            };
            dl.addCircle((float) mouseX, (float) mouseY, r, colour, 48, toolHeld ? 2f : 1f);
        }
    }

    private void applyTool() {
        if (!toolHeld) {
            return;
        }
        Simulation sim = session.sim;
        double wx = camera.toWorldX(mouseX);
        double wy = camera.toWorldY(mouseY);
        switch (session.tool) {
            case DRAG -> {
                if (wx != toolX || wy != toolY) {
                    sim.push(toolX, toolY, session.cursorRadius, wx - toolX, wy - toolY);
                }
            }
            case SPAWN -> sim.spawn(wx, wy, session.cursorRadius, SPAWN_PER_FRAME, session.brushType);
            case ERASE -> sim.erase(wx, wy, session.cursorRadius);
        }
        toolX = wx;
        toolY = wy;
    }

    private void keyboardPan(double seconds) {
        if (ImGui.getIO().getWantCaptureKeyboard()) {
            return;
        }
        double speed = 0.6 * Math.min(camera.width(), camera.height()) * seconds;
        double dx = 0;
        double dy = 0;
        if (glfwGetKey(window, GLFW_KEY_LEFT) == GLFW_PRESS) {
            dx -= speed;
        }
        if (glfwGetKey(window, GLFW_KEY_RIGHT) == GLFW_PRESS) {
            dx += speed;
        }
        if (glfwGetKey(window, GLFW_KEY_UP) == GLFW_PRESS) {
            dy -= speed;
        }
        if (glfwGetKey(window, GLFW_KEY_DOWN) == GLFW_PRESS) {
            dy += speed;
        }
        if (dx != 0 || dy != 0) {
            camera.panPixels(dx, dy);
        }
    }

    // ------------------------------------------------------------------ input callbacks

    private void onKey(int key, int action, int mods) {
        if (action != GLFW_PRESS || !imguiReady || ImGui.getIO().getWantCaptureKeyboard()) {
            return;
        }
        boolean command = (mods & (GLFW_MOD_CONTROL | GLFW_MOD_SUPER)) != 0;
        if (command && key == GLFW_KEY_C) {
            session.copyMatrix();
        } else if (command && key == GLFW_KEY_V) {
            session.pasteMatrix();
        } else if (key == GLFW_KEY_F11) {
            toggleFullscreen();
        } else if (key == GLFW_KEY_F12) {
            screenshotRequested = true;
        }
    }

    /** Printable shortcuts use characters, so they follow the keyboard layout. */
    private void onChar(int codepoint) {
        if (!imguiReady || ImGui.getIO().getWantCaptureKeyboard()) {
            return;
        }
        switch (codepoint) {
            case ' ' -> session.togglePause();
            case 'n' -> session.stepOnce();
            case 'm' -> session.newMatrix();
            case 'r' -> session.cyclePreset(1);
            case 'R' -> session.cyclePreset(-1);
            case 'p' -> session.resetPositions();
            case 'x' -> session.cycleLayout(1);
            case 'X' -> session.cycleLayout(-1);
            case 't' -> session.resetTypes();
            case 'v' -> session.cycleLaw(1);
            case 'V' -> session.cycleLaw(-1);
            case 's' -> session.cycleStyle(1);
            case 'S' -> session.cycleStyle(-1);
            case 'l' -> session.cyclePalette(1);
            case 'L' -> session.cyclePalette(-1);
            case 'w' -> session.toggleWrap();
            case 'c' -> {
                session.toggleTrails();
                trailBuffer.clear();
            }
            case 'h' -> session.showPanel = !session.showPanel;
            case 'z' -> camera.reset();
            case 'Z' -> camera.fill();
            case '+', '=' -> camera.zoomAt(SCROLL_ZOOM, 0.5 * camera.width(), 0.5 * camera.height());
            case '-' -> camera.zoomAt(1 / SCROLL_ZOOM, 0.5 * camera.width(), 0.5 * camera.height());
            case '1' -> session.tool = Tool.DRAG;
            case '2' -> session.tool = Tool.SPAWN;
            case '3' -> session.tool = Tool.ERASE;
            default -> {
                // not a shortcut
            }
        }
    }

    private void onMouseButton(int button, int action) {
        if (!imguiReady) {
            return;
        }
        if (action == GLFW_PRESS) {
            if (ImGui.getIO().getWantCaptureMouse()) {
                return;
            }
            if (button == GLFW_MOUSE_BUTTON_LEFT) {
                toolHeld = true;
                toolX = camera.toWorldX(mouseX);
                toolY = camera.toWorldY(mouseY);
            } else if (button == GLFW_MOUSE_BUTTON_RIGHT || button == GLFW_MOUSE_BUTTON_MIDDLE) {
                panning = true;
            }
        } else if (action == GLFW_RELEASE) {
            if (button == GLFW_MOUSE_BUTTON_LEFT) {
                toolHeld = false;
            } else if (button == GLFW_MOUSE_BUTTON_RIGHT || button == GLFW_MOUSE_BUTTON_MIDDLE) {
                panning = false;
            }
        }
    }

    private void onCursor(double x, double y) {
        if (panning) {
            camera.panPixels(mouseX - x, mouseY - y);
        }
        mouseX = x;
        mouseY = y;
    }

    private void onScroll(double dx, double dy) {
        if (!imguiReady || ImGui.getIO().getWantCaptureMouse()) {
            return;
        }
        boolean ctrl = glfwGetKey(window, GLFW_KEY_LEFT_CONTROL) == GLFW_PRESS
                || glfwGetKey(window, GLFW_KEY_RIGHT_CONTROL) == GLFW_PRESS;
        boolean shift = glfwGetKey(window, GLFW_KEY_LEFT_SHIFT) == GLFW_PRESS
                || glfwGetKey(window, GLFW_KEY_RIGHT_SHIFT) == GLFW_PRESS;
        double amount = dy != 0 ? dy : dx; // some systems turn shift + wheel into horizontal scrolling
        double factor = Math.pow(SCROLL_ZOOM, amount);
        if (ctrl) {
            session.render.radius = (float) Math.max(0.0001, Math.min(0.05, session.render.radius * factor));
        } else if (shift) {
            session.cursorRadius = Math.max(0.002, Math.min(0.5, session.cursorRadius * factor));
        } else {
            camera.zoomAt(factor, mouseX, mouseY);
        }
    }

    private void toggleFullscreen() {
        if (!fullscreen) {
            try (MemoryStack stack = MemoryStack.stackPush()) {
                IntBuffer a = stack.mallocInt(1);
                IntBuffer b = stack.mallocInt(1);
                glfwGetWindowPos(window, a, b);
                windowed[0] = a.get(0);
                windowed[1] = b.get(0);
                glfwGetWindowSize(window, a, b);
                windowed[2] = a.get(0);
                windowed[3] = b.get(0);
            }
            long monitor = glfwGetPrimaryMonitor();
            GLFWVidMode mode = monitor == NULL ? null : glfwGetVideoMode(monitor);
            if (mode == null) {
                return;
            }
            glfwSetWindowMonitor(window, monitor, 0, 0, mode.width(), mode.height(), mode.refreshRate());
        } else {
            glfwSetWindowMonitor(window, NULL, windowed[0], windowed[1], windowed[2], windowed[3], GLFW_DONT_CARE);
        }
        fullscreen = !fullscreen;
        trailBuffer.clear();
    }

    @Override
    public void close() {
        if (imguiReady) {
            imguiGl3.shutdown();
            imguiGlfw.shutdown();
            ImGui.destroyContext();
            imguiReady = false;
        }
        if (particleRenderer != null) {
            particleRenderer.close();
        }
        if (trailBuffer != null) {
            trailBuffer.close();
        }
        if (window != NULL) {
            glfwFreeCallbacks(window);
            glfwDestroyWindow(window);
        }
        glfwTerminate();
        GLFWErrorCallback previous = glfwSetErrorCallback(null);
        if (previous != null) {
            previous.free();
        }
    }
}
