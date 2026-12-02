package particlelife;

import particlelife.gfx.RenderSettings;
import particlelife.io.Scene;
import particlelife.sim.ForceLaw;
import particlelife.sim.Layout;
import particlelife.sim.Names;
import particlelife.sim.RulePreset;
import particlelife.sim.Simulation;
import particlelife.sim.TypeLayout;

import java.nio.file.Path;
import java.util.Locale;
import java.util.Set;

/**
 * Command-line options. Every option has a default, so the program also starts without any.
 * The settings that scene files share (counts, rules, physics, look) are collected in
 * {@link #scene}; only the values given on the command line are set there, so they can be laid
 * over a scene file and over the defaults.
 */
public final class Options {

    /** Version printed by {@code --version}. */
    public static final String VERSION = "2.1.0";

    public static final String USAGE = String.join("\n",
            "Particle Life " + VERSION + ": particles of several types attract or repel each other.",
            "",
            "Usage: Particle_Life [options]",
            "",
            "World",
            "  --particles N        number of particles, 0.." + Simulation.MAX_PARTICLES + " (default 10000)",
            "  --types K            number of particle types, 1.." + Simulation.MAX_TYPES + " (default 6)",
            "  --preset NAME        matrix preset: " + Names.list(RulePreset.values()) + " (default random)",
            "  --matrix FILE        read the interaction matrix from a text file (sets the number of types)",
            "  --layout NAME        initial positions: " + Names.list(Layout.values()) + " (default uniform)",
            "  --type-layout NAME   initial types: " + Names.list(TypeLayout.values()) + " (default random)",
            "  --scene NAME|FILE    start from a packaged scene or a scene file (see --list)",
            "  --seed S             random seed, for reproducible runs (default: random)",
            "",
            "Physics",
            "  --law NAME           force law: " + Names.list(ForceLaw.values()) + " (default classic)",
            "  --rmax R             interaction radius in world units, 0.001..0.5 (default 0.03)",
            "  --beta B             repulsion radius as a fraction of rmax, 0.01..0.99 (default 0.3)",
            "  --half-life T        friction half-life in seconds, 0.001..10 (default 0.04)",
            "  --force-scale K      force scale, 0..1000 (default 40)",
            "  --dt SECONDS         time step (default 0.01)",
            "  --auto-dt            time step follows the frame time (the simulation runs at clock speed)",
            "  --steps-per-frame N  physics steps per drawn frame, 1..10 (default 1)",
            "  --no-wrap            closed box with walls instead of a torus",
            "  --threads T          physics threads (default: number of processors)",
            "",
            "Look",
            "  --style NAME         particle style: " + Names.list(RenderSettings.Style.values()) + " (default disc)",
            "  --palette NAME       palette to start with (default: hue wheel; see --list)",
            "  --palettes DIR       also load the *.map palette files in DIR",
            "  --particle-size R    particle radius in world units, 0.0001..0.05 (default 0.0025)",
            "  --trails             leave fading trails",
            "  --trail-persistence P  fraction of the trail image kept per frame, 0..0.995 (default 0.9)",
            "  --bloom              soft glow around bright areas",
            "  --size WxH           window size in pixels (default 1280x800)",
            "  --ui-scale F         scale of the control panel, 0.5..4 (default: from the display)",
            "  --fullscreen         start in full screen",
            "  --no-vsync           do not wait for the display refresh",
            "  --hide-gui           start with the control panel hidden",
            "  --advanced           start with the advanced panel",
            "",
            "Output",
            "  --frames N           quit after N frames",
            "  --screenshot FILE    save a PNG of the last frame and quit (after 300 frames unless --frames)",
            "  --record DIR         save every frame as a PNG (frame-000001.png, ...) into DIR",
            "  --benchmark STEPS    run STEPS physics steps without a window, print the timing and quit",
            "  --warmup N           with --benchmark: N untimed steps first (default 0)",
            "",
            "Information",
            "  --list               list the presets, layouts, laws, styles, palettes and scenes",
            "  --version            print the version",
            "  --help               show this text",
            "",
            "Examples",
            "  Particle_Life --preset chains --seed 1",
            "  Particle_Life --scene cells --bloom",
            "  Particle_Life --particles 20000 --types 8 --law swirl --style comet --trails",
            "  Particle_Life --scene orbits --screenshot orbits.png --size 1600x1000",
            "  Particle_Life --benchmark 500 --warmup 50 --seed 7 --threads 4");

