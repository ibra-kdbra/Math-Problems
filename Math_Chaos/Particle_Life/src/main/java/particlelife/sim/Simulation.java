package particlelife.sim;

import java.nio.FloatBuffer;
import java.util.Arrays;
import java.util.SplittableRandom;

/**
 * The particle system: positions, velocities and types of N particles plus the rules.
 *
 * <p>One {@link #step()} advances time by dt with a semi-implicit Euler scheme and
 * exponential friction:
 * <pre>
 *   a_i   = k rMax  sum_j F(|x_j - x_i| / rMax, M[t_i][t_j]) u_ij
 *   v_i  &lt;- 2^(-dt / halfLife) v_i + a_i dt
 *   x_i  &lt;- x_i + v_i dt
 * </pre>
 * where u_ij is the unit vector from particle i towards j (along the shortest way on the torus
 * when wrapping) and F is the {@link ForceLaw}. All accelerations are computed from the old
 * positions before any particle moves. Each particle's sum is formed in a fixed order, so a
 * run is reproducible from its seed whatever the number of threads. The physics uses only
 * correctly rounded arithmetic and {@link StrictMath}, so the same seed also gives the same
 * run on other machines and JDKs.
 */
public final class Simulation implements AutoCloseable {

    /** Largest supported number of types (the shader's palette array has this size). */
    public static final int MAX_TYPES = 32;
    /** Largest supported number of particles. */
    public static final int MAX_PARTICLES = 500_000;
    /** Floats per particle written by {@link #writeInstances}: x, y, vx, vy, type. */
    public static final int FLOATS_PER_PARTICLE = 5;

    private final PhysicsParams params;
    private final SplittableRandom random;
    private final CellGrid grid = new CellGrid();
    private WorkerPool workers;

    private RuleMatrix rules;
    private int count;
    private double[] x = new double[0];
    private double[] y = new double[0];
    private double[] vx = new double[0];
    private double[] vy = new double[0];
    private double[] ax = new double[0];
    private double[] ay = new double[0];
    private int[] type = new int[0];

    private long steps;
    private double time;

    /**
     * An empty system with the given rules. The seed drives every random choice made later
     * through this object (layouts, type assignment, presets, spawning).
     */
    public Simulation(PhysicsParams params, RuleMatrix rules, long seed, int threads) {
        if (rules.size() > MAX_TYPES) {
            throw new IllegalArgumentException("at most " + MAX_TYPES + " types are supported");
        }
        this.params = params;
        this.rules = rules.copy();
        this.random = new SplittableRandom(seed);
        this.workers = new WorkerPool(threads);
    }

    /** The common setup: n particles of k types, matrix from a preset, positions from a layout. */
    public static Simulation create(PhysicsParams params, long seed, int threads, int particles, int types,
                                    RulePreset preset, Layout layout, TypeLayout typeLayout) {
        Simulation sim = new Simulation(params, new RuleMatrix(types), seed, threads);
        sim.setRules(preset.create(types, sim.random));
        sim.setParticleCount(particles, layout);
        sim.assignTypes(typeLayout);
        return sim;
    }

    // ------------------------------------------------------------------ dynamics

    /** Advances the system by one time step. */
    public void step() {
        computeAccelerations();
        integrate();
    }

    /** Fills the acceleration arrays (dimensionless force sums) using the cell grid. */
    void computeAccelerations() {
        grid.rebuild(x, y, type, count, params.worldSize(), params.interactionRadius(), params.wrap());
        workers.forRange(count, this::accelerateRange);
    }

    private void accelerateRange(int from, int to) {
        double[] sum = new double[2];
        double[] px = grid.sortedX();
        double[] py = grid.sortedY();
        int[] pt = grid.sortedTag();
        int[] ids = grid.members();
        for (int i = from; i < to; i++) {
            sum[0] = 0;
            sum[1] = 0;
            int cell = grid.cellOf(i);
            int cells = grid.neighbourCount(cell);
            for (int c = 0; c < cells; c++) {
                int nc = grid.neighbour(cell, c);
                sumForces(i, px, py, pt, ids, grid.start(nc), grid.end(nc), sum);
            }
            ax[i] = sum[0];
            ay[i] = sum[1];
        }
    }

