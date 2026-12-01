package particlelife.gui;

import imgui.ImColor;
import imgui.ImDrawList;
import imgui.ImGui;
import imgui.flag.ImGuiButtonFlags;
import imgui.flag.ImGuiCond;
import imgui.flag.ImGuiMouseButton;
import imgui.flag.ImGuiSliderFlags;
import imgui.flag.ImGuiTreeNodeFlags;
import imgui.flag.ImGuiWindowFlags;
import imgui.type.ImInt;
import imgui.type.ImString;
import particlelife.Session;
import particlelife.gfx.ColourRamp;
import particlelife.gfx.RenderSettings;
import particlelife.io.BuiltinScenes;
import particlelife.sim.CursorShape;
import particlelife.sim.ForceLaw;
import particlelife.sim.Layout;
import particlelife.sim.Named;
import particlelife.sim.PhysicsParams;
import particlelife.sim.RulePreset;
import particlelife.sim.Simulation;
import particlelife.sim.TypeLayout;

import java.util.Arrays;
import java.util.Locale;

/**
 * The Dear ImGui windows: the control panel with every setting of the simulation, the help
 * overlay and the particle inspector. The basic panel shows the settings most runs need; the
 * advanced panel (key {@code a}) adds the rest. Every control has a tooltip.
 */
public final class ControlPanel {

    private static final int MAX_SLIDER_PARTICLES = 200_000;

    private final Session session;
    private final float scale;
    private final float[] floatValue = new float[1];
    private final int[] intValue = new int[1];
    private final ImInt choice = new ImInt();
    private final ImString scenePath = new ImString(512);
    private final String[] sceneNames = BuiltinScenes.names().toArray(String[]::new);
    private int sceneChoice;
    private int particleSlider = -1;
    private int typeSlider = -1;

    public ControlPanel(Session session, float uiScale) {
        this.session = session;
        this.scale = uiScale;
    }

    /** Builds the windows for this frame. */
    public void draw(double physicsMillis, float framesPerSecond, boolean recording) {
        if (session.showPanel) {
            panel(physicsMillis, framesPerSecond, recording);
        }
        inspector();
        if (session.showHelp) {
            help();
        }
    }

    private void panel(double physicsMillis, float fps, boolean recording) {
        float displayHeight = ImGui.getIO().getDisplaySizeY();
        ImGui.setNextWindowPos(10 * scale, 10 * scale, ImGuiCond.FirstUseEver);
        ImGui.setNextWindowSize(400 * scale, Math.min(displayHeight - 20 * scale, 760 * scale), ImGuiCond.FirstUseEver);
        ImGui.setNextWindowBgAlpha(session.panelOpacity);
        if (ImGui.begin("Particle Life", ImGuiWindowFlags.NoCollapse)) {
            ImGui.pushItemWidth(-170 * scale);
            status(physicsMillis, fps, recording);
            particles();
            rules();
            physics();
            appearance();
            mouse();
            scenes();
            if (session.advanced) {
                settings();
            }
            ImGui.popItemWidth();
        }
        ImGui.end();
    }

    // ------------------------------------------------------------------ helpers

    /** Shows a wrapped tooltip for the item drawn last when the mouse is over it. */
    private void tip(String text) {
        if (ImGui.isItemHovered()) {
            ImGui.beginTooltip();
            ImGui.pushTextWrapPos(ImGui.getFontSize() * 28);
            ImGui.textUnformatted(text);
            ImGui.popTextWrapPos();
            ImGui.endTooltip();
        }
    }

    private boolean header(String title, boolean open) {
        return ImGui.collapsingHeader(title, open ? ImGuiTreeNodeFlags.DefaultOpen : 0);
    }

    /** A float slider; returns the new value when it changed, else NaN. */
    private double slider(String label, double value, double min, double max, String format, boolean log, String tip) {
        floatValue[0] = (float) value;
        boolean changed = ImGui.sliderFloat(label, floatValue, (float) min, (float) max, format,
                log ? ImGuiSliderFlags.Logarithmic : 0);
        tip(tip);
        return changed ? floatValue[0] : Double.NaN;
    }

    private <T extends Named> boolean combo(String label, T current, T[] values, String tip, java.util.function.Consumer<T> onChange) {
        choice.set(Arrays.asList(values).indexOf(current));
        String[] names = new String[values.length];
        for (int i = 0; i < values.length; i++) {
            names[i] = values[i].label();
        }
        boolean changed = ImGui.combo(label, choice, names);
        tip(tip);
        if (changed) {
            onChange.accept(values[choice.get()]);
        }
        return changed;
    }

