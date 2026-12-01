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
import particlelife.Session;
import particlelife.gfx.ColourRamp;
import particlelife.gfx.RenderSettings;
import particlelife.sim.ForceLaw;
import particlelife.sim.Layout;
import particlelife.sim.PhysicsParams;
import particlelife.sim.RulePreset;
import particlelife.sim.Simulation;
import particlelife.sim.TypeLayout;

import java.util.Arrays;
import java.util.Locale;
import java.util.function.Function;

/** The Dear ImGui window with every setting of the simulation. */
public final class ControlPanel {

    private static final float LABEL_WIDTH = 190;
    private static final int MAX_SLIDER_PARTICLES = 200_000;

    /** Keyboard and mouse summary shown in the "Keys and mouse" section. */
    static final String[][] SHORTCUTS = {
            {"left drag", "use the mouse tool (drag, spawn, erase)"},
            {"right/middle drag, arrows", "move the camera"},
            {"scroll, + / -", "zoom"},
            {"ctrl + scroll", "particle size"},
            {"shift + scroll", "cursor size"},
            {"z / Z", "reset zoom / fill the window"},
            {"space, n", "pause or resume, single step"},
            {"m", "new matrix from the preset"},
            {"r / R", "next / previous matrix preset"},
            {"p, x / X", "reset positions, next / previous layout"},
            {"t", "reassign types"},
            {"v / V", "next / previous force law"},
            {"s / S, l / L", "next / previous style, palette"},
            {"w, c", "toggle wrapping, trails"},
            {"1 2 3", "tool: drag, spawn, erase"},
            {"ctrl+c / ctrl+v", "copy / paste the matrix"},
            {"h, F11, F12", "hide panel, full screen, screenshot"},
    };

    private final Session session;
    private final float[] floatValue = new float[1];
    private final int[] intValue = new int[1];
    private final ImInt choice = new ImInt();
    private int particleSlider = -1;
    private int typeSlider = -1;

    public ControlPanel(Session session) {
        this.session = session;
    }

    /** Builds the window for this frame. */
    public void draw(double physicsMillis, float framesPerSecond) {
        if (!session.showPanel) {
            return;
        }
        ImGui.setNextWindowPos(10, 10, ImGuiCond.FirstUseEver);
        ImGui.setNextWindowBgAlpha(0.88f);
        if (ImGui.begin("Particle Life  [h hides]", ImGuiWindowFlags.AlwaysAutoResize)) {
            ImGui.pushItemWidth(LABEL_WIDTH);
            status(physicsMillis, framesPerSecond);
            particles();
            rules();
            physics();
            graphics();
            mouse();
            help();
            ImGui.popItemWidth();
        }
        ImGui.end();
    }

    private void status(double physicsMillis, float fps) {
        Simulation sim = session.sim;
        ImGui.text(String.format(Locale.ROOT, "%.0f fps   physics %.1f ms/step   t = %.1f s",
                fps, physicsMillis, sim.time()));
        if (ImGui.button(session.paused ? "Resume [space]" : "Pause [space]")) {
            session.togglePause();
        }
        ImGui.sameLine();
        if (ImGui.button("Step [n]")) {
            session.stepOnce();
        }
        String message = session.message();
        if (!message.isEmpty()) {
            ImGui.sameLine();
            ImGui.textColored(0.95f, 0.85f, 0.4f, 1f, message);
        }
    }

    private void particles() {
        if (!ImGui.collapsingHeader("Particles", ImGuiTreeNodeFlags.DefaultOpen)) {
            return;
        }
        Simulation sim = session.sim;
        // Count and types change only when the slider is released, since each change
        // rebuilds part of the system.
        intValue[0] = particleSlider >= 0 ? particleSlider : Math.min(sim.count(), MAX_SLIDER_PARTICLES);
        if (ImGui.sliderInt("particles", intValue, 10, MAX_SLIDER_PARTICLES, "%d", ImGuiSliderFlags.Logarithmic)) {
            particleSlider = intValue[0];
        }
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
        if (ImGui.isItemDeactivatedAfterEdit() && typeSlider >= 0) {
            session.setTypeCount(typeSlider);
        }
        if (!ImGui.isItemActive()) {
            typeSlider = -1;
        }

        choice.set(session.layout.ordinal());
        if (ImGui.combo("layout", choice, labels(Layout.values(), Layout::label))) {
            session.layout = Layout.values()[choice.get()];
        }
        ImGui.sameLine();
        if (ImGui.button("Positions [p]")) {
            session.resetPositions();
        }
        choice.set(session.typeLayout.ordinal());
        if (ImGui.combo("type layout", choice, labels(TypeLayout.values(), TypeLayout::label))) {
            session.typeLayout = TypeLayout.values()[choice.get()];
        }
        ImGui.sameLine();
        if (ImGui.button("Types [t]")) {
            session.resetTypes();
        }
        histogram();
    }

    /** One bar per type, in the type's colour, height proportional to its particle count. */
    private void histogram() {
        int[] counts = session.sim.typeHistogram();
        float[] colours = session.typeColours();
        int max = Math.max(1, Arrays.stream(counts).max().orElse(1));
        float width = LABEL_WIDTH;
        float height = 28;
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
        ImGui.text("types");
    }

    private void rules() {
        if (!ImGui.collapsingHeader("Matrix", ImGuiTreeNodeFlags.DefaultOpen)) {
            return;
        }
        ImGui.textDisabled("row type is pulled (+) or pushed (-) by column type");
        matrixEditor();
        choice.set(session.preset.ordinal());
        if (ImGui.combo("preset", choice, labels(RulePreset.values(), RulePreset::label))) {
            session.preset = RulePreset.values()[choice.get()];
        }
        ImGui.sameLine();
        if (ImGui.button("New [m]")) {
            session.newMatrix();
        }
        if (ImGui.button("Copy")) {
            session.copyMatrix();
        }
        ImGui.sameLine();
        if (ImGui.button("Paste")) {
            session.pasteMatrix();
        }
        ImGui.sameLine();
        ImGui.textDisabled("as text, one row per line");
    }