    /** Options that take a value. */
    private static final Set<String> VALUED = Set.of("--particles", "--types", "--preset", "--matrix", "--layout",
            "--type-layout", "--scene", "--law", "--rmax", "--beta", "--half-life", "--force-scale", "--dt",
            "--steps-per-frame", "--seed", "--threads", "--style", "--palette", "--palettes", "--particle-size",
            "--trail-persistence", "--size", "--ui-scale", "--frames", "--screenshot", "--record", "--benchmark",
            "--warmup");

    /** The shared settings that were given on the command line (null where not given). */
    public Scene scene = new Scene();
    public Path matrixFile;
    /** Name of a packaged scene or path of a scene file. */
    public String sceneName;
    public boolean autoTimeStep;
    public int threads = Runtime.getRuntime().availableProcessors();
    public Path paletteDir;
    public int width = 1280;
    public int height = 800;
    public Float uiScale;
    public boolean fullscreen;
    public boolean vsync = true;
    public boolean hideGui;
    public boolean advanced;
    public int frames;
    public Path screenshot;
    public Path record;
    public int benchmarkSteps;
    public int warmupSteps;
    public boolean help;
    public boolean version;
    public boolean list;

    // The defaults of the settings that a scene may leave open.

    public int particles() {
        return scene.particles != null ? scene.particles : 10_000;
    }

    public int types() {
        return scene.types != null ? scene.types : 6;
    }

    public RulePreset preset() {
        return scene.preset != null ? scene.preset : RulePreset.RANDOM;
    }

    public Layout layout() {
        return scene.layout != null ? scene.layout : Layout.UNIFORM;
    }

    public TypeLayout typeLayout() {
        return scene.typeLayout != null ? scene.typeLayout : TypeLayout.RANDOM;
    }

    public ForceLaw law() {
        return scene.law != null ? scene.law : ForceLaw.CLASSIC;
    }

    public boolean wrap() {
        return scene.wrap == null || scene.wrap;
    }

    public int stepsPerFrame() {
        return scene.stepsPerFrame != null ? scene.stepsPerFrame : 1;
    }

    public RenderSettings.Style style() {
        return scene.style != null ? scene.style : RenderSettings.Style.DISC;
    }

    public boolean trails() {
        return scene.trails != null && scene.trails;
    }

    public boolean bloom() {
        return scene.bloom != null && scene.bloom;
    }

    /** Parses the arguments; throws IllegalArgumentException with a readable message. */
    public static Options parse(String... args) {
        Options o = new Options();
        for (int i = 0; i < args.length; i++) {
            String arg = args[i];
            String value = null;
            int eq = arg.indexOf('=');
            if (arg.startsWith("--") && eq > 0) {
                value = arg.substring(eq + 1);
                arg = arg.substring(0, eq);
            }
            switch (arg) {
                case "--help", "-h" -> o.help = true;
                case "--version" -> o.version = true;
                case "--list" -> o.list = true;
                case "--hide-gui" -> o.hideGui = true;
                case "--advanced" -> o.advanced = true;
                case "--fullscreen" -> o.fullscreen = true;
                case "--no-vsync" -> o.vsync = false;
                case "--auto-dt" -> o.autoTimeStep = true;
                case "--trails" -> o.scene.set("trails", "on");
                case "--bloom" -> o.scene.set("bloom", "on");
                case "--no-wrap" -> o.scene.set("wrap", "off");
                default -> {
                    if (!VALUED.contains(arg)) {
                        throw new IllegalArgumentException("unknown option '" + arg + "' (try --help)");
                    }
                    if (value == null) {
                        if (i + 1 >= args.length) {
                            throw new IllegalArgumentException("option " + arg + " needs a value");
                        }
                        value = args[++i];
                    }
                    o.set(arg, value);
                }
            }
        }
        if (o.screenshot != null && o.frames == 0) {
            o.frames = 300;
        }
        return o;
    }