    // ------------------------------------------------------------------ sections

    private void status(double physicsMillis, float fps, boolean recording) {
        Simulation sim = session.sim;
        ImGui.text(String.format(Locale.ROOT, "%.0f fps   physics %.1f ms/step   t = %.1f s",
                fps, physicsMillis, sim.time()));
        tip("Frames per second, milliseconds of physics per time step, and the simulated time.");
        if (ImGui.button(session.paused ? "Resume [space]" : "Pause [space]")) {
            session.togglePause();
        }
        tip("Stop or continue the physics. Everything can still be edited while paused.");
        ImGui.sameLine();
        if (ImGui.button("Step [n]")) {
            session.stepOnce();
        }
        tip("Advance by exactly one time step.");
        ImGui.sameLine();
        if (ImGui.button("Help [F1]")) {
            session.showHelp = !session.showHelp;
        }
        tip("Keyboard and mouse controls.");
        ImGui.sameLine();
        if (ImGui.checkbox("advanced [a]", session.advanced)) {
            session.toggleAdvanced();
        }
        tip("Show the less common settings: time step, repulsion radius, type layout, scene files, view options.");
        if (recording) {
            ImGui.textColored(1f, 0.4f, 0.4f, 1f, "recording frames (F10 stops)");
        }
    }

    private void particles() {
        if (!header("Particles", true)) {
            return;
        }
        Simulation sim = session.sim;
        // Count and types change only when the slider is released, since each change
        // rebuilds part of the system.
        intValue[0] = particleSlider >= 0 ? particleSlider : Math.min(sim.count(), MAX_SLIDER_PARTICLES);
        if (ImGui.sliderInt("particles", intValue, 10, MAX_SLIDER_PARTICLES, "%d", ImGuiSliderFlags.Logarithmic)) {
            particleSlider = intValue[0];
        }
        tip("Number of particles. Applied when you release the slider; new particles use the position layout. "
                + "The physics costs about the number of particles times those within reach.");
        if (ImGui.isItemDeactivatedAfterEdit() && particleSlider >= 0) {
            session.setParticleCount(particleSlider);
        }
        if (!ImGui.isItemActive()) {
            particleSlider = -1;
        }

        intValue[0] = typeSlider >= 0 ? typeSlider : sim.typeCount();
        if (ImGui.sliderInt("types", intValue, 1, Simulation.MAX_TYPES)) {
            typeSlider = intValue[0];
        }
        tip("Number of particle types (colours). The matrix keeps its overlapping part; new rows and columns "
                + "come from the preset. Applied when you release the slider.");
        if (ImGui.isItemDeactivatedAfterEdit() && typeSlider >= 0) {
            session.setTypeCount(typeSlider);
        }
        if (!ImGui.isItemActive()) {
            typeSlider = -1;
        }

        combo("layout", session.layout, Layout.values(),
                "How the particles are arranged by Positions [p]. The rainbow and colour layouts also set the types.",
                l -> session.layout = l);
        ImGui.sameLine();
        if (ImGui.button("Positions [p]")) {
            session.resetPositions();
        }
        tip("Place all particles again with the layout, at rest.");
        if (session.advanced) {
            combo("type layout", session.typeLayout, TypeLayout.values(),
                    "How Types [t] gives the particles their colours. rotate, flip and randomize-10 change the current types.",
                    l -> session.typeLayout = l);
            ImGui.sameLine();
            if (ImGui.button("Types [t]")) {
                session.resetTypes();
            }
            tip("Give the particles new types without moving them.");
        }
        histogram();
    }

