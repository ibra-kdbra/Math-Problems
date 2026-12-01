package particlelife.sim;

import java.util.SplittableRandom;

/**
 * Initial arrangements of the particles in the square [0, size)^2. Some layouts also decide the
 * types ("rainbow" and "colour" arrangements): see {@link #setsTypes()}.
 */
public enum Layout implements Named {

    /** Uniformly random over the whole world. */
    UNIFORM("uniform") {
        @Override
        void place(Placement p) {
            for (int i = p.from; i < p.to; i++) {
                p.x[i] = p.size * p.rng.nextDouble();
                p.y[i] = p.size * p.rng.nextDouble();
            }
        }
    },

    /** Uniform in a small disc of radius 0.15 around the centre: a dense blob that spreads out. */
    CENTERED("centered") {
        @Override
        void place(Placement p) {
            disc(p, 0.15, null);
        }
    },

    /** A normal distribution around the centre (standard deviation 1/8 of the world). */
    GAUSSIAN("gaussian") {
        @Override
        void place(Placement p) {
            double c = 0.5 * p.size;
            double sigma = p.size / 8;
            for (int i = p.from; i < p.to; i++) {
                double[] g = gaussianPair(p.rng);
                p.x[i] = c + sigma * g[0];
                p.y[i] = c + sigma * g[1];
            }
        }
    },

    /** Uniform in a disc of radius 0.3 (r = R sqrt(u) makes the density uniform in area). */
    DISK("disk") {
        @Override
        void place(Placement p) {
            disc(p, 0.3, null);
        }
    },

    /** A thin ring of radius 0.3 with a little Gaussian thickness. */
    RING("ring") {
        @Override
        void place(Placement p) {
            ring(p, false);
        }
    },

    /** The same ring; the type follows the angle, so the colours form a rainbow around it. */
    RAINBOW_RING("rainbow-ring", true) {
        @Override
        void place(Placement p) {
            ring(p, true);
        }
    },

    /** One Gaussian blob per type, arranged on a circle: the colours start apart and meet. */
    COLOUR_BATTLE("colour-battle", true, "color battle") {
        @Override
        void place(Placement p) {
            double c = 0.5 * p.size;
            for (int i = p.from; i < p.to; i++) {
                int t = i % p.types;
                double angle = 2 * Math.PI * (t + 0.5) / p.types;
                double[] g = gaussianPair(p.rng);
                p.x[i] = c + 0.28 * p.size * StrictMath.cos(angle) + 0.04 * p.size * g[0];
                p.y[i] = c + 0.28 * p.size * StrictMath.sin(angle) + 0.04 * p.size * g[1];
                p.type[i] = t;
            }
        }
    },

    /** A disc of radius 0.35 cut into one pie slice per type. */
    COLOUR_WHEEL("colour-wheel", true, "color wheel") {
        @Override
        void place(Placement p) {
            disc(p, 0.35, p.type);
        }
    },

    /** A horizontal line through the middle with a little thickness. */
    LINE("line") {
        @Override
        void place(Placement p) {
            for (int i = p.from; i < p.to; i++) {
                p.x[i] = p.size * p.rng.nextDouble();
                p.y[i] = 0.5 * p.size + 0.004 * p.size * gaussianPair(p.rng)[0];
            }
        }
    },

    /** An Archimedean spiral r = r0 + b phi with three turns. */
    SPIRAL("spiral") {
        @Override
        void place(Placement p) {
            spiral(p, false);
        }
    },

    /** The same spiral; the type grows along it, so the colours run from the centre outwards. */
    RAINBOW_SPIRAL("rainbow-spiral", true) {
        @Override
        void place(Placement p) {
            spiral(p, true);
        }
    };

    /** The arguments of {@link #place}: write positions (and, for some layouts, types) of from..to-1. */
    static final class Placement {
        final double[] x;
        final double[] y;
        final int[] type;
        final int from;
        final int to;
        final int types;
        final double size;
        final SplittableRandom rng;

        Placement(double[] x, double[] y, int[] type, int from, int to, int types, double size,
                  SplittableRandom rng) {
            this.x = x;
            this.y = y;
            this.type = type;
            this.from = from;
            this.to = to;
            this.types = types;
            this.size = size;
            this.rng = rng;
        }
    }

    private final String label;
    private final boolean setsTypes;
    private final String[] aliases;

    Layout(String label, String... aliases) {
        this(label, false, aliases);
    }

    Layout(String label, boolean setsTypes, String... aliases) {
        this.label = label;
        this.setsTypes = setsTypes;
        this.aliases = aliases;
    }

    /** Writes positions for the particles from..to-1 (they may lie outside the world). */
    abstract void place(Placement p);

    /** Whether the layout also assigns the types of the particles it places. */
    public boolean setsTypes() {
        return setsTypes;
    }

    @Override
    public String label() {
        return label;
    }

    @Override
    public String[] aliases() {
        return aliases.clone();
    }

    public static Layout byLabel(String name) {
        return Names.find(values(), name, "layout");
    }

    /** Uniform in a disc; optionally the type is the pie slice (angle) of the point. */
    private static void disc(Placement p, double radiusFraction, int[] sliceType) {
        double c = 0.5 * p.size;
        double radius = radiusFraction * p.size;
        for (int i = p.from; i < p.to; i++) {
            double r = radius * Math.sqrt(p.rng.nextDouble());
            double phi = 2 * Math.PI * p.rng.nextDouble();
            p.x[i] = c + r * StrictMath.cos(phi);
            p.y[i] = c + r * StrictMath.sin(phi);
            if (sliceType != null) {
                sliceType[i] = Math.min(p.types - 1, (int) (phi / (2 * Math.PI) * p.types));
            }
        }
    }

    private static void ring(Placement p, boolean rainbow) {
        double c = 0.5 * p.size;
        for (int i = p.from; i < p.to; i++) {
            double r = p.size * (0.3 + 0.015 * gaussianPair(p.rng)[0]);
            double phi = 2 * Math.PI * p.rng.nextDouble();
            p.x[i] = c + r * StrictMath.cos(phi);
            p.y[i] = c + r * StrictMath.sin(phi);
            if (rainbow) {
                p.type[i] = Math.min(p.types - 1, (int) (phi / (2 * Math.PI) * p.types));
            }
        }
    }

    private static void spiral(Placement p, boolean rainbow) {
        double c = 0.5 * p.size;
        double turns = 3;
        for (int i = p.from; i < p.to; i++) {
            double t = p.rng.nextDouble();
            double phi = 2 * Math.PI * turns * t;
            double r = p.size * (0.04 + 0.38 * t + 0.008 * gaussianPair(p.rng)[0]);
            p.x[i] = c + r * StrictMath.cos(phi);
            p.y[i] = c + r * StrictMath.sin(phi);
            if (rainbow) {
                p.type[i] = Math.min(p.types - 1, (int) (t * p.types));
            }
        }
    }

    /** Two independent standard normal numbers (Box-Muller transform). */
    static double[] gaussianPair(SplittableRandom rng) {
        double u = 1 - rng.nextDouble(); // in (0, 1], so the logarithm is finite
        double v = rng.nextDouble();
        double r = Math.sqrt(-2 * StrictMath.log(u));
        return new double[]{r * StrictMath.cos(2 * Math.PI * v), r * StrictMath.sin(2 * Math.PI * v)};
    }
}
