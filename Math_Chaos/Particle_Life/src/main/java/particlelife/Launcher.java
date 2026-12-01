package particlelife;

import particlelife.gfx.ColourRamp;
import particlelife.gfx.Palettes;
import particlelife.sim.RuleMatrix;
import particlelife.sim.RuleText;
import particlelife.sim.Simulation;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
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
            System.err.println(Options.USAGE);
            System.exit(2);
            return;
        }
        if (options.help) {
            System.out.println(Options.USAGE);
            return;
        }
        try {
            run(options);
        } catch (IllegalArgumentException e) {
            System.err.println("Particle_Life: " + e.getMessage());
            System.exit(2);
        } catch (Exception e) {
            System.err.println("Particle_Life: " + e);
            e.printStackTrace();
            System.exit(1);
        }
    }

    private static void run(Options options) throws IOException {
        long seed = options.seed != null ? options.seed : ThreadLocalRandom.current().nextLong();
        RuleMatrix fromFile = null;
        if (options.matrixFile != null) {
            String text = Files.readString(options.matrixFile, StandardCharsets.UTF_8);
            fromFile = RuleText.parse(text);
            if (fromFile == null) {
                throw new IllegalArgumentException(options.matrixFile + " does not hold a square matrix of numbers");
            }
            if (fromFile.size() > Simulation.MAX_TYPES) {
                throw new IllegalArgumentException(options.matrixFile + " has " + fromFile.size()
                        + " types, at most " + Simulation.MAX_TYPES + " are supported");
            }
        }
        List<ColourRamp> palettes = new ArrayList<>(Palettes.builtIn());
        if (options.paletteDir != null) {
            palettes.addAll(Palettes.fromDirectory(options.paletteDir));
        }

        try (Session session = new Session(options, fromFile, palettes, seed)) {
            if (options.palette != null) {
                int index = Palettes.find(palettes, options.palette);
                if (index < 0) {
                    throw new IllegalArgumentException("unknown palette '" + options.palette + "'; available: "
                            + String.join(", ", palettes.stream().map(ColourRamp::name).toList()));
                }
                session.render.palette = index;
            }
            if (options.benchmarkSteps > 0) {
                benchmark(session, options.benchmarkSteps);
                return;
            }
            session.showPanel = !options.hideGui;
            try (App app = new App(session, options)) {
                app.run();
            }
        }
    }

    /** Runs the physics without a window and prints timing and a fingerprint of the state. */
    private static void benchmark(Session session, int steps) {
        Simulation sim = session.sim;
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
