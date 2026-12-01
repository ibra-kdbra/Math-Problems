package particlelife.sim;

/**
 * How strongly a particle is pushed or pulled by one neighbour, as a function of the
 * normalised distance {@code r = d / rMax} (0 &lt;= r &lt; 1), the matrix entry {@code a}
 * between the two types, and the repulsion radius {@code beta} (0 &lt; beta &lt; 1).
 *
 * <p>A law has two components: the <em>radial</em> force along the line towards the neighbour
 * (positive = attraction) and the <em>tangential</em> force at a right angle to it (the unit
 * vector towards the neighbour turned by +90 degrees in world coordinates; with y pointing down
 * on screen a positive tangential force makes the particle circle its neighbour
 * counter-clockwise as seen in the window). Nothing acts at {@code r >= 1}.
 *
 * <p>The first four laws share one hard core: for {@code r < beta} every pair repels with
 * {@code r / beta - 1}, which is -1 at contact and 0 at {@code beta}, whatever the matrix says.
 * The inverse laws divide the classic force by r or r squared (with r not below
 * {@value #R_MIN}, so the force stays finite), the rotators add a sideways force, and the
 * planets law is a plain inverse-square attraction that ignores the matrix.
 */
public enum ForceLaw implements Named {

    /** A tent: 0 at beta, rising linearly to {@code a} halfway to 1, back to 0 at r = 1. */
    CLASSIC("classic", "particle life"),

    /** Same peak and support as the tent, but a half sine wave: smooth at the peak. */
    SMOOTH("smooth"),

    /**
     * Only the core acts along the connecting line; the matrix tent acts at a right angle to
     * it, so clusters start to rotate and orbit each other.
     */
    SWIRL("swirl"),

    /** The classic force divided by r: longer reach, much stronger close up. */
    INVERSE("inverse", "particle life / r"),

    /** The classic force divided by r squared: very strong close up, weak far away. */
    INVERSE_SQUARE("inverse-square", "particle life / r^2"),

    /**
     * Sideways force {@code a (1 - r)} on top of the core: a positive entry makes the particle
     * circle its neighbour, with strength falling off linearly to r = 1.
     */
    ROTATOR("rotator", "rotator 90deg"),

    /**
     * A pull of strength {@code 1 - r} in the direction of the neighbour turned by {@code a * 180}
     * degrees: a = 0 attracts, a = 0.5 swirls, a = +-1 repels; a core keeps particles apart.
     */
    ROTATOR_ATTRACT("rotator-attract", "rotator attr", "rotator attractor"),

    /** Gravity: attraction {@code 0.01 / r^2} between all particles, whatever the matrix says. */
    PLANETS("planets");

    /** Smallest r used by the laws with a negative power of r. */
    public static final double R_MIN = 0.02;
    /** Strength of the gravity of the planets law (at r = 1). */
    public static final double PLANET_STRENGTH = 0.01;

    private final String label;
    private final String[] aliases;

    ForceLaw(String label, String... aliases) {
        this.label = label;
        this.aliases = aliases;
    }

    /** Force component along the unit vector pointing from the particle to its neighbour. */
    public double radial(double r, double a, double beta) {
        if (r >= 1) {
            return 0;
        }
        if (this == CLASSIC) { // the default law: no table lookup for the switch below
            return r < beta ? core(r, beta) : a * tent(r, beta);
        }
        switch (this) {
            case SMOOTH:
                return r < beta ? core(r, beta) : a * StrictMath.sin(Math.PI * (r - beta) / (1 - beta));
            case SWIRL:
            case ROTATOR:
                return r < beta ? core(r, beta) : 0;
            case INVERSE:
                return (r < beta ? core(r, beta) : a * tent(r, beta)) / Math.max(r, R_MIN);
            case INVERSE_SQUARE: {
                double q = Math.max(r, R_MIN);
                return (r < beta ? core(r, beta) : a * tent(r, beta)) / (q * q);
            }
            case ROTATOR_ATTRACT:
                return (1 - r) * StrictMath.cos(Math.PI * a) + (r < beta ? 2 * core(r, beta) : 0);
            case PLANETS: {
                double q = Math.max(r, R_MIN);
                return PLANET_STRENGTH / (q * q);
            }
            default:
                throw new IllegalStateException(name());
        }
    }

    /** Force component along that unit vector turned by +90 degrees. */
    public double tangential(double r, double a, double beta) {
        if (r >= 1) {
            return 0;
        }
        switch (this) {
            case SWIRL:
                return r >= beta ? a * tent(r, beta) : 0;
            case ROTATOR:
                return a * (1 - r);
            case ROTATOR_ATTRACT:
                return (1 - r) * StrictMath.sin(Math.PI * a);
            default:
                return 0;
        }
    }

    /** Whether {@link #tangential} can be non-zero (lets the inner loop skip it). */
    public boolean hasTangential() {
        return this == SWIRL || this == ROTATOR || this == ROTATOR_ATTRACT;
    }

    /** Whether the matrix has any influence (false for the planets law). */
    public boolean usesMatrix() {
        return this != PLANETS;
    }

    /**
     * Whether the law has the plain hard core (exactly -1 at contact and 0 at beta, never
     * attractive inside it) and goes continuously to zero at r = 1.
     */
    public boolean hasPlainCore() {
        return this == CLASSIC || this == SMOOTH || this == SWIRL || this == ROTATOR;
    }

    @Override
    public String label() {
        return label;
    }

    @Override
    public String[] aliases() {
        return aliases.clone();
    }

    /** Finds a law by its label or an alias, ignoring case, spaces and punctuation. */
    public static ForceLaw byLabel(String name) {
        return Names.find(values(), name, "force law");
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