    /** One bar per type, in the type's colour, height proportional to its particle count. */
    private void histogram() {
        int[] counts = session.sim.typeHistogram();
        float[] colours = session.typeColours();
        int max = Math.max(1, Arrays.stream(counts).max().orElse(1));
        float width = ImGui.calcItemWidth();
        float height = 28 * scale;
        ImGui.invisibleButton("##histogram", width, height);
        if (ImGui.isItemHovered()) {
            StringBuilder sb = new StringBuilder("particles per type:");
            for (int t = 0; t < counts.length; t++) {
                sb.append(t % 8 == 0 ? "\n" : "  ").append(t + 1).append(": ").append(counts[t]);
            }
            ImGui.setTooltip(sb.toString());
        }
        float x0 = ImGui.getItemRectMinX();
        float y1 = ImGui.getItemRectMaxY();
        float bar = width / counts.length;
        ImDrawList dl = ImGui.getWindowDrawList();
        for (int t = 0; t < counts.length; t++) {
            float h = height * counts[t] / max;
            dl.addRectFilled(x0 + t * bar, y1 - h, x0 + (t + 1) * bar - (bar > 3 ? 1 : 0), y1,
                    ImColor.rgba(colours[3 * t], colours[3 * t + 1], colours[3 * t + 2], 1f));
        }
        ImGui.sameLine();
        ImGui.text("per type");
    }

    private void rules() {
        if (!header("Rules", true)) {
            return;
        }
        ImGui.textDisabled("row type is pulled (+) or pushed (-) by column type");
        matrixEditor();
        combo("preset", session.preset, RulePreset.values(),
                "Recipe for New [m]. random and symmetric are random; chains, snakes, predator-prey and cells are structured.",
                p -> session.preset = p);
        ImGui.sameLine();
        if (ImGui.button("New [m]")) {
            session.newMatrix();
        }
        tip("Make a new matrix with the preset. The particles keep their places.");
        if (ImGui.button("Copy [ctrl+c]")) {
            session.copyMatrix();
        }
        tip("Copy the matrix to the clipboard as text, one row per line.");
        ImGui.sameLine();
        if (ImGui.button("Paste [ctrl+v]")) {
            session.pasteMatrix();
        }
        tip("Read a square matrix from the clipboard. A different size changes the number of types.");
    }

    /**
     * The matrix as a grid of coloured cells (green attracts, red repels). Left click adds 0.2,
     * right click subtracts 0.2, middle click sets 0.
     */
    private void matrixEditor() {
        Simulation sim = session.sim;
        int n = sim.typeCount();
        float cell = Math.max(9 * scale, Math.min(26 * scale, 300f * scale / (n + 1)));
        float[] colours = session.typeColours();
        ImDrawList dl = ImGui.getWindowDrawList();
        int clickable = ImGuiButtonFlags.MouseButtonLeft | ImGuiButtonFlags.MouseButtonRight
                | ImGuiButtonFlags.MouseButtonMiddle;

        ImGui.dummy(cell, cell);
        for (int j = 0; j < n; j++) {
            ImGui.sameLine(0, 1);
            swatch(dl, "##col" + j, cell, colours, j);
        }
        for (int i = 0; i < n; i++) {
            swatch(dl, "##row" + i, cell, colours, i);
            for (int j = 0; j < n; j++) {
                ImGui.sameLine(0, 1);
                ImGui.invisibleButton("##m" + i + "_" + j, cell, cell, clickable);
                double v = sim.rule(i, j);
                dl.addRectFilled(ImGui.getItemRectMinX(), ImGui.getItemRectMinY(),
                        ImGui.getItemRectMaxX(), ImGui.getItemRectMaxY(), cellColour(v));
                if (ImGui.isItemHovered()) {
                    dl.addRect(ImGui.getItemRectMinX(), ImGui.getItemRectMinY(),
                            ImGui.getItemRectMaxX(), ImGui.getItemRectMaxY(), ImColor.rgba(1f, 1f, 1f, 1f));
                    ImGui.setTooltip(String.format(Locale.ROOT,
                            "type %d -> type %d: %+.2f\nleft click +0.2, right click -0.2, middle click 0", i + 1, j + 1, v));
                }
                if (ImGui.isItemClicked(ImGuiMouseButton.Left)) {
                    session.nudgeRule(i, j, 0.2);
                } else if (ImGui.isItemClicked(ImGuiMouseButton.Right)) {
                    session.nudgeRule(i, j, -0.2);
                } else if (ImGui.isItemClicked(ImGuiMouseButton.Middle)) {
                    sim.setRule(i, j, 0);
                }
            }
        }
    }