    /**
     * The matrix as a grid of coloured cells (green attracts, red repels). Left click adds 0.2,
     * right click subtracts 0.2, middle click sets 0.
     */
    private void matrixEditor() {
        Simulation sim = session.sim;
        int n = sim.typeCount();
        float cell = Math.max(9, Math.min(26, 300f / (n + 1)));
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
                            "type %d -> type %d: %+.2f\nleft +0.2, right -0.2, middle 0", i + 1, j + 1, v));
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
        if (!ImGui.collapsingHeader("Physics", ImGuiTreeNodeFlags.DefaultOpen)) {
            return;
        }
        PhysicsParams p = session.params;
        floatValue[0] = (float) p.timeStep();
        if (ImGui.sliderFloat("time step dt", floatValue, 0.001f, 0.05f, "%.4f s", ImGuiSliderFlags.Logarithmic)) {
            p.timeStep(Math.max(1e-4, floatValue[0]));
        }
        intValue[0] = session.stepsPerFrame;
        if (ImGui.sliderInt("steps per frame", intValue, 1, 10)) {
            session.stepsPerFrame = intValue[0];
        }
        floatValue[0] = (float) p.interactionRadius();
        if (ImGui.sliderFloat("radius rMax", floatValue, 0.005f, 0.2f, "%.3f", ImGuiSliderFlags.Logarithmic)) {
            p.interactionRadius(Math.max(0.001, floatValue[0]));
        }
        floatValue[0] = (float) p.repulsionRadius();
        if (ImGui.sliderFloat("repulsion beta", floatValue, 0.05f, 0.9f, "%.2f")) {
            p.repulsionRadius(Math.max(0.01, Math.min(0.99, floatValue[0])));
        }
        floatValue[0] = (float) p.frictionHalfLife();
        if (ImGui.sliderFloat("friction half-life", floatValue, 0.005f, 1f, "%.3f s", ImGuiSliderFlags.Logarithmic)) {
            p.frictionHalfLife(Math.max(1e-3, floatValue[0]));
        }
        floatValue[0] = (float) p.forceScale();
        if (ImGui.sliderFloat("force scale k", floatValue, 0f, 200f, "%.1f")) {
            p.forceScale(Math.max(0, floatValue[0]));
        }
        choice.set(p.law().ordinal());
        if (ImGui.combo("force law [v]", choice, labels(ForceLaw.values(), ForceLaw::label))) {
            p.law(ForceLaw.values()[choice.get()]);
        }
        if (ImGui.checkbox("wrap around [w]", p.wrap())) {
            session.toggleWrap();
        }
        intValue[0] = session.sim.threads();
        int maxThreads = Math.max(2, 2 * Runtime.getRuntime().availableProcessors());
        if (ImGui.sliderInt("threads", intValue, 1, maxThreads)) {
            session.sim.setThreads(intValue[0]);
        }
    }

    private void graphics() {
        if (!ImGui.collapsingHeader("Graphics")) {
            return;
        }
        RenderSettings r = session.render;
        choice.set(r.palette);
        String[] names = session.palettes.stream().map(ColourRamp::name).toArray(String[]::new);
        if (ImGui.combo("palette [l]", choice, names)) {
            r.palette = choice.get();
        }
        choice.set(r.style.ordinal());
        if (ImGui.combo("style [s]", choice, labels(RenderSettings.Style.values(), RenderSettings.Style::label))) {
            r.style = RenderSettings.Style.values()[choice.get()];
        }
        floatValue[0] = r.radius;
        if (ImGui.sliderFloat("particle size", floatValue, 0.0005f, 0.02f, "%.4f", ImGuiSliderFlags.Logarithmic)) {
            r.radius = Math.max(0.0001f, floatValue[0]);
        }
        if (ImGui.checkbox("trails [c]", r.trails)) {
            session.toggleTrails();
        }
        if (r.trails) {
            floatValue[0] = r.trailPersistence;
            if (ImGui.sliderFloat("persistence", floatValue, 0.5f, 0.995f, "%.3f")) {
                r.trailPersistence = Math.max(0f, Math.min(0.995f, floatValue[0]));
            }
        }
        if (ImGui.checkbox("world border", r.border)) {
            r.border = !r.border;
        }
    }

    private void mouse() {
        if (!ImGui.collapsingHeader("Mouse")) {
            return;
        }
        choice.set(session.tool.ordinal());
        if (ImGui.combo("left drag [1 2 3]", choice, labels(Tool.values(), Tool::label))) {
            session.tool = Tool.values()[choice.get()];
        }
        floatValue[0] = (float) session.cursorRadius;
        if (ImGui.sliderFloat("cursor radius", floatValue, 0.005f, 0.5f, "%.3f", ImGuiSliderFlags.Logarithmic)) {
            session.cursorRadius = Math.max(0.001, floatValue[0]);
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
    }

    private void help() {
        if (!ImGui.collapsingHeader("Keys and mouse")) {
            return;
        }
        for (String[] row : SHORTCUTS) {
            ImGui.text(String.format(Locale.ROOT, "%-26s %s", row[0], row[1]));
        }
        ImGui.textDisabled("seed " + session.seed);
    }

    private static <T> String[] labels(T[] values, Function<T, String> label) {
        String[] out = new String[values.length];
        for (int i = 0; i < values.length; i++) {
            out[i] = label.apply(values[i]);
        }
        return out;
    }
}
