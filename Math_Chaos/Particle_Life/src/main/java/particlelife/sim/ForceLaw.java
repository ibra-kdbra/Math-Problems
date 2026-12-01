package particlelife.sim;

/**
 * How strongly a particle is pushed or pulled by one neighbour, as a function of the
 * normalised distance {@code r = d / rMax} (0 &lt;= r &lt; 1), the matrix entry {@code a}
 * between the two types, and the repulsion radius {@code beta} (0 &lt; beta &lt; 1).
 *
 * <p>All laws share the same hard core: for {@code r < beta} every pair repels with
 * {@code r / beta - 1}, which is -1 at contact and 0 at {@code beta}, whatever the matrix says.
 * This keeps particles from collapsing onto each other. Between {@code beta} and 1 the matrix
 * entry takes over. Positive values pull the particle towards its neighbour ("radial"),
 * the swirl law instead pushes it sideways ("tangential").
 */
public enum ForceLaw {

    /** A tent: 0 at beta, rising linearly to {@code a} halfway to 1, back to 0 at r = 1. */
    CLASSIC("classic") {
        @Override
        public double radial(double r, double a, double beta) {
            if (r < beta) {
                return core(r, beta);
            }
            return r < 1 ? a * tent(r, beta) : 0;
        }
    },

    /** Same peak and support as the tent, but a half sine wave: smooth at the peak. */
    SMOOTH("smooth") {
        @Override
        public double radial(double r, double a, double beta) {
            if (r < beta) {
                return core(r, beta);
            }
            return r < 1 ? a * StrictMath.sin(Math.PI * (r - beta) / (1 - beta)) : 0;
        }
    },

    /**
     * Only the core acts along the connecting line; the matrix tent acts at a right angle to
     * it, so clusters start to rotate and orbit each other. The sideways direction is the unit
     * vector towards the neighbour turned by +90 degrees in world coordinates; with y pointing
     * down on screen, a positive entry makes the particle circle its neighbour counter-clockwise
     * as seen in the window.
     */
    SWIRL("swirl") {
        @Override
        public double radial(double r, double a, double beta) {
            return r < beta ? core(r, beta) : 0;
        }

        @Override
        public double tangential(double r, double a, double beta) {
            return r >= beta && r < 1 ? a * tent(r, beta) : 0;
        }

        @Override
        public boolean hasTangential() {
            return true;
        }
    };

    private final String label;

    ForceLaw(String label) {
        this.label = label;
    }

    /** Force component along the unit vector pointing from the particle to its neighbour. */
    public abstract double radial(double r, double a, double beta);

    /** Force component along that unit vector turned by +90 degrees. */
    public double tangential(double r, double a, double beta) {
        return 0;
    }

    /** Whether {@link #tangential} can be non-zero (lets the inner loop skip it). */
    public boolean hasTangential() {
        return false;
    }

    /** Lower-case name used in the GUI and on the command line. */
    public String label() {
        return label;
    }

    /** Finds a law by its label, ignoring case. */
    public static ForceLaw byLabel(String name) {
        for (ForceLaw law : values()) {
            if (law.label.equalsIgnoreCase(name)) {
                return law;
            }
        }
        throw new IllegalArgumentException("unknown force law '" + name + "'");
    }

    /** Universal short-range repulsion: -1 at r = 0, 0 at r = beta. */
    static double core(double r, double beta) {
        return r / beta - 1;
    }

    /** Triangle on [beta, 1] with height 1 at the midpoint (1 + beta) / 2. */
    static double tent(double r, double beta) {
        return 1 - Math.abs(2 * r - 1 - beta) / (1 - beta);
    }
}