    private static void swatch(ImDrawList dl, String id, float cell, float[] colours, int type) {
        ImGui.invisibleButton(id, cell, cell);
        float pad = Math.max(1, cell / 5);
        dl.addRectFilled(ImGui.getItemRectMinX() + pad, ImGui.getItemRectMinY() + pad,
                ImGui.getItemRectMaxX() - pad, ImGui.getItemRectMaxY() - pad,
                ImColor.rgba(colours[3 * type], colours[3 * type + 1], colours[3 * type + 2], 1f));
        if (ImGui.isItemHovered()) {
            ImGui.setTooltip("type " + (type + 1));
        }
    }

    /** Green for attraction, red for repulsion, brighter for larger |v|. */
    private static int cellColour(double v) {
        float t = (float) Math.min(1, Math.abs(v));
        float r0 = 0.13f;
        float g0 = 0.13f;
        float b0 = 0.15f;
        if (v >= 0) {
            return ImColor.rgba(r0 + t * (0.20f - r0), g0 + t * (0.85f - g0), b0 + t * (0.30f - b0), 1f);
        }
        return ImColor.rgba(r0 + t * (0.92f - r0), g0 + t * (0.22f - g0), b0 + t * (0.25f - b0), 1f);
    }

    private void physics() {
        if (!header("Physics", true)) {
            return;
        }
        PhysicsParams p = session.params;
        double v = slider("radius rMax", p.interactionRadius(), 0.005, 0.2, "%.3f", true,
                "Interaction radius in world units (the world is 1 wide). Larger values make larger structures and cost more time.");
        if (!Double.isNaN(v)) {
            p.interactionRadius(Math.max(0.001, v));
        }
        v = slider("friction half-life", p.frictionHalfLife(), 0.005, 1, "%.3f s", true,
                "Time in which a free particle loses half of its speed. Short: calm, still structures. Long: lively, chaotic motion.");
        if (!Double.isNaN(v)) {
            p.frictionHalfLife(Math.max(1e-3, v));
        }
        v = slider("force scale k", p.forceScale(), 0, 200, "%.1f", false,
                "Multiplies all forces: acceleration = k * rMax * sum of the pair forces.");
        if (!Double.isNaN(v)) {
            p.forceScale(Math.max(0, v));
        }
        if (ImGui.checkbox("wrap around [w]", p.wrap())) {
            session.toggleWrap();
        }
        tip("On: the world is a torus, particles leaving one edge enter at the opposite one. Off: closed box with bouncing walls.");
        combo("force law [v]", p.law(), ForceLaw.values(),
                "How a pair of particles acts at each distance. classic is a tent shaped by the matrix; "
                        + "swirl and rotators push sideways; inverse laws reach further; planets is gravity and ignores the matrix.",
                p::law);
        if (!session.advanced) {
            return;
        }
        v = slider("repulsion beta", p.repulsionRadius(), 0.05, 0.9, "%.2f", false,
                "Hard core as a fraction of rMax: closer than this every pair repels, whatever the matrix says.");
        if (!Double.isNaN(v)) {
            p.repulsionRadius(Math.max(0.01, Math.min(0.99, v)));
        }
        if (ImGui.checkbox("automatic time step [d]", session.autoTimeStep())) {
            session.toggleAutoTimeStep();
        }
        tip("The time step follows the real time between frames, so the simulation runs at the speed of the clock. "
                + "A fixed step makes a run reproducible.");
        if (!session.autoTimeStep()) {
            v = slider("time step dt", session.manualTimeStep(), 0.001, 0.05, "%.4f s", true,
                    "Simulated time per physics step. Smaller steps are more accurate and slower.");
            if (!Double.isNaN(v)) {
                session.setManualTimeStep(Math.max(1e-4, v));
            }
        } else {
            ImGui.textDisabled(String.format(Locale.ROOT, "dt = %.4f s", p.timeStep()));
        }
        intValue[0] = session.stepsPerFrame;
        if (ImGui.sliderInt("steps per frame", intValue, 1, 10)) {
            session.stepsPerFrame = intValue[0];
        }
        tip("Physics steps between two drawn frames: faster simulation at the same frame rate.");
        intValue[0] = session.sim.threads();
        int maxThreads = Math.max(2, 2 * Runtime.getRuntime().availableProcessors());
        if (ImGui.sliderInt("threads", intValue, 1, maxThreads)) {
            session.sim.setThreads(intValue[0]);
        }
        tip("Threads for the force computation. The result does not depend on the number.");
    }

