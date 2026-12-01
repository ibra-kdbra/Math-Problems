package particlelife;

import particlelife.gfx.ColourRamp;
import particlelife.gfx.Palettes;
import particlelife.gfx.RenderSettings;
import particlelife.gui.Tool;
import particlelife.io.BuiltinScenes;
import particlelife.io.SafeFiles;
import particlelife.io.Scene;
import particlelife.sim.CursorShape;
import particlelife.sim.ForceLaw;
import particlelife.sim.Layout;
import particlelife.sim.PhysicsParams;
import particlelife.sim.RuleMatrix;
import particlelife.sim.RulePreset;
import particlelife.sim.RuleText;
import particlelife.sim.Simulation;
import particlelife.sim.TypeLayout;

import java.io.IOException;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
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

    /** Smallest and largest time step used when it follows the frame time. */
    static final double AUTO_DT_MIN = 0.001;
    static final double AUTO_DT_MAX = 0.05;

    public final PhysicsParams params;
    public final Simulation sim;
    public final RenderSettings render = new RenderSettings();
    public final List<ColourRamp> palettes;
    public long seed;

    public RulePreset preset;
    public Layout layout;
    public TypeLayout typeLayout = TypeLayout.RANDOM;

    public boolean paused;
    public int stepsPerFrame = 1;
    private boolean singleStep;
    private boolean autoTimeStep;
    private double manualTimeStep;

    public Tool tool = Tool.DRAG;
    public CursorShape cursorShape = CursorShape.CIRCLE;
    /** Cursor radius in world units. */
    public double cursorRadius = 0.05;
    /** Type of spawned particles, or -1 for random types. */
    public int brushType = -1;
    /** Index of the particle shown by the inspect tool, or -1. */
    public int selected = -1;

    public boolean showPanel = true;
    /** Whether the panel shows the less common settings too. */
    public boolean advanced;
    public boolean showHelp;
    /** Camera speed of the arrow keys, in window heights per second. */
    public double cameraSpeed = 0.6;
    /** Zoom factor of one scroll step or key press. */
    public double zoomStep = 1.15;
    /** Opacity of the panel background, in [0.3, 1]. */
    public float panelOpacity = 0.88f;

    private Clipboard clipboard;
    private String message = "";
    private long messageUntil;

    public Session(Options options, RuleMatrix fromFile, List<ColourRamp> palettes, long seed) {
        this.seed = seed;
        this.palettes = List.copyOf(palettes);
        Scene o = options.scene;
        this.preset = options.preset();
        this.layout = options.layout();
        this.typeLayout = options.typeLayout();
        this.stepsPerFrame = options.stepsPerFrame();
        params = new PhysicsParams().law(options.law()).wrap(options.wrap());
        if (o.timeStep != null) {
            params.timeStep(o.timeStep);
        }
        if (o.interactionRadius != null) {
            params.interactionRadius(o.interactionRadius);
        }
        if (o.repulsionRadius != null) {
            params.repulsionRadius(o.repulsionRadius);
        }
        if (o.frictionHalfLife != null) {
            params.frictionHalfLife(o.frictionHalfLife);
        }
        if (o.forceScale != null) {
            params.forceScale(o.forceScale);
        }
        manualTimeStep = params.timeStep();
        setAutoTimeStep(options.autoTimeStep);
        RuleMatrix given = fromFile != null ? fromFile : o.matrix;
        int types = given != null ? given.size() : options.types();
        sim = Simulation.create(params, seed, options.threads, options.particles(), types,
                preset, layout, typeLayout);
        if (given != null) {
            sim.setRules(given);
        }
        render.style = options.style();
        render.trails = options.trails();
        render.bloom = options.bloom();
        if (o.particleSize != null) {
            render.radius = o.particleSize;
        }
        if (o.trailPersistence != null) {
            render.trailPersistence = o.trailPersistence;
        }
        if (o.palette != null) {
            int index = Palettes.find(this.palettes, o.palette);
            if (index < 0) {
                throw new IllegalArgumentException("unknown palette '" + o.palette + "'; available: "
                        + String.join(", ", this.palettes.stream().map(ColourRamp::name).toList()));
            }
            render.palette = index;
        }
        advanced = options.advanced;
    }

    public void setClipboard(Clipboard clipboard) {
        this.clipboard = clipboard;
    }

    /**
     * Runs the physics for one frame: stepsPerFrame steps, or one after {@link #stepOnce}. With
     * the automatic time step each step covers the real time of the frame divided by the number
     * of steps (limited to a sensible range), so the simulation runs at the speed of the clock.
     */
    public void advance(double frameSeconds) {
        if (autoTimeStep && frameSeconds > 0) {
            double dt = frameSeconds / stepsPerFrame;
            params.timeStep(Math.max(AUTO_DT_MIN, Math.min(AUTO_DT_MAX, dt)));
        }
        if (singleStep) {
            sim.step();
            singleStep = false;
        } else if (!paused) {
            for (int s = 0; s < stepsPerFrame; s++) {
                sim.step();
            }
        }
    }

    /** {@link #advance(double)} with the fixed time step. */
    public void advance() {
        advance(0);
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

    public boolean autoTimeStep() {
        return autoTimeStep;
    }

    /** Switches between a fixed time step and one that follows the frame time. */
    public void setAutoTimeStep(boolean on) {
        if (on == autoTimeStep) {
            return;
        }
        if (on) {
            manualTimeStep = params.timeStep();
        } else {
            params.timeStep(manualTimeStep);
        }
        autoTimeStep = on;
    }

    /** The fixed time step (the one that returns when the automatic step is switched off). */
    public double manualTimeStep() {
        return autoTimeStep ? manualTimeStep : params.timeStep();
    }

    public void setManualTimeStep(double dt) {
        manualTimeStep = dt;
        if (!autoTimeStep) {
            params.timeStep(dt);
        }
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
        selected = -1;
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
        selected = -1;
    }

    public void setTypeCount(int k) {
        sim.setTypeCount(Math.max(1, Math.min(Simulation.MAX_TYPES, k)), preset, typeLayout);
        brushType = Math.min(brushType, sim.typeCount() - 1);
    }

    public void cycleTypeLayout(int direction) {
        typeLayout = cycle(TypeLayout.values(), typeLayout, direction);
        resetTypes();
        say("types: " + typeLayout.label());
    }

    public void toggleAutoTimeStep() {
        setAutoTimeStep(!autoTimeStep);
        say(autoTimeStep ? "time step follows the frame time" : "fixed time step " + manualTimeStep);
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

    public void cycleShape(int direction) {
        cursorShape = cycle(CursorShape.values(), cursorShape, direction);
        say("cursor shape: " + cursorShape.label());
    }

    public void toggleTrails() {
        render.trails = !render.trails;
        say(render.trails ? "trails on" : "trails off");
    }

    public void toggleBloom() {
        render.bloom = !render.bloom;
        say(render.bloom ? "glow on" : "glow off");
    }

    public void toggleAdvanced() {
        advanced = !advanced;
        say(advanced ? "advanced panel" : "basic panel");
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
        RuleMatrix m;
        try {
            m = RuleText.parseStrict(clipboard.get());
        } catch (IllegalArgumentException e) {
            say(e.getMessage().contains("square") || e.getMessage().contains("empty")
                    ? "the clipboard holds no square matrix"
                    : "cannot paste: " + e.getMessage());
            return;
        }
        sim.setRules(m);
        brushType = Math.min(brushType, sim.typeCount() - 1);
        say("pasted a " + m.size() + "x" + m.size() + " matrix");
    }

    // ------------------------------------------------------------------ scenes

    /** A scene holding the whole current set-up (and the matrix), to save to a file. */
    public Scene toScene() {
        Scene s = new Scene();
        s.particles = sim.count();
        s.types = sim.typeCount();
        s.seed = seed;
        s.preset = preset;
        s.layout = layout;
        s.typeLayout = typeLayout;
        s.law = params.law();
        s.timeStep = manualTimeStep();
        s.stepsPerFrame = stepsPerFrame;
        s.interactionRadius = params.interactionRadius();
        s.repulsionRadius = params.repulsionRadius();
        s.frictionHalfLife = params.frictionHalfLife();
        s.forceScale = params.forceScale();
        s.wrap = params.wrap();
        s.palette = palette().name();
        s.style = render.style;
        s.particleSize = render.radius;
        s.trails = render.trails;
        s.trailPersistence = render.trailPersistence;
        s.bloom = render.bloom;
        s.matrix = sim.rules();
        return s;
    }

    /**
     * Applies a scene and starts the system over: every field the scene gives replaces the
     * current value, the rest stays. The particles are placed again from the seed, so loading a
     * scene always gives the same system.
     */
    public void applyScene(Scene s) {
        if (s.law != null) {
            params.law(s.law);
        }
        if (s.timeStep != null) {
            setManualTimeStep(s.timeStep);
        }
        if (s.interactionRadius != null) {
            params.interactionRadius(s.interactionRadius);
        }
        if (s.repulsionRadius != null) {
            params.repulsionRadius(s.repulsionRadius);
        }
        if (s.frictionHalfLife != null) {
            params.frictionHalfLife(s.frictionHalfLife);
        }
        if (s.forceScale != null) {
            params.forceScale(s.forceScale);
        }
        if (s.wrap != null) {
            params.wrap(s.wrap);
        }
        if (s.stepsPerFrame != null) {
            stepsPerFrame = s.stepsPerFrame;
        }
        if (s.preset != null) {
            preset = s.preset;
        }
        if (s.layout != null) {
            layout = s.layout;
        }
        if (s.typeLayout != null) {
            typeLayout = s.typeLayout;
        }
        if (s.seed != null) {
            seed = s.seed;
        }
        int types = s.matrix != null ? s.matrix.size() : s.types != null ? s.types : sim.typeCount();
        int particles = s.particles != null ? s.particles : sim.count();
        sim.rebuild(seed, particles, types, preset, layout, typeLayout);
        if (s.matrix != null) {
            sim.setRules(s.matrix);
        }
        brushType = Math.min(brushType, sim.typeCount() - 1);
        selected = -1;
        if (s.style != null) {
            render.style = s.style;
        }
        if (s.particleSize != null) {
            render.radius = s.particleSize;
        }
        if (s.trails != null) {
            render.trails = s.trails;
        }
        if (s.trailPersistence != null) {
            render.trailPersistence = s.trailPersistence;
        }
        if (s.bloom != null) {
            render.bloom = s.bloom;
        }
        if (s.palette != null) {
            int index = Palettes.find(palettes, s.palette);
            if (index >= 0) {
                render.palette = index;
            }
        }
        say("scene loaded: " + particles + " particles, " + types + " types");
    }

    /**
     * Loads a scene given by the name of a packaged scene or the path of a file, and says what
     * happened. Returns whether it worked.
     */
    public boolean loadScene(String nameOrPath) {
        String name = nameOrPath.strip();
        if (name.isEmpty()) {
            say("enter the name of a scene or the path of a scene file");
            return false;
        }
        try {
            Scene scene = BuiltinScenes.find(name);
            if (scene == null) {
                scene = Scene.parse(SafeFiles.readText(Path.of(name), Scene.MAX_BYTES));
            }
            applyScene(scene);
            return true;
        } catch (IllegalArgumentException | IOException e) {
            say("cannot load '" + name + "': " + e.getMessage());
            return false;
        }
    }

    /** Writes the current set-up to a scene file. Returns whether it worked. */
    public boolean saveScene(Path file) {
        try {
            SafeFiles.writeText(file, toScene().format());
            say("scene saved to " + file);
            return true;
        } catch (IOException e) {
            say("cannot save the scene: " + e.getMessage());
            return false;
        }
    }

    /** Saves the scene to a new file {@code particle-life-<date>-<time>.scene} in the working directory. */
    public boolean saveSceneHere() {
        String stamp = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss"));
        return saveScene(SafeFiles.unused(Path.of("."), "particle-life-" + stamp, ".scene").normalize());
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