    /**
     * The same sums by checking every pair, O(N^2). Used by the tests as the reference for the
     * grid; results agree up to rounding, since only the order of the terms differs.
     */
    void bruteForceAccelerations(double[] outX, double[] outY) {
        double[] sum = new double[2];
        for (int i = 0; i < count; i++) {
            sum[0] = 0;
            sum[1] = 0;
            sumForces(i, x, y, type, null, 0, count, sum);
            outX[i] = sum[0];
            outY[i] = sum[1];
        }
    }

    /** The grid-based sums for the current positions (computed afresh), for the tests. */
    void gridAccelerations(double[] outX, double[] outY) {
        computeAccelerations();
        System.arraycopy(ax, 0, outX, 0, count);
        System.arraycopy(ay, 0, outY, 0, count);
    }

    /**
     * Adds to sum[0..1] the dimensionless forces on particle i from the candidates at positions
     * from..to-1 of the arrays px, py (coordinates) and pt (types). ids maps a position to the
     * particle index, or is null when positions are particle indices.
     */
    private void sumForces(int i, double[] px, double[] py, int[] pt, int[] ids, int from, int to, double[] sum) {
        final double size = params.worldSize();
        final double half = 0.5 * size;
        final double rMax = params.interactionRadius();
        final double r2Max = rMax * rMax;
        final double beta = params.repulsionRadius();
        final boolean wrap = params.wrap();
        final ForceLaw law = params.law();
        final boolean sideways = law.hasTangential();
        final double[] m = rules.entries();
        final int row = type[i] * rules.size();
        final double xi = x[i];
        final double yi = y[i];
        double fx = 0;
        double fy = 0;
        for (int k = from; k < to; k++) {
            int j = ids == null ? k : ids[k];
            if (j == i) {
                continue;
            }
            double dx = px[k] - xi;
            double dy = py[k] - yi;
            if (wrap) { // minimum image: positions are in [0, size), so one shift suffices
                if (dx > half) {
                    dx -= size;
                } else if (dx < -half) {
                    dx += size;
                }
                if (dy > half) {
                    dy -= size;
                } else if (dy < -half) {
                    dy += size;
                }
            }
            double d2 = dx * dx + dy * dy;
            if (d2 >= r2Max) {
                continue;
            }
            double d = Math.sqrt(d2);
            double ux;
            double uy;
            if (d > 0) {
                ux = dx / d;
                uy = dy / d;
            } else {
                // Two particles on the same spot: push them apart along a direction derived from
                // the pair, opposite for (i, j) and (j, i), so the result stays deterministic.
                double angle = 2 * Math.PI * (0.6180339887 * Math.min(i, j) + 0.3247179572 * Math.max(i, j));
                double sign = i < j ? 1 : -1;
                ux = sign * StrictMath.cos(angle);
                uy = sign * StrictMath.sin(angle);
            }
            double r = d / rMax;
            double a = m[row + pt[k]];
            double radial = law.radial(r, a, beta);
            fx += radial * ux;
            fy += radial * uy;
            if (sideways) {
                double t = law.tangential(r, a, beta);
                fx -= t * uy; // (ux, uy) turned by +90 degrees is (-uy, ux)
                fy += t * ux;
            }
        }
        sum[0] += fx;
        sum[1] += fy;
    }

    private void integrate() {
        double dt = params.timeStep();
        double damping = params.dampingPerStep();
        double gain = params.forceScale() * params.interactionRadius() * dt;
        double size = params.worldSize();
        boolean wrap = params.wrap();
        for (int i = 0; i < count; i++) {
            vx[i] = vx[i] * damping + ax[i] * gain;
            vy[i] = vy[i] * damping + ay[i] * gain;
            x[i] += vx[i] * dt;
            y[i] += vy[i] * dt;
            if (wrap) {
                x[i] = Torus.wrap(x[i], size);
                y[i] = Torus.wrap(y[i], size);
            } else {
                reflect(i, size);
            }
        }
        steps++;
        time += dt;
    }

    /** Mirrors a particle that left the box back inside and reverses that velocity component. */
    private void reflect(int i, double size) {
        if (x[i] < 0) {
            x[i] = -x[i];
            vx[i] = -vx[i];
        } else if (x[i] > size) {
            x[i] = 2 * size - x[i];
            vx[i] = -vx[i];
        }
        if (y[i] < 0) {
            y[i] = -y[i];
            vy[i] = -vy[i];
        } else if (y[i] > size) {
            y[i] = 2 * size - y[i];
            vy[i] = -vy[i];
        }
        x[i] = Math.min(size, Math.max(0, x[i])); // in case it was more than a box away
        y[i] = Math.min(size, Math.max(0, y[i]));
    }

