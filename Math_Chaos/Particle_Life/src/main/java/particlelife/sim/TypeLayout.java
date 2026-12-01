package particlelife.sim;

import java.util.SplittableRandom;

/** Ways to give each particle a type (colour) without moving it. */
public enum TypeLayout {

    /** Each particle independently gets one of the k types with equal probability. */
    RANDOM("random") {
        @Override
        void assign(int[] type, double[] x, double[] y, int n, int k, double size, SplittableRandom rng) {
            for (int i = 0; i < n; i++) {
                type[i] = rng.nextInt(k);
            }
        }
    },

    /** Exactly equal counts (up to one), in random order. */
    BALANCED("balanced") {
        @Override
        void assign(int[] type, double[] x, double[] y, int n, int k, double size, SplittableRandom rng) {
            for (int i = 0; i < n; i++) {
                type[i] = i % k;
            }
            for (int i = n - 1; i > 0; i--) { // Fisher-Yates shuffle
                int j = rng.nextInt(i + 1);
                int t = type[i];
                type[i] = type[j];
                type[j] = t;
            }
        }
    },

    /** Vertical stripes of equal width, type 0 on the left. */
    STRIPES("stripes") {
        @Override
        void assign(int[] type, double[] x, double[] y, int n, int k, double size, SplittableRandom rng) {
            for (int i = 0; i < n; i++) {
                type[i] = clamp((int) Math.floor(x[i] / size * k), k);
            }
        }
    },

    /** Pie slices around the centre of the world. */
    SECTORS("sectors") {
        @Override
        void assign(int[] type, double[] x, double[] y, int n, int k, double size, SplittableRandom rng) {
            double c = 0.5 * size;
            for (int i = 0; i < n; i++) {
                double angle = StrictMath.atan2(y[i] - c, x[i] - c) + Math.PI; // in [0, 2 pi]
                type[i] = clamp((int) Math.floor(angle / (2 * Math.PI) * k), k);
            }
        }
    },

    /** Concentric rings of equal area around the centre (the index grows with r^2). */
    RINGS("rings") {
        @Override
        void assign(int[] type, double[] x, double[] y, int n, int k, double size, SplittableRandom rng) {
            double c = 0.5 * size;
            double maxR2 = 0.5 * size * size; // squared distance from the centre to a corner
            for (int i = 0; i < n; i++) {
                double dx = x[i] - c;
                double dy = y[i] - c;
                type[i] = clamp((int) Math.floor((dx * dx + dy * dy) / maxR2 * k), k);
            }
        }
    };

    private final String label;

    TypeLayout(String label) {
        this.label = label;
    }

    /** Sets type[0..n-1] to values in [0, k). */
    abstract void assign(int[] type, double[] x, double[] y, int n, int k, double size, SplittableRandom rng);

    public String label() {
        return label;
    }

    public static TypeLayout byLabel(String name) {
        for (TypeLayout l : values()) {
            if (l.label.equalsIgnoreCase(name)) {
                return l;
            }
        }
        throw new IllegalArgumentException("unknown type layout '" + name + "'");
    }

    private static int clamp(int t, int k) {
        return Math.max(0, Math.min(k - 1, t));
    }
}