    private void appearance() {
        if (!header("Appearance", false)) {
            return;
        }
        RenderSettings r = session.render;
        choice.set(r.palette);
        String[] names = session.palettes.stream().map(ColourRamp::name).toArray(String[]::new);
        if (ImGui.combo("palette [l]", choice, names)) {
            r.palette = choice.get();
        }
        tip("Colours of the types. Your own palettes: --palettes DIR with *.map files.");
        combo("style [s]", r.style, RenderSettings.Style.values(),
                "disc, glow, ring, comet (tail along the velocity), speed (fast = white), speed-fade (slow = dim), white, flat.",
                st -> r.style = st);
        double v = slider("particle size", r.radius, 0.0005, 0.02, "%.4f", true,
                "Particle radius in world units (ctrl + scroll).");
        if (!Double.isNaN(v)) {
            r.radius = (float) Math.max(0.0001, v);
        }
        if (ImGui.checkbox("trails [c]", r.trails)) {
            session.toggleTrails();
        }
        tip("Keep a fading image of earlier frames: motion leaves streaks.");
        if (r.trails) {
            v = slider("persistence", r.trailPersistence, 0.5, 0.995, "%.3f", false,
                    "Fraction of the image kept per frame. Higher: longer trails.");
            if (!Double.isNaN(v)) {
                r.trailPersistence = (float) Math.max(0, Math.min(0.995, v));
            }
        }
        if (ImGui.checkbox("glow [b]", r.bloom)) {
            session.toggleBloom();
        }
        tip("A soft halo around bright areas (blurred copies of the picture added back).");
        if (r.bloom) {
            v = slider("glow strength", r.bloomStrength, 0.1, 2, "%.2f", false, "How strong the halo is.");
            if (!Double.isNaN(v)) {
                r.bloomStrength = (float) v;
            }
        }
        if (ImGui.checkbox("world border", r.border)) {
            r.border = !r.border;
        }
        tip("Outline of the world square.");
        if (session.advanced) {
            if (ImGui.checkbox("periodic copies", r.tiles)) {
                r.tiles = !r.tiles;
            }
            tip("With wrapping on, also draw the copies of the world around it, so structures crossing an edge look continuous.");
            v = slider("opacity", r.opacity, 0.1, 1, "%.2f", false, "Opacity of the particles.");
            if (!Double.isNaN(v)) {
                r.opacity = (float) v;
            }
        }
    }

    private void mouse() {
        if (!header("Mouse", false)) {
            return;
        }
        combo("tool [1 2 3 4]", session.tool, Tool.values(),
                "What left-dragging does: drag the particles under the cursor along, spawn new ones, erase them, "
                        + "or (inspect) click a particle to see its data.",
                t -> session.tool = t);
        if (session.advanced) {
            combo("cursor shape [g]", session.cursorShape, CursorShape.values(),
                    "Which particles the tool acts on: inside a circle, inside a square, or all of them (infinity).",
                    s -> session.cursorShape = s);
        }
        double v = slider("cursor radius", session.cursorRadius, 0.005, 0.5, "%.3f", true,
                "Size of the cursor shape in world units (shift + scroll).");
        if (!Double.isNaN(v)) {
            session.cursorRadius = Math.max(0.001, v);
        }
        int n = session.sim.typeCount();
        String[] brush = new String[n + 1];
        brush[0] = "random";
        for (int t = 0; t < n; t++) {
            brush[t + 1] = "type " + (t + 1);
        }
        choice.set(session.brushType + 1);
        if (ImGui.combo("spawned type", choice, brush)) {
            session.brushType = choice.get() - 1;
        }
        tip("Type of the particles created by the spawn tool.");
    }

    private void scenes() {
        if (!header("Scenes", false)) {
            return;
        }
        if (sceneNames.length > 0) {
            choice.set(sceneChoice);
            if (ImGui.combo("scene", choice, sceneNames)) {
                sceneChoice = choice.get();
            }
            tip("Packaged set-ups: a seed, a preset and physics settings that give a particular behaviour.");
            ImGui.sameLine();
            if (ImGui.button("Load")) {
                session.loadScene(sceneNames[sceneChoice]);
            }
            tip("Start over with this scene. Replaces the matrix, the particles and the physics settings.");
        }
        if (ImGui.button("Save scene [ctrl+s]")) {
            session.saveSceneHere();
        }
        tip("Write the current set-up, with its matrix, to a .scene file in the working directory. "
                + "Start it again with --scene FILE.");
        if (session.advanced) {
            ImGui.inputTextWithHint("##scenefile", "path of a scene file", scenePath);
            tip("Path of a .scene file (up to 256 KiB).");
            ImGui.sameLine();
            if (ImGui.button("Load file")) {
                session.loadScene(scenePath.get());
            }
        }
    }