    private void set(String option, String value) {
        try {
            switch (option) {
                case "--particles" -> scene.set("particles", value.strip());
                case "--types" -> scene.set("types", value.strip());
                case "--preset" -> scene.set("preset", value);
                case "--layout" -> scene.set("layout", value);
                case "--type-layout" -> scene.set("type-layout", value);
                case "--law" -> scene.set("law", value);
                case "--rmax" -> scene.set("rmax", value.strip());
                case "--beta" -> scene.set("beta", value.strip());
                case "--half-life" -> scene.set("half-life", value.strip());
                case "--force-scale" -> scene.set("force-scale", value.strip());
                case "--dt" -> scene.set("dt", value.strip());
                case "--steps-per-frame" -> scene.set("steps-per-frame", value.strip());
                case "--seed" -> scene.set("seed", value.strip());
                case "--style" -> scene.set("style", value);
                case "--palette" -> scene.set("palette", value);
                case "--particle-size" -> scene.set("particle-size", value.strip());
                case "--trail-persistence" -> scene.set("trail-persistence", value.strip());
                case "--matrix" -> matrixFile = Path.of(value);
                case "--scene" -> sceneName = value;
                case "--threads" -> threads = integer(option, value, 1, 256);
                case "--palettes" -> paletteDir = Path.of(value);
                case "--size" -> {
                    String[] wh = value.toLowerCase(Locale.ROOT).split("x");
                    if (wh.length != 2) {
                        throw new IllegalArgumentException("--size needs WIDTHxHEIGHT, got '" + value + "'");
                    }
                    width = integer(option, wh[0], 200, 16384);
                    height = integer(option, wh[1], 200, 16384);
                }
                case "--ui-scale" -> {
                    double v = number(option, value);
                    if (!(v >= 0.5 && v <= 4)) {
                        throw new IllegalArgumentException("--ui-scale must lie in [0.5, 4], got " + value);
                    }
                    uiScale = (float) v;
                }
                case "--frames" -> frames = integer(option, value, 1, Integer.MAX_VALUE);
                case "--screenshot" -> screenshot = Path.of(value);
                case "--record" -> record = Path.of(value);
                case "--benchmark" -> benchmarkSteps = integer(option, value, 1, Integer.MAX_VALUE);
                case "--warmup" -> warmupSteps = integer(option, value, 0, Integer.MAX_VALUE);
                default -> throw new IllegalArgumentException("unknown option '" + option + "'");
            }
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException(prefixed(option, e.getMessage()), e);
        }
    }

    /** Messages from the scene parser start with the key; name the option too. */
    private static String prefixed(String option, String message) {
        if (message.startsWith("--") || message.startsWith("unknown option")) {
            return message;
        }
        return message.startsWith(option.substring(2) + " ") ? "--" + message : option + ": " + message;
    }

    private static int integer(String option, String value, int min, int max) {
        int v;
        try {
            v = Integer.parseInt(value.strip());
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(option + " needs an integer, got '" + value + "'");
        }
        if (v < min || v > max) {
            throw new IllegalArgumentException(option + " must lie in [" + min + ", " + max + "], got " + v);
        }
        return v;
    }

    private static double number(String option, String value) {
        try {
            return Double.parseDouble(value.strip());
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(option + " needs a number, got '" + value + "'");
        }
    }
}
