package particlelife.sim;

/**
 * The tunable constants of the model. Lengths are in world units (the world is the square
 * [0, worldSize)^2, worldSize = 1 by default), times in seconds of simulated time.
 */
public final class PhysicsParams {

    private double worldSize = 1.0;
    private double interactionRadius = 0.03;
    private double repulsionRadius = 0.3;
    private double frictionHalfLife = 0.04;
    private double forceScale = 40.0;
    private double timeStep = 0.01;
    private boolean wrap = true;
    private ForceLaw law = ForceLaw.CLASSIC;

    public PhysicsParams() {
    }

    public PhysicsParams(PhysicsParams other) {
        worldSize = other.worldSize;
        interactionRadius = other.interactionRadius;
        repulsionRadius = other.repulsionRadius;
        frictionHalfLife = other.frictionHalfLife;
        forceScale = other.forceScale;
        timeStep = other.timeStep;
        wrap = other.wrap;
        law = other.law;
    }

    /** Side length L of the square world. */
    public double worldSize() {
        return worldSize;
    }

    public PhysicsParams worldSize(double value) {
        worldSize = positive(value, "world size");
        return this;
    }

    /** rMax: pairs further apart than this do not interact. At most half the world size. */
    public double interactionRadius() {
        return interactionRadius;
    }

    public PhysicsParams interactionRadius(double value) {
        interactionRadius = Math.min(positive(value, "interaction radius"), 0.5 * worldSize);
        return this;
    }

    /** beta: the hard core as a fraction of rMax, in (0, 1). */
    public double repulsionRadius() {
        return repulsionRadius;
    }

    public PhysicsParams repulsionRadius(double value) {
        if (!(value > 0 && value < 1)) {
            throw new IllegalArgumentException("repulsion radius must lie in (0, 1), got " + value);
        }
        repulsionRadius = value;
        return this;
    }

    /** Time after which a free particle has lost half of its speed. */
    public double frictionHalfLife() {
        return frictionHalfLife;
    }

    public PhysicsParams frictionHalfLife(double value) {
        frictionHalfLife = positive(value, "friction half-life");
        return this;
    }

    /** k: acceleration = k * rMax * (sum of the dimensionless pair forces), in 1/s^2. */
    public double forceScale() {
        return forceScale;
    }

    public PhysicsParams forceScale(double value) {
        if (!(value >= 0) || Double.isInfinite(value)) {
            throw new IllegalArgumentException("force scale must be finite and >= 0, got " + value);
        }
        forceScale = value;
        return this;
    }

    /** dt: simulated time per step. */
    public double timeStep() {
        return timeStep;
    }

    public PhysicsParams timeStep(double value) {
        timeStep = positive(value, "time step");
        return this;
    }

    /** True: periodic (torus) world. False: closed box with reflecting walls. */
    public boolean wrap() {
        return wrap;
    }

    public PhysicsParams wrap(boolean value) {
        wrap = value;
        return this;
    }

    public ForceLaw law() {
        return law;
    }

    public PhysicsParams law(ForceLaw value) {
        if (value == null) {
            throw new IllegalArgumentException("force law must not be null");
        }
        law = value;
        return this;
    }

    /** Velocity factor per step, 2^(-dt / halfLife). */
    public double dampingPerStep() {
        return StrictMath.pow(0.5, timeStep / frictionHalfLife);
    }

    private static double positive(double value, String what) {
        if (!(value > 0) || Double.isInfinite(value)) {
            throw new IllegalArgumentException(what + " must be finite and > 0, got " + value);
        }
        return value;
    }
}
