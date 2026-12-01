package particlelife;

import particlelife.gfx.ColourRamp;
import particlelife.gfx.Palettes;
import particlelife.gfx.RenderSettings;
import particlelife.io.BuiltinScenes;
import particlelife.io.SafeFiles;
import particlelife.io.Scene;
import particlelife.sim.CursorShape;
import particlelife.sim.ForceLaw;
import particlelife.sim.Layout;
import particlelife.sim.Names;
import particlelife.sim.RuleMatrix;
import particlelife.sim.RulePreset;
import particlelife.sim.RuleText;
import particlelife.sim.Simulation;
import particlelife.sim.TypeLayout;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ThreadLocalRandom;

/** Entry point: reads the options, then opens the window or runs the benchmark. */
public final class Launcher {

    private Launcher() {
    }

    public static void main(String[] args) {
        Options options;
        try {
            options = Options.parse(args);
        } catch (IllegalArgumentException e) {
            System.err.println("Particle_Life: " + e.getMessage());
            System.err.println("Run with --help to see the options.");
            System.exit(2);
            return;
        }
        if (options.help) {
            System.out.println(Options.USAGE);
            return;
        }
        if (options.version) {
            System.out.println("Particle Life " + Options.VERSION);
            return;
        }
        try {
            if (options.list) {
                System.out.print(listing(options));
                return;
            }
            run(options);
        } catch (IllegalArgumentException | IOException e) {
            System.err.println("Particle_Life: " + e.getMessage());
            System.exit(2);
        } catch (Exception e) {
            System.err.println("Particle_Life: " + e);
            e.printStackTrace();
            System.exit(1);
        }
    }

    /** Reads the scene named by --scene (a packaged scene or a file) and puts the command-line values over it. */
    static void loadScene(Options options) throws IOException {
        if (options.sceneName == null) {
            return;
        }
        Scene base = BuiltinScenes.find(options.sceneName);
        if (base == null) {
            Path file = Path.of(options.sceneName);
            try {
                base = Scene.parse(SafeFiles.readText(file, Scene.MAX_BYTES));
            } catch (IllegalArgumentException e) {
                throw new IllegalArgumentException(file + ": " + e.getMessage(), e);
            } catch (IOException e) {
                throw new IOException("'" + options.sceneName + "' is neither a packaged scene ("
                        + String.join(", ", BuiltinScenes.names()) + ") nor a readable file: " + e.getMessage(), e);
            }
        }
        options.scene = options.scene.overlay(base);
    }

    private static void run(Options options) throws IOException {
        loadScene(options);
        RuleMatrix fromFile = null;
        if (options.matrixFile != null) {
            try {
                fromFile = RuleText.parseStrict(SafeFiles.readText(options.matrixFile, SafeFiles.MAX_TEXT_BYTES));
            } catch (IllegalArgumentException e) {
                throw new IllegalArgumentException(options.matrixFile + ": " + e.getMessage(), e);
            }
        }
        long seed = options.scene.seed != null ? options.scene.seed : ThreadLocalRandom.current().nextLong();
        List<ColourRamp> palettes = new ArrayList<>(Palettes.builtIn());
        if (options.paletteDir != null) {
            palettes.addAll(Palettes.fromDirectory(options.paletteDir));
        }

        try (Session session = new Session(options, fromFile, palettes, seed)) {
            if (options.benchmarkSteps > 0) {
                benchmark(session, options.benchmarkSteps, options.warmupSteps);
                return;
            }
            session.showPanel = !options.hideGui;
            try (App app = new App(session, options)) {
                app.run();
            }
        }
    }

    /** The text printed by --list. */
    static String listing(Options options) {
        StringBuilder sb = new StringBuilder();
        sb.append("matrix presets:  ").append(Names.list(RulePreset.values())).append('\n');
        sb.append("layouts:         ").append(Names.list(Layout.values())).append('\n');
        sb.append("type layouts:    ").append(Names.list(TypeLayout.values())).append('\n');
        sb.append("force laws:      ").append(Names.list(ForceLaw.values())).append('\n');
        sb.append("styles:          ").append(Names.list(RenderSettings.Style.values())).append('\n');
        sb.append("cursor shapes:   ").append(Names.list(CursorShape.values())).append('\n');
        List<ColourRamp> palettes = new ArrayList<>(Palettes.builtIn());
        if (options.paletteDir != null) {
            palettes.addAll(Palettes.fromDirectory(options.paletteDir));
        }
        sb.append("palettes:        ").append(String.join(", ", palettes.stream().map(ColourRamp::name).toList())).append('\n');
        sb.append("scenes:          ").append(String.join(", ", BuiltinScenes.names())).append('\n');
        return sb.toString();
    }

    /** Runs the physics without a window and prints timing and a fingerprint of the state. */
    private static void benchmark(Session session, int steps, int warmup) {
        Simulation sim = session.sim;
        for (int s = 0; s < warmup; s++) {
            sim.step();
        }
        long t0 = System.nanoTime();
        for (int s = 0; s < steps; s++) {
            sim.step();
        }
        double seconds = (System.nanoTime() - t0) / 1e9;
        long fingerprint = 17;
        for (int i = 0; i < sim.count(); i++) {
            fingerprint = 31 * fingerprint + Double.doubleToLongBits(sim.x(i));
            fingerprint = 31 * fingerprint + Double.doubleToLongBits(sim.y(i));
        }
        System.out.printf(Locale.ROOT, "particles %d, types %d, threads %d, seed %d%n",
                sim.count(), sim.typeCount(), sim.threads(), session.seed);
        System.out.printf(Locale.ROOT, "%d steps in %.2f s: %.2f ms per step, %.0f steps per second%n",
                steps, seconds, 1000 * seconds / steps, steps / seconds);
        System.out.printf(Locale.ROOT, "simulated time %.2f s, rms speed %.4f, state fingerprint %016x%n",
                sim.time(), sim.rmsSpeed(), fingerprint);
    }
}
