package particlelife.sim;

import java.util.SplittableRandom;

/**
 * Recipes for interaction matrices. Indices are taken cyclically, so "the next type" of the
 * last type is the first one.
 */
public enum RulePreset {

    /** Every entry uniform in [-1, 1]: the classic way to discover new behaviour. */
    RANDOM("random") {
        @Override
        void fill(RuleMatrix m, SplittableRandom rng) {
            int n = m.size();
            for (int i = 0; i < n; i++) {
                for (int j = 0; j < n; j++) {
                    m.set(i, j, uniform(rng, -1, 1));
                }
            }
        }
    },

    /** Random but symmetric, so forces are mutual: the system settles into still patterns. */
    SYMMETRIC("symmetric") {
        @Override
        void fill(RuleMatrix m, SplittableRandom rng) {
            int n = m.size();
            for (int i = 0; i < n; i++) {
                for (int j = i; j < n; j++) {
                    double v = uniform(rng, -1, 1);
                    m.set(i, j, v);
                    m.set(j, i, v);
                }
            }
        }
    },

    /** Each type binds to itself and to its two cyclic neighbours and avoids the rest: chains. */
    CHAINS("chains") {
        @Override
        void fill(RuleMatrix m, SplittableRandom rng) {
            int n = m.size();
            for (int i = 0; i < n; i++) {
                for (int j = 0; j < n; j++) {
                    int step = Math.floorMod(j - i, n);
                    double v;
                    if (step == 0) {
                        v = 1.0;
                    } else if (step == 1 || step == n - 1) {
                        v = 0.4;
                    } else {
                        v = -0.3;
                    }
                    m.set(i, j, v);
                }
            }
        }
    },

    /** Each type sticks to itself and is drawn towards the next type only: travelling snakes. */
    SNAKES("snakes") {
        @Override
        void fill(RuleMatrix m, SplittableRandom rng) {
            int n = m.size();
            for (int i = 0; i < n; i++) {
                m.set(i, i, 1.0);
                if (n > 1) {
                    m.set(i, (i + 1) % n, 0.25);
                }
            }
        }
    },

    /** Type i hunts type i+1, which flees from it; with three or more types this is a cycle. */
    PREDATOR_PREY("predator-prey") {
        @Override
        void fill(RuleMatrix m, SplittableRandom rng) {
            int n = m.size();
            for (int i = 0; i < n; i++) {
                m.set(i, i, 0.3);
                if (n > 1) {
                    int prey = (i + 1) % n;
                    m.set(i, prey, 0.8);
                    m.set(prey, i, -0.8);
                }
            }
        }
    },

    /** Strong, slightly varied self-attraction and mild mutual dislike: separate blobs. */
    CELLS("cells") {
        @Override
        void fill(RuleMatrix m, SplittableRandom rng) {
            int n = m.size();
            for (int i = 0; i < n; i++) {
                for (int j = 0; j < n; j++) {
                    m.set(i, j, i == j ? uniform(rng, 0.6, 1.0) : uniform(rng, -0.5, 0.1));
                }
            }
        }
    },

    /** No attraction at all: only the short-range repulsion acts. */
    ZERO("zero") {
        @Override
        void fill(RuleMatrix m, SplittableRandom rng) {
            // a new matrix is already all zeros
        }
    };

    private final String label;

    RulePreset(String label) {
        this.label = label;
    }

    abstract void fill(RuleMatrix m, SplittableRandom rng);

    /** A new n x n matrix made by this recipe. */
    public RuleMatrix create(int n, SplittableRandom rng) {
        RuleMatrix m = new RuleMatrix(n);
        fill(m, rng);
        return m;
    }

    public String label() {
        return label;
    }

    public static RulePreset byLabel(String name) {
        for (RulePreset p : values()) {
            if (p.label.equalsIgnoreCase(name)) {
                return p;
            }
        }
        throw new IllegalArgumentException("unknown matrix preset '" + name + "'");
    }

    private static double uniform(SplittableRandom rng, double lo, double hi) {
        return lo + (hi - lo) * rng.nextDouble();
    }
}
