package particlelife.sim;

import java.util.SplittableRandom;

/**
 * Ways to give each particle a type (colour) without moving it. Some of them depend on the
 * positions, some on the types the particles have now.
 */
public enum TypeLayout implements Named {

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
    STRIPES("stripes", "slices") {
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
    RINGS("rings", "onion") {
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
    },

    /** Every tenth particle (chosen at random) gets a new random type; the others keep theirs. */
    RANDOMIZE_TENTH("randomize-10") {
        @Override
        void assign(int[] type, double[] x, double[] y, int n, int k, double size, SplittableRandom rng) {
            for (int i = 0; i < n; i++) {
                if (rng.nextInt(10) == 0) {
                    type[i] = rng.nextInt(k);
                }
            }
        }
    },

    /** Every particle moves on to the next type (the last one wraps to the first). */
    ROTATE("rotate") {
        @Override
        void assign(int[] type, double[] x, double[] y, int n, int k, double size, SplittableRandom rng) {
            for (int i = 0; i < n; i++) {
                type[i] = Math.floorMod(type[i] + 1, k);
            }
        }
    },

    /** Reverses the order of the types: type t becomes k - 1 - t. */
    FLIP("flip") {
        @Override
        void assign(int[] type, double[] x, double[] y, int n, int k, double size, SplittableRandom rng) {
            for (int i = 0; i < n; i++) {
                type[i] = clamp(k - 1 - type[i], k);
            }
        }
    },

    /** Random types with a bias towards the first ones: type = floor(k u^2) for u uniform in [0, 1). */
    MORE_OF_FIRST("more-of-first") {
        @Override
        void assign(int[] type, double[] x, double[] y, int n, int k, double size, SplittableRandom rng) {
            for (int i = 0; i < n; i++) {
                double u = rng.nextDouble();
                type[i] = clamp((int) Math.floor(k * u * u), k);
            }
        }
    };

    private final String label;
    private final String[] aliases;

    TypeLayout(String label, String... aliases) {
        this.label = label;
        this.aliases = aliases;
    }

    /**
     * Sets type[0..n-1] to values in [0, k). On entry type[] holds the current types, which
     * some layouts take into account.
     */
    abstract void assign(int[] type, double[] x, double[] y, int n, int k, double size, SplittableRandom rng);

    @Override
    public String label() {
        return label;
    }

    @Override
    public String[] aliases() {
        return aliases.clone();
    }

    public static TypeLayout byLabel(String name) {
        return Names.find(values(), name, "type layout");
    }

    private static int clamp(int t, int k) {
        return Math.max(0, Math.min(k - 1, t));
    }
}
