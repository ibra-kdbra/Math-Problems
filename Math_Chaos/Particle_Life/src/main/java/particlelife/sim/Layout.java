package particlelife.sim;

import java.util.SplittableRandom;

/** Initial arrangements of the particles in the square [0, size)^2. */
public enum Layout {

    /** Uniformly random over the whole world. */
    UNIFORM("uniform") {
        @Override
        void place(double[] x, double[] y, int from, int to, double size, SplittableRandom rng) {
            for (int i = from; i < to; i++) {
                x[i] = size * rng.nextDouble();
                y[i] = size * rng.nextDouble();
            }
        }
    },

    /** A normal distribution around the centre (standard deviation 1/8 of the world). */
    GAUSSIAN("gaussian") {
        @Override
        void place(double[] x, double[] y, int from, int to, double size, SplittableRandom rng) {
            double c = 0.5 * size;
            double sigma = size / 8;
            for (int i = from; i < to; i++) {
                double[] g = gaussianPair(rng);
                x[i] = c + sigma * g[0];
                y[i] = c + sigma * g[1];
            }
        }
    },

    /** Uniform in a disc of radius 0.3 (r = R sqrt(u) makes the density uniform in area). */
    DISK("disk") {
        @Override
        void place(double[] x, double[] y, int from, int to, double size, SplittableRandom rng) {
            double c = 0.5 * size;
            double radius = 0.3 * size;
            for (int i = from; i < to; i++) {
                double r = radius * Math.sqrt(rng.nextDouble());
                double phi = 2 * Math.PI * rng.nextDouble();
                x[i] = c + r * StrictMath.cos(phi);
                y[i] = c + r * StrictMath.sin(phi);
            }
        }
    },

    /** A thin ring of radius 0.3 with a little Gaussian thickness. */
    RING("ring") {
        @Override
        void place(double[] x, double[] y, int from, int to, double size, SplittableRandom rng) {
            double c = 0.5 * size;
            for (int i = from; i < to; i++) {
                double r = size * (0.3 + 0.015 * gaussianPair(rng)[0]);
                double phi = 2 * Math.PI * rng.nextDouble();
                x[i] = c + r * StrictMath.cos(phi);
                y[i] = c + r * StrictMath.sin(phi);
            }
        }
    },

    /** An Archimedean spiral r = r0 + b phi with three turns. */
    SPIRAL("spiral") {
        @Override
        void place(double[] x, double[] y, int from, int to, double size, SplittableRandom rng) {
            double c = 0.5 * size;
            double turns = 3;
            for (int i = from; i < to; i++) {
                double t = rng.nextDouble();
                double phi = 2 * Math.PI * turns * t;
                double r = size * (0.04 + 0.38 * t + 0.008 * gaussianPair(rng)[0]);
                x[i] = c + r * StrictMath.cos(phi);
                y[i] = c + r * StrictMath.sin(phi);
            }
        }
    };

    private final String label;

    Layout(String label) {
        this.label = label;
    }

    /** Writes positions for the particles from..to-1 (they may lie outside the world). */
    abstract void place(double[] x, double[] y, int from, int to, double size, SplittableRandom rng);

    public String label() {
        return label;
    }

    public static Layout byLabel(String name) {
        for (Layout l : values()) {
            if (l.label.equalsIgnoreCase(name)) {
                return l;
            }
        }
        throw new IllegalArgumentException("unknown layout '" + name + "'");
    }

    /** Two independent standard normal numbers (Box-Muller transform). */
    static double[] gaussianPair(SplittableRandom rng) {
        double u = 1 - rng.nextDouble(); // in (0, 1], so the logarithm is finite
        double v = rng.nextDouble();
        double r = Math.sqrt(-2 * StrictMath.log(u));
        return new double[]{r * StrictMath.cos(2 * Math.PI * v), r * StrictMath.sin(2 * Math.PI * v)};
    }
}