    /** Brings every position into the world, e.g. after switching wrapping on or off. */
    public void confinePositions() {
        double size = params.worldSize();
        for (int i = 0; i < count; i++) {
            if (params.wrap()) {
                x[i] = Torus.wrap(x[i], size);
                y[i] = Torus.wrap(y[i], size);
            } else {
                x[i] = Math.min(size, Math.max(0, x[i]));
                y[i] = Math.min(size, Math.max(0, y[i]));
            }
        }
    }

    // ------------------------------------------------------------------ setup

    /** Places all particles anew according to a layout and sets their velocities to zero. */
    public void arrange(Layout layout) {
        layout.place(x, y, 0, count, params.worldSize(), random);
        Arrays.fill(vx, 0, count, 0);
        Arrays.fill(vy, 0, count, 0);
        confinePositions();
    }

    /** Gives every particle a new type according to a type layout; positions stay. */
    public void assignTypes(TypeLayout layout) {
        layout.assign(type, x, y, count, rules.size(), params.worldSize(), random);
    }

    /**
     * Changes the number of particles. Existing particles keep their state; new ones are placed
     * by the layout (at rest, random types); when shrinking, the last ones are removed.
     */
    public void setParticleCount(int n, Layout layout) {
        if (n < 0 || n > MAX_PARTICLES) {
            throw new IllegalArgumentException("particle count must lie in [0, " + MAX_PARTICLES + "], got " + n);
        }
        int old = count;
        ensureCapacity(n);
        count = n;
        if (n > old) {
            layout.place(x, y, old, n, params.worldSize(), random);
            for (int i = old; i < n; i++) {
                vx[i] = 0;
                vy[i] = 0;
                type[i] = random.nextInt(rules.size());
            }
            confinePositions();
        }
    }

    /** Replaces the rules. If the number of types changes, all types are assigned anew. */
    public void setRules(RuleMatrix m) {
        if (m.size() > MAX_TYPES) {
            throw new IllegalArgumentException("at most " + MAX_TYPES + " types are supported, got " + m.size());
        }
        boolean resized = m.size() != rules.size();
        rules = m.copy();
        if (resized) {
            assignTypes(TypeLayout.RANDOM);
        }
    }

    /**
     * Changes the number of types, keeping the overlapping part of the matrix and filling the
     * rest from a preset; every particle then gets a new type from the type layout.
     */
    public void setTypeCount(int k, RulePreset filler, TypeLayout typeLayout) {
        if (k < 1 || k > MAX_TYPES) {
            throw new IllegalArgumentException("type count must lie in [1, " + MAX_TYPES + "], got " + k);
        }
        if (k == rules.size()) {
            return;
        }
        rules = rules.resized(k, filler.create(k, random));
        assignTypes(typeLayout);
    }

    /** A fresh matrix from a preset, same number of types. */
    public void applyPreset(RulePreset preset) {
        rules = preset.create(rules.size(), random);
    }

    /** Sets one entry of the matrix. */
    public void setRule(int i, int j, double value) {
        rules.set(i, j, value);
    }

    private void ensureCapacity(int n) {
        if (x.length >= n) {
            return;
        }
        int cap = Math.max(n, Math.min(MAX_PARTICLES, x.length * 3 / 2 + 16));
        x = Arrays.copyOf(x, cap);
        y = Arrays.copyOf(y, cap);
        vx = Arrays.copyOf(vx, cap);
        vy = Arrays.copyOf(vy, cap);
        ax = Arrays.copyOf(ax, cap);
        ay = Arrays.copyOf(ay, cap);
        type = Arrays.copyOf(type, cap);
    }

    // ------------------------------------------------------------------ interaction

    /** Adds one particle at rest. Returns false when the particle limit is reached. */
    public boolean add(double px, double py, int t) {
        if (count >= MAX_PARTICLES) {
            return false;
        }
        if (t < 0 || t >= rules.size()) {
            throw new IllegalArgumentException("type " + t + " out of range");
        }
        ensureCapacity(count + 1);
        double size = params.worldSize();
        x[count] = params.wrap() ? Torus.wrap(px, size) : Math.min(size, Math.max(0, px));
        y[count] = params.wrap() ? Torus.wrap(py, size) : Math.min(size, Math.max(0, py));
        vx[count] = 0;
        vy[count] = 0;
        type[count] = t;
        count++;
        return true;
    }