    private void settings() {
        if (!header("View settings", false)) {
            return;
        }
        double v = slider("camera speed", session.cameraSpeed, 0.1, 3, "%.2f", false,
                "Speed of the arrow keys, in window heights per second.");
        if (!Double.isNaN(v)) {
            session.cameraSpeed = v;
        }
        v = slider("zoom step", session.zoomStep, 1.02, 1.6, "%.2f", false,
                "Zoom factor of one scroll notch or of the + and - keys.");
        if (!Double.isNaN(v)) {
            session.zoomStep = v;
        }
        v = slider("panel opacity", session.panelOpacity, 0.3, 1, "%.2f", false, "Opacity of the panel background.");
        if (!Double.isNaN(v)) {
            session.panelOpacity = (float) v;
        }
        ImGui.textDisabled("seed " + session.seed + "  (--seed " + session.seed + " repeats this run)");
    }

    // ------------------------------------------------------------------ other windows

    /** The data of the particle picked with the inspect tool. */
    private void inspector() {
        int i = session.selected;
        Simulation sim = session.sim;
        if (i < 0 || i >= sim.count()) {
            return;
        }
        float displayWidth = ImGui.getIO().getDisplaySizeX();
        ImGui.setNextWindowPos(displayWidth - 10 * scale, 10 * scale, ImGuiCond.Always, 1f, 0f);
        ImGui.setNextWindowBgAlpha(0.9f);
        if (ImGui.begin("Particle " + i, ImGuiWindowFlags.AlwaysAutoResize | ImGuiWindowFlags.NoCollapse)) {
            double speed = Math.hypot(sim.vx(i), sim.vy(i));
            ImGui.text("type      " + (sim.type(i) + 1));
            ImGui.text(String.format(Locale.ROOT, "position  %.4f, %.4f", sim.x(i), sim.y(i)));
            ImGui.text(String.format(Locale.ROOT, "velocity  %.4f, %.4f", sim.vx(i), sim.vy(i)));
            ImGui.text(String.format(Locale.ROOT, "speed     %.4f (world units per second)", speed));
            ImGui.text("neighbours within rMax: " + sim.neighbourCount(i));
            if (ImGui.button("Close [esc]")) {
                session.selected = -1;
            }
        }
        ImGui.end();
    }

    private void help() {
        float w = ImGui.getIO().getDisplaySizeX();
        float h = ImGui.getIO().getDisplaySizeY();
        ImGui.setNextWindowPos(0.5f * w, 0.5f * h, ImGuiCond.Always, 0.5f, 0.5f);
        ImGui.setNextWindowSizeConstraints(320 * scale, 200 * scale, Math.max(320 * scale, w - 20 * scale),
                Math.max(200 * scale, h - 20 * scale));
        ImGui.setNextWindowBgAlpha(0.95f);
        if (ImGui.begin("Help: keys and mouse (F1 or esc closes)", ImGuiWindowFlags.AlwaysAutoResize
                | ImGuiWindowFlags.NoCollapse)) {
            ImGui.textWrapped("Particles of several types pull on or push away each other. Row type a is attracted by "
                    + "column type b with the strength in the matrix; the matrix need not be symmetric. "
                    + "Click matrix cells, press m for a new matrix and watch what forms.");
            for (Shortcuts.Group group : Shortcuts.ALL) {
                ImGui.separatorText(group.title());
                if (ImGui.beginTable("##keys" + group.title(), 2)) {
                    ImGui.tableSetupColumn("keys", imgui.flag.ImGuiTableColumnFlags.WidthFixed, 150 * scale);
                    for (String[] row : group.rows()) {
                        ImGui.tableNextRow();
                        ImGui.tableNextColumn();
                        ImGui.textColored(0.95f, 0.85f, 0.4f, 1f, row[0]);
                        ImGui.tableNextColumn();
                        ImGui.textUnformatted(row[1]);
                    }
                    ImGui.endTable();
                }
            }
            ImGui.separator();
            if (ImGui.button("Close")) {
                session.showHelp = false;
            }
        }
        ImGui.end();
    }
}
