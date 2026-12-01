package particlelife;

import imgui.ImColor;
import imgui.ImDrawList;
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
import particlelife.gfx.Recorder;
import particlelife.gfx.Screenshot;
import particlelife.gfx.TrailBuffer;
import particlelife.gui.ControlPanel;
import particlelife.gui.Tool;
import particlelife.io.SafeFiles;
import particlelife.sim.CursorShape;
import particlelife.sim.Simulation;
import particlelife.sim.Torus;

import java.io.IOException;
import java.nio.FloatBuffer;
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
    private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss");

    private final Session session;
    private final Options options;
    private final Camera camera;
    private final ImGuiImplGlfw imguiGlfw = new ImGuiImplGlfw();
    private final ImGuiImplGl3 imguiGl3 = new ImGuiImplGl3();

    private long window = NULL;
    private ParticleRenderer particleRenderer;
    private TrailBuffer trailBuffer;
    private ControlPanel panel;
    private Recorder recorder;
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
    private float uiScale = 1;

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

    private void open() throws IOException {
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
        glfwSwapInterval(options.vsync ? 1 : 0);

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
        uiScale = options.uiScale != null ? options.uiScale : displayScale();
        ImGui.getStyle().scaleAllSizes(uiScale);
        ImGui.getStyle().setFontScaleDpi(uiScale);
        imguiGlfw.init(window, true);
        imguiGl3.init("#version 330 core");
        imguiReady = true;

        particleRenderer = new ParticleRenderer();
        trailBuffer = new TrailBuffer();
        panel = new ControlPanel(session, uiScale);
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
        if (options.record != null) {
            recorder = new Recorder(options.record);
        }
        if (options.fullscreen) {
            toggleFullscreen();
        }
        glfwShowWindow(window);
    }

    /**
     * Interface scale for this display: the content scale reported by the system, divided by the
     * ratio of framebuffer pixels to window coordinates (on macOS the window coordinates are
     * already scaled, on Windows and Linux they are device pixels).
     */
    private float displayScale() {
        try (MemoryStack stack = MemoryStack.stackPush()) {
            FloatBuffer sx = stack.mallocFloat(1);
            FloatBuffer sy = stack.mallocFloat(1);
            glfwGetWindowContentScale(window, sx, sy);
            int[] win = size(true);
            int[] fb = size(false);
            float ratio = (float) fb[0] / win[0];
            float scale = sx.get(0) / Math.max(1f, ratio);
            return Math.max(0.75f, Math.min(4f, scale));
        }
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
            session.advance(frameSeconds);
            long steps = session.sim.steps() - stepsBefore;
            if (steps > 0) {
                double ms = (System.nanoTime() - t0) / 1e6 / steps;
                physicsMillis = physicsMillis == 0 ? ms : 0.9 * physicsMillis + 0.1 * ms;
            }
            if (session.params.wrap()) {
                camera.wrapCentre();
            }

            trailBuffer.begin(fb[0], fb[1], session.render);
            particleRenderer.draw(session.sim, camera, session.render, session.typeColours(), fb[0], fb[1]);
            trailBuffer.present(fb[0], fb[1], session.render);

            imguiGl3.newFrame();
            imguiGlfw.newFrame();
            ImGui.newFrame();
            overlay();
            panel.draw(physicsMillis, ImGui.getIO().getFramerate(), recorder != null);
            ImGui.render();
            imguiGl3.renderDrawData(ImGui.getDrawData());

            frame++;
            boolean finalFrame = options.frames > 0 && frame >= options.frames;
            if (screenshotRequested) {
                screenshotRequested = false;
                Path file = SafeFiles.unused(Path.of("."), "particle-life-" + LocalDateTime.now().format(STAMP), ".png");
                Screenshot.save(file, fb[0], fb[1]);
                session.say("saved " + file.normalize());
            }
            if (recorder != null && !recorder.capture(fb[0], fb[1])) {
                stopRecording();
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

    /** World border, cursor shape, selected particle and status line, drawn behind the panel. */
    private void overlay() {
        ImDrawList dl = ImGui.getBackgroundDrawList();
        double size = session.params.worldSize();
        if (session.render.border) {
            int colour = session.params.wrap() ? ImColor.rgba(1f, 1f, 1f, 0.10f) : ImColor.rgba(1f, 1f, 1f, 0.35f);
            dl.addRect((float) camera.toScreenX(0), (float) camera.toScreenY(0),
                    (float) camera.toScreenX(size), (float) camera.toScreenY(size), colour);
        }
        boolean overPanel = ImGui.getIO().getWantCaptureMouse();
        if (session.tool != Tool.INSPECT && (toolHeld || !overPanel)) {
            cursorShape(dl);
        }
        selectedMarker(dl);
        statusLine(dl);
    }

    private void cursorShape(ImDrawList dl) {
        float r = (float) (session.cursorRadius * camera.scale());
        int colour = switch (session.tool) {
            case DRAG -> ImColor.rgba(1f, 1f, 1f, 0.45f);
            case SPAWN -> ImColor.rgba(0.4f, 1f, 0.5f, 0.6f);
            case ERASE -> ImColor.rgba(1f, 0.4f, 0.4f, 0.6f);
            case INSPECT -> ImColor.rgba(1f, 1f, 0.5f, 0.6f);
        };
        float thickness = toolHeld ? 2f : 1f;
        float x = (float) mouseX;
        float y = (float) mouseY;
        switch (session.cursorShape) {
            case CIRCLE -> dl.addCircle(x, y, r, colour, 48, thickness);
            case SQUARE -> dl.addRect(x - r, y - r, x + r, y + r, colour, 0f, 0, thickness);
            case EVERYTHING -> {
                float arm = 10f * uiScale;
                dl.addLine(x - arm, y, x + arm, y, colour, thickness);
                dl.addLine(x, y - arm, x, y + arm, colour, thickness);
            }
        }
    }

    /** A ring around the particle picked with the inspect tool (at the periodic copy nearest to the view). */
    private void selectedMarker(ImDrawList dl) {
        Simulation sim = session.sim;
        int i = session.selected;
        if (i < 0 || i >= sim.count()) {
            return;
        }
        double size = session.params.worldSize();
        double dx = session.params.wrap() ? Torus.delta(camera.centreX(), sim.x(i), size) : sim.x(i) - camera.centreX();
        double dy = session.params.wrap() ? Torus.delta(camera.centreY(), sim.y(i), size) : sim.y(i) - camera.centreY();
        float sx = (float) (0.5 * camera.width() + dx * camera.scale());
        float sy = (float) (0.5 * camera.height() + dy * camera.scale());
        float r = Math.max(9f * uiScale, (float) (session.render.radius * camera.scale()) * 3f);
        dl.addCircle(sx, sy, r, ImColor.rgba(1f, 1f, 0.4f, 0.95f), 32, 2f);
        dl.addCircle(sx, sy, r + 3f * uiScale, ImColor.rgba(0f, 0f, 0f, 0.6f), 32, 1f);
    }

    /** Status message and recording indicator at the bottom of the window. */
    private void statusLine(ImDrawList dl) {
        String message = session.message();
        float lineHeight = ImGui.getFontSize() + 6f * uiScale;
        float y = camera.height() - lineHeight - 4f * uiScale;
        if (!message.isEmpty()) {
            float width = ImGui.calcTextSizeX(message);
            float x = 0.5f * (camera.width() - width);
            dl.addRectFilled(x - 8f * uiScale, y - 2f * uiScale, x + width + 8f * uiScale, y + lineHeight,
                    ImColor.rgba(0f, 0f, 0f, 0.65f), 4f * uiScale);
            dl.addText(x, y + 1f * uiScale, ImColor.rgba(0.98f, 0.9f, 0.5f, 1f), message);
        }
        if (recorder != null) {
            String rec = "REC " + recorder.frames();
            float width = ImGui.calcTextSizeX(rec);
            float x = camera.width() - width - 16f * uiScale;
            dl.addCircleFilled(x - 10f * uiScale, y + 0.5f * lineHeight, 5f * uiScale, ImColor.rgba(1f, 0.2f, 0.2f, 1f));
            dl.addText(x, y + 1f * uiScale, ImColor.rgba(1f, 0.6f, 0.6f, 1f), rec);
        }
    }

    private void applyTool() {
        if (!toolHeld || session.tool == Tool.INSPECT) {
            return;
        }
        Simulation sim = session.sim;
        double wx = camera.toWorldX(mouseX);
        double wy = camera.toWorldY(mouseY);
        CursorShape shape = session.cursorShape;
        switch (session.tool) {
            case DRAG -> {
                if (wx != toolX || wy != toolY) {
                    sim.push(toolX, toolY, shape, session.cursorRadius, wx - toolX, wy - toolY);
                }
            }
            case SPAWN -> sim.spawn(wx, wy, shape, session.cursorRadius, SPAWN_PER_FRAME, session.brushType);
            case ERASE -> {
                if (sim.erase(wx, wy, shape, session.cursorRadius) > 0) {
                    session.selected = -1; // the indices of the remaining particles have shifted
                }
            }
            default -> {
                // inspect acts on the click, not while held
            }
        }
        toolX = wx;
        toolY = wy;
    }

    private void inspectAt(double sx, double sy) {
        double wx = camera.toWorldX(sx);
        double wy = camera.toWorldY(sy);
        double reach = Math.max(session.cursorRadius, 12 / camera.scale());
        session.selected = session.sim.nearest(wx, wy, reach);
    }

    private void keyboardPan(double seconds) {
        if (ImGui.getIO().getWantCaptureKeyboard()) {
            return;
        }
        double speed = session.cameraSpeed * Math.min(camera.width(), camera.height()) * seconds;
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

    // ------------------------------------------------------------------ recording and files

    private void toggleRecording() {
        if (recorder != null) {
            stopRecording();
            return;
        }
        Path dir = Path.of("particle-life-rec-" + LocalDateTime.now().format(STAMP));
        try {
            recorder = new Recorder(dir);
            session.say("recording to " + dir + " (F10 stops)");
        } catch (IOException e) {
            session.say("cannot record: " + e.getMessage());
        }
    }

    private void stopRecording() {
        if (recorder == null) {
            return;
        }
        Recorder finished = recorder;
        recorder = null;
        try {
            finished.close();
            session.say("recorded " + finished.frames() + " frames to " + finished.directory());
        } catch (IOException e) {
            session.say("recording failed: " + e.getMessage());
        }
    }

    // ------------------------------------------------------------------ input callbacks

    private void onKey(int key, int action, int mods) {
        if (action != GLFW_PRESS || !imguiReady) {
            return;
        }
        if (key == GLFW_KEY_ESCAPE && !ImGui.getIO().getWantTextInput()) {
            if (session.showHelp) {
                session.showHelp = false;
            } else {
                session.selected = -1;
            }
            return;
        }
        if (ImGui.getIO().getWantCaptureKeyboard()) {
            return;
        }
        boolean command = (mods & (GLFW_MOD_CONTROL | GLFW_MOD_SUPER)) != 0;
        if (command && key == GLFW_KEY_C) {
            session.copyMatrix();
        } else if (command && key == GLFW_KEY_V) {
            session.pasteMatrix();
        } else if (command && key == GLFW_KEY_S) {
            session.saveSceneHere();
        } else if (key == GLFW_KEY_F1) {
            session.showHelp = !session.showHelp;
        } else if (key == GLFW_KEY_F10) {
            toggleRecording();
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
            case 'y' -> session.cycleTypeLayout(1);
            case 'Y' -> session.cycleTypeLayout(-1);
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
            case 'b' -> session.toggleBloom();
            case 'd' -> session.toggleAutoTimeStep();
            case 'a' -> session.toggleAdvanced();
            case 'g' -> session.cycleShape(1);
            case 'G' -> session.cycleShape(-1);
            case 'h' -> session.showPanel = !session.showPanel;
            case '?' -> session.showHelp = !session.showHelp;
            case 'z' -> camera.reset();
            case 'Z' -> camera.fill();
            case '+', '=' -> camera.zoomAt(session.zoomStep, 0.5 * camera.width(), 0.5 * camera.height());
            case '-' -> camera.zoomAt(1 / session.zoomStep, 0.5 * camera.width(), 0.5 * camera.height());
            case '1' -> session.tool = Tool.DRAG;
            case '2' -> session.tool = Tool.SPAWN;
            case '3' -> session.tool = Tool.ERASE;
            case '4' -> session.tool = Tool.INSPECT;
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
                if (session.tool == Tool.INSPECT) {
                    inspectAt(mouseX, mouseY);
                } else {
                    toolHeld = true;
                    toolX = camera.toWorldX(mouseX);
                    toolY = camera.toWorldY(mouseY);
                }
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
        double factor = Math.pow(session.zoomStep, amount);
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
        stopRecording();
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