    /**
     * Adds up to n particles uniformly in a disc. A negative type means a random type each.
     * Returns how many were added.
     */
    public int spawn(double cx, double cy, double radius, int n, int t) {
        int added = 0;
        for (int k = 0; k < n; k++) {
            double r = radius * Math.sqrt(random.nextDouble());
            double phi = 2 * Math.PI * random.nextDouble();
            int pt = t >= 0 ? Math.min(t, rules.size() - 1) : random.nextInt(rules.size());
            if (!add(cx + r * StrictMath.cos(phi), cy + r * StrictMath.sin(phi), pt)) {
                break;
            }
            added++;
        }
        return added;
    }

    /** Removes every particle within the radius of a point; keeps the order of the others. */
    public int erase(double cx, double cy, double radius) {
        int kept = 0;
        for (int i = 0; i < count; i++) {
            if (distanceTo(i, cx, cy) > radius) {
                x[kept] = x[i];
                y[kept] = y[i];
                vx[kept] = vx[i];
                vy[kept] = vy[i];
                type[kept] = type[i];
                kept++;
            }
        }
        int removed = count - kept;
        count = kept;
        return removed;
    }

    /** Shifts every particle within the radius of (cx, cy) by (dx, dy). */
    public int push(double cx, double cy, double radius, double dx, double dy) {
        int moved = 0;
        for (int i = 0; i < count; i++) {
            if (distanceTo(i, cx, cy) <= radius) {
                x[i] += dx;
                y[i] += dy;
                moved++;
            }
        }
        if (moved > 0) {
            confinePositions();
        }
        return moved;
    }

    private double distanceTo(int i, double cx, double cy) {
        if (params.wrap()) {
            return Torus.distance(cx, cy, x[i], y[i], params.worldSize());
        }
        double dx = x[i] - cx;
        double dy = y[i] - cy;
        return Math.sqrt(dx * dx + dy * dy);
    }

    // ------------------------------------------------------------------ read access

    /** Writes x, y, vx, vy, type of every particle as floats (for the GPU). */
    public void writeInstances(FloatBuffer out) {
        for (int i = 0; i < count; i++) {
            out.put((float) x[i]).put((float) y[i]).put((float) vx[i]).put((float) vy[i]).put(type[i]);
        }
    }

    /** Number of particles of each type. */
    public int[] typeHistogram() {
        int[] h = new int[rules.size()];
        for (int i = 0; i < count; i++) {
            h[type[i]]++;
        }
        return h;
    }

    /** Root mean square speed, in world units per second. */
    public double rmsSpeed() {
        double s = 0;
        for (int i = 0; i < count; i++) {
            s += vx[i] * vx[i] + vy[i] * vy[i];
        }
        return count == 0 ? 0 : Math.sqrt(s / count);
    }

    public int count() {
        return count;
    }

    public int typeCount() {
        return rules.size();
    }

    public double x(int i) {
        return x[i];
    }

    public double y(int i) {
        return y[i];
    }

    public double vx(int i) {
        return vx[i];
    }

    public double vy(int i) {
        return vy[i];
    }

    public int type(int i) {
        return type[i];
    }

    /** Sets the full state of one particle (used by tests and tools). */
    public void setParticle(int i, double px, double py, double pvx, double pvy, int t) {
        x[i] = px;
        y[i] = py;
        vx[i] = pvx;
        vy[i] = pvy;
        type[i] = t;
    }

    /** A copy of the current rules. */
    public RuleMatrix rules() {
        return rules.copy();
    }

    /** Matrix entry without copying the matrix. */
    public double rule(int i, int j) {
        return rules.get(i, j);
    }

    public PhysicsParams params() {
        return params;
    }

    public long steps() {
        return steps;
    }

    public double time() {
        return time;
    }

    public int threads() {
        return workers.threads();
    }

    /** Changes the number of physics threads; results do not depend on it. */
    public void setThreads(int threads) {
        if (threads != workers.threads()) {
            workers.close();
            workers = new WorkerPool(threads);
        }
    }

    @Override
    public void close() {
        workers.close();
    }
}
