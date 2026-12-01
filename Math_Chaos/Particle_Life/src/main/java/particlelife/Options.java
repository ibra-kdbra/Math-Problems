package particlelife;

import particlelife.sim.ForceLaw;
import particlelife.sim.Layout;
import particlelife.sim.RulePreset;
import particlelife.sim.Simulation;

import java.nio.file.Path;
import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

/** Command-line options. Every option has a default, so the program also starts without any. */
public final class Options {

    public static final String USAGE = String.join("\n",
            "Usage: Particle_Life [options]",
            "",
            "  --particles N      number of particles (default 10000)",
            "  --types K          number of particle types, 1.." + Simulation.MAX_TYPES + " (default 6)",
            "  --preset NAME      matrix preset: " + names(RulePreset.values()) + " (default random)",
            "  --matrix FILE      read the interaction matrix from a text file (sets the number of types)",
            "  --layout NAME      initial positions: " + names(Layout.values()) + " (default uniform)",
            "  --law NAME         force law: " + names(ForceLaw.values()) + " (default classic)",
            "  --dt SECONDS       time step (default 0.01)",
            "  --steps-per-frame N  physics steps per drawn frame, 1..10 (default 1)",
            "  --seed S           random seed, for reproducible runs (default: random)",
            "  --threads T        physics threads (default: number of processors)",
            "  --palette NAME     palette to start with (default: hue wheel)",
            "  --palettes DIR     also load the *.map palette files in DIR",
            "  --size WxH         window size in pixels (default 1280x800)",
            "  --hide-gui         start with the control panel hidden",
            "  --frames N         quit after N frames",
            "  --screenshot FILE  save a PNG of the last frame and quit (after 300 frames unless --frames)",
            "  --benchmark STEPS  run STEPS physics steps without a window, print the timing and quit",
            "  --help             show this text");

    /** Options that take a value. */
    private static final Set<String> VALUED = Set.of("--particles", "--types", "--preset", "--matrix", "--layout",
            "--law", "--dt", "--steps-per-frame", "--seed", "--threads", "--palette", "--palettes", "--size",
            "--frames", "--screenshot", "--benchmark");

    public int particles = 10_000;
    public int types = 6;
    public RulePreset preset = RulePreset.RANDOM;
    public Path matrixFile;
    public Layout layout = Layout.UNIFORM;
    public ForceLaw law = ForceLaw.CLASSIC;
    public Double timeStep;
    public int stepsPerFrame = 1;
    public Long seed;
    public int threads = Runtime.getRuntime().availableProcessors();
    public String palette;
    public Path paletteDir;
    public int width = 1280;
    public int height = 800;
    public boolean hideGui;
    public int frames;
    public Path screenshot;
    public int benchmarkSteps;
    public boolean help;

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
                case "--hide-gui" -> o.hideGui = true;
                default -> {
                    if (!VALUED.contains(arg)) {
                        throw new IllegalArgumentException("unknown option '" + arg + "'");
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
        switch (option) {
            case "--particles" -> particles = integer(option, value, 0, Simulation.MAX_PARTICLES);
            case "--types" -> types = integer(option, value, 1, Simulation.MAX_TYPES);
            case "--preset" -> preset = RulePreset.byLabel(value);
            case "--matrix" -> matrixFile = Path.of(value);
            case "--layout" -> layout = Layout.byLabel(value);
            case "--law" -> law = ForceLaw.byLabel(value);
            case "--dt" -> {
                double dt = number(option, value);
                if (!(dt > 0 && dt <= 1)) {
                    throw new IllegalArgumentException("--dt must lie in (0, 1], got " + value);
                }
                timeStep = dt;
            }
            case "--steps-per-frame" -> stepsPerFrame = integer(option, value, 1, 10);
            case "--seed" -> {
                try {
                    seed = Long.parseLong(value);
                } catch (NumberFormatException e) {
                    throw new IllegalArgumentException("--seed needs an integer, got '" + value + "'");
                }
            }
            case "--threads" -> threads = integer(option, value, 1, 256);
            case "--palette" -> palette = value;
            case "--palettes" -> paletteDir = Path.of(value);
            case "--size" -> {
                String[] wh = value.toLowerCase(Locale.ROOT).split("x");
                if (wh.length != 2) {
                    throw new IllegalArgumentException("--size needs WIDTHxHEIGHT, got '" + value + "'");
                }
                width = integer(option, wh[0], 200, 16384);
                height = integer(option, wh[1], 200, 16384);
            }
            case "--frames" -> frames = integer(option, value, 1, Integer.MAX_VALUE);
            case "--screenshot" -> screenshot = Path.of(value);
            case "--benchmark" -> benchmarkSteps = integer(option, value, 1, Integer.MAX_VALUE);
            default -> throw new IllegalArgumentException("unknown option '" + option + "'");
        }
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

    private static String names(Enum<?>[] values) {
        return Arrays.stream(values)
                .map(v -> v.name().toLowerCase(Locale.ROOT).replace('_', '-'))
                .collect(Collectors.joining(", "));
    }
}
