package particlelife;

import particlelife.gfx.ColourRamp;
import particlelife.gfx.RenderSettings;
import particlelife.gui.Tool;
import particlelife.sim.ForceLaw;
import particlelife.sim.Layout;
import particlelife.sim.PhysicsParams;
import particlelife.sim.RuleMatrix;
import particlelife.sim.RulePreset;
import particlelife.sim.RuleText;
import particlelife.sim.Simulation;
import particlelife.sim.TypeLayout;

import java.util.List;

/**
 * Everything the user can change, and the actions behind the buttons and keys. Holds no
 * OpenGL state, so it can be built and tested without a window.
 */
public final class Session implements AutoCloseable {

    /** Text transfer to and from the system clipboard. */
    public interface Clipboard {
        String get();

        void set(String text);
    }

    public final PhysicsParams params;
    public final Simulation sim;
    public final RenderSettings render = new RenderSettings();
    public final List<ColourRamp> palettes;
    public final long seed;

    public RulePreset preset;
    public Layout layout;
    public TypeLayout typeLayout = TypeLayout.RANDOM;

    public boolean paused;
    public int stepsPerFrame = 1;
    private boolean singleStep;

    public Tool tool = Tool.DRAG;
    /** Cursor radius in world units. */
    public double cursorRadius = 0.05;
    /** Type of spawned particles, or -1 for random types. */
    public int brushType = -1;
    public boolean showPanel = true;

    private Clipboard clipboard;
    private String message = "";
    private long messageUntil;

    public Session(Options options, RuleMatrix fromFile, List<ColourRamp> palettes, long seed) {
        this.seed = seed;
        this.palettes = List.copyOf(palettes);
        this.preset = options.preset;
        this.layout = options.layout;
        this.stepsPerFrame = options.stepsPerFrame;
        params = new PhysicsParams().law(options.law);
        if (options.timeStep != null) {
            params.timeStep(options.timeStep);
        }
        int types = fromFile != null ? fromFile.size() : options.types;
        sim = Simulation.create(params, seed, options.threads, options.particles, types,
                preset, layout, typeLayout);
        if (fromFile != null) {
            sim.setRules(fromFile);
        }
    }

    public void setClipboard(Clipboard clipboard) {
        this.clipboard = clipboard;
    }

    /** Runs the physics for one frame: stepsPerFrame steps, or one after {@link #stepOnce}. */
    public void advance() {
        if (singleStep) {
            sim.step();
            singleStep = false;
        } else if (!paused) {
            for (int s = 0; s < stepsPerFrame; s++) {
                sim.step();
            }
        }
    }

    // ------------------------------------------------------------------ actions

    public void togglePause() {
        paused = !paused;
    }

    /** Pauses and advances by exactly one step. */
    public void stepOnce() {
        paused = true;
        singleStep = true;
    }

    public void newMatrix() {
        sim.applyPreset(preset);
        say("new matrix: " + preset.label());
    }

    public void cyclePreset(int direction) {
        preset = cycle(RulePreset.values(), preset, direction);
        newMatrix();
    }

    public void resetPositions() {
        sim.arrange(layout);
    }

    public void cycleLayout(int direction) {
        layout = cycle(Layout.values(), layout, direction);
        resetPositions();
        say("positions: " + layout.label());
    }

    public void resetTypes() {
        sim.assignTypes(typeLayout);
    }

    public void setParticleCount(int n) {
        sim.setParticleCount(Math.max(0, Math.min(Simulation.MAX_PARTICLES, n)), layout);
    }

    public void setTypeCount(int k) {
        sim.setTypeCount(Math.max(1, Math.min(Simulation.MAX_TYPES, k)), preset, typeLayout);
        brushType = Math.min(brushType, sim.typeCount() - 1);
    }

    public void cycleLaw(int direction) {
        params.law(cycle(ForceLaw.values(), params.law(), direction));
        say("force law: " + params.law().label());
    }

    public void toggleWrap() {
        params.wrap(!params.wrap());
        sim.confinePositions();
        say(params.wrap() ? "wrapping on (torus)" : "wrapping off (walls)");
    }

    public void cycleStyle(int direction) {
        render.style = cycle(RenderSettings.Style.values(), render.style, direction);
        say("style: " + render.style.label());
    }

    public void cyclePalette(int direction) {
        render.palette = Math.floorMod(render.palette + direction, palettes.size());
        say("palette: " + palette().name());
    }

    public void toggleTrails() {
        render.trails = !render.trails;
        say(render.trails ? "trails on" : "trails off");
    }

    /** Adds a value to one matrix entry, keeping it in [-1, 1]. */
    public void nudgeRule(int i, int j, double delta) {
        double v = sim.rule(i, j) + delta;
        sim.setRule(i, j, Math.max(-1, Math.min(1, Math.round(v * 1e6) / 1e6)));
    }

    public void copyMatrix() {
        if (clipboard != null) {
            clipboard.set(RuleText.format(sim.rules()));
            say("matrix copied to the clipboard");
        }
    }

    /** Reads a matrix from the clipboard; a different size changes the number of types. */
    public void pasteMatrix() {
        if (clipboard == null) {
            return;
        }
        RuleMatrix m = RuleText.parse(clipboard.get());
        if (m == null) {
            say("the clipboard holds no square matrix");
        } else if (m.size() > Simulation.MAX_TYPES) {
            say("pasted matrix is too large (" + m.size() + " types, at most " + Simulation.MAX_TYPES + ")");
        } else {
            sim.setRules(m);
            brushType = Math.min(brushType, sim.typeCount() - 1);
            say("pasted a " + m.size() + "x" + m.size() + " matrix");
        }
    }

    // ------------------------------------------------------------------ state for the views

    public ColourRamp palette() {
        return palettes.get(render.palette);
    }

    /** Current colour of each type as r, g, b triples. */
    public float[] typeColours() {
        return palette().colours(sim.typeCount());
    }

    /** Shows a short status message for a few seconds. */
    public void say(String text) {
        message = text;
        messageUntil = System.currentTimeMillis() + 4000;
    }

    /** The current status message, or "" once it has expired. */
    public String message() {
        return System.currentTimeMillis() < messageUntil ? message : "";
    }

    static <T> T cycle(T[] values, T current, int direction) {
        for (int i = 0; i < values.length; i++) {
            if (values[i] == current) {
                return values[Math.floorMod(i + direction, values.length)];
            }
        }
        return values[0];
    }

    @Override
    public void close() {
        sim.close();
    }
}
