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
    private SplittableRandom random;
    private final CellGrid grid = new CellGrid();
    private WorkerPool workers;

    private RuleMatrix rules;
    private int count;
    private double[] x = new double[0];
    private double[] y = new double[0];
    private double[] vx = new double[0];
    private double[] vy = new double[0];
    /** Accelerations in cell order (slot k belongs to particle {@code grid.member(k)}). */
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
        sim.rebuild(seed, particles, types, preset, layout, typeLayout);
        return sim;
    }

    /**
     * Starts the system over: restarts the random numbers from the seed, makes a matrix from the
     * preset, places the particles with the layout, gives them types (unless the layout does)
     * and resets the clock. The same arguments always give the same system.
     */
    public void rebuild(long seed, int particles, int types, RulePreset preset, Layout layout,
                        TypeLayout typeLayout) {
        if (types < 1 || types > MAX_TYPES) {
            throw new IllegalArgumentException("type count must lie in [1, " + MAX_TYPES + "], got " + types);
        }
        reseed(seed);
        rules = preset.create(types, random);
        count = 0;
        setParticleCount(particles, layout);
        if (!layout.setsTypes()) {
            assignTypes(typeLayout);
        }
        steps = 0;
        time = 0;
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
        Kernel kernel = new Kernel(params, rules);
        workers.forRange(count, (from, to) -> accelerateRange(kernel, from, to));
    }

    /**
     * Everything the pair loop needs, read once per step: the constants of the model, the
     * matrix and the law.
     */
    private static final class Kernel {
        final double size;
        final double half;
        final double rMax;
        final double invRMax;
        final double r2Max;
        final double beta;
        final boolean wrap;
        final ForceLaw law;
        final boolean sideways;
        final double[] matrix;
        final int types;

        Kernel(PhysicsParams params, RuleMatrix rules) {
            size = params.worldSize();
            half = 0.5 * size;
            rMax = params.interactionRadius();
            invRMax = 1 / rMax;
            r2Max = rMax * rMax;
            beta = params.repulsionRadius();
            wrap = params.wrap();
            law = params.law();
            sideways = law.hasTangential();
            matrix = rules.entries();
            types = rules.size();
        }
    }

    /**
     * Computes the sums for the particles at positions from..to-1 of the cell order. Walking in
     * that order keeps the particle's own data and its neighbours' data close together in memory.
     */
    private void accelerateRange(Kernel kernel, int from, int to) {
        double[] sum = new double[2];
        double[] px = grid.sortedX();
        double[] py = grid.sortedY();
        int[] pt = grid.sortedTag();
        int[] ids = grid.members();
        boolean shifted = grid.shifted();
        for (int k = from; k < to; k++) {
            sum[0] = 0;
            sum[1] = 0;
            int cell = grid.cellOfSlot(k);
            int cells = grid.neighbourCount(cell);
            for (int c = 0; c < cells; c++) {
                int nc = grid.neighbour(cell, c);
                double ox = shifted ? grid.shiftX(cell, c) * kernel.size : 0;
                double oy = shifted ? grid.shiftY(cell, c) * kernel.size : 0;
                sumForces(kernel, ids[k], k, px[k], py[k], pt[k], px, py, pt, ids, grid.start(nc), grid.end(nc),
                        ox, oy, kernel.wrap && !shifted, sum);
            }
            ax[k] = sum[0];
            ay[k] = sum[1];
        }
    }

    /**
     * The same sums by checking every pair, O(N^2). Used by the tests as the reference for the
     * grid; results agree up to rounding, since only the order of the terms differs.
     */
    void bruteForceAccelerations(double[] outX, double[] outY) {
        Kernel kernel = new Kernel(params, rules);
        double[] sum = new double[2];
        for (int i = 0; i < count; i++) {
            sum[0] = 0;
            sum[1] = 0;
            sumForces(kernel, i, i, x[i], y[i], type[i], x, y, type, null, 0, count, 0, 0, kernel.wrap, sum);
            outX[i] = sum[0];
            outY[i] = sum[1];
        }
    }

    /** The grid-based sums for the current positions (computed afresh), for the tests. */
    void gridAccelerations(double[] outX, double[] outY) {
        computeAccelerations();
        for (int i = 0; i < count; i++) {
            outX[i] = ax[grid.slotOf(i)];
            outY[i] = ay[grid.slotOf(i)];
        }
    }

    /**
     * Adds to sum[0..1] the dimensionless forces on a particle from the candidates at positions
     * from..to-1 of the arrays px, py (coordinates) and pt (types). The particle has index
     * {@code self}, sits at position {@code selfSlot} of those arrays (so it skips itself) and at
     * (xi, yi) with type {@code ti}. {@code ids} maps a position to the particle index, or is null
     * when positions are particle indices. The offsets (ox, oy) are added to the candidates'
     * coordinates (a periodic copy); with {@code minImage} differences are brought into
     * [-size/2, size/2] instead.
     */
    private static void sumForces(Kernel k, int self, int selfSlot, double xi, double yi, int ti,
                                  double[] px, double[] py, int[] pt, int[] ids, int from, int to,
                                  double ox, double oy, boolean minImage, double[] sum) {
        final double[] m = k.matrix;
        final int row = ti * k.types;
        final ForceLaw law = k.law;
        double fx = 0;
        double fy = 0;
        for (int q = from; q < to; q++) {
            if (q == selfSlot) {
                continue;
            }
            double dx = px[q] + ox - xi;
            double dy = py[q] + oy - yi;
            if (minImage) { // minimum image: positions are in [0, size), so one shift suffices
                if (dx > k.half) {
                    dx -= k.size;
                } else if (dx < -k.half) {
                    dx += k.size;
                }
                if (dy > k.half) {
                    dy -= k.size;
                } else if (dy < -k.half) {
                    dy += k.size;
                }
            }
            double d2 = dx * dx + dy * dy;
            if (d2 >= k.r2Max) {
                continue;
            }
            double d = Math.sqrt(d2);
            double ux;
            double uy;
            if (d > 0) {
                double inv = 1 / d;
                ux = dx * inv;
                uy = dy * inv;
            } else {
                // Two particles on the same spot: push them apart along a direction derived from
                // the pair, opposite for (i, j) and (j, i), so the result stays deterministic.
                int j = ids == null ? q : ids[q];
                double angle = 2 * Math.PI * (0.6180339887 * Math.min(self, j) + 0.3247179572 * Math.max(self, j));
                double sign = self < j ? 1 : -1;
                ux = sign * StrictMath.cos(angle);
                uy = sign * StrictMath.sin(angle);
            }
            double r = d * k.invRMax;
            double a = m[row + pt[q]];
            double radial = law.radial(r, a, k.beta);
            fx += radial * ux;
            fy += radial * uy;
            if (k.sideways) {
                double t = law.tangential(r, a, k.beta);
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
        workers.forRange(count, (from, to) -> {
            for (int i = from; i < to; i++) {
                int slot = grid.slotOf(i);
                vx[i] = vx[i] * damping + ax[slot] * gain;
                vy[i] = vy[i] * damping + ay[slot] * gain;
                x[i] += vx[i] * dt;
                y[i] += vy[i] * dt;
                if (wrap) {
                    x[i] = Torus.wrap(x[i], size);
                    y[i] = Torus.wrap(y[i], size);
                } else {
                    reflect(i, size);
                }
            }
        });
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

    /** Restarts the random number generator, so later random choices follow from this seed. */
    public void reseed(long seed) {
        random = new SplittableRandom(seed);
    }

    /**
     * Places all particles anew according to a layout and sets their velocities to zero. A layout
     * that {@linkplain Layout#setsTypes() sets types} also replaces the types.
     */
    public void arrange(Layout layout) {
        layout.place(new Layout.Placement(x, y, type, 0, count, rules.size(), params.worldSize(), random));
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
            layout.place(new Layout.Placement(x, y, type, old, n, rules.size(), params.worldSize(), random));
            for (int i = old; i < n; i++) {
                vx[i] = 0;
                vy[i] = 0;
                if (!layout.setsTypes()) {
                    type[i] = random.nextInt(rules.size());
                }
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
        return spawn(cx, cy, CursorShape.CIRCLE, radius, n, t);
    }

    /**
     * Adds up to n particles uniformly in a shape (the whole world for
     * {@link CursorShape#EVERYTHING}). A negative type means a random type each. Returns how many
     * were added.
     */
    public int spawn(double cx, double cy, CursorShape shape, double radius, int n, int t) {
        int added = 0;
        double size = params.worldSize();
        for (int k = 0; k < n; k++) {
            double px;
            double py;
            switch (shape) {
                case SQUARE -> {
                    px = cx + radius * (2 * random.nextDouble() - 1);
                    py = cy + radius * (2 * random.nextDouble() - 1);
                }
                case EVERYTHING -> {
                    px = size * random.nextDouble();
                    py = size * random.nextDouble();
                }
                default -> {
                    double r = radius * Math.sqrt(random.nextDouble());
                    double phi = 2 * Math.PI * random.nextDouble();
                    px = cx + r * StrictMath.cos(phi);
                    py = cy + r * StrictMath.sin(phi);
                }
            }
            int pt = t >= 0 ? Math.min(t, rules.size() - 1) : random.nextInt(rules.size());
            if (!add(px, py, pt)) {
                break;
            }
            added++;
        }
        return added;
    }

    /** Removes every particle within the radius of a point; keeps the order of the others. */
    public int erase(double cx, double cy, double radius) {
        return erase(cx, cy, CursorShape.CIRCLE, radius);
    }

    /** Removes every particle inside a shape around a point; keeps the order of the others. */
    public int erase(double cx, double cy, CursorShape shape, double radius) {
        int kept = 0;
        for (int i = 0; i < count; i++) {
            if (!inside(i, cx, cy, shape, radius)) {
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
        return push(cx, cy, CursorShape.CIRCLE, radius, dx, dy);
    }

    /** Shifts every particle inside a shape around (cx, cy) by (dx, dy). */
    public int push(double cx, double cy, CursorShape shape, double radius, double dx, double dy) {
        int moved = 0;
        for (int i = 0; i < count; i++) {
            if (inside(i, cx, cy, shape, radius)) {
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

    private boolean inside(int i, double cx, double cy, CursorShape shape, double radius) {
        double dx;
        double dy;
        if (params.wrap()) {
            dx = Torus.delta(cx, x[i], params.worldSize());
            dy = Torus.delta(cy, y[i], params.worldSize());
        } else {
            dx = x[i] - cx;
            dy = y[i] - cy;
        }
        return shape.contains(dx, dy, radius);
    }

    /**
     * The particle nearest to a point, or -1 if none lies within maxDistance (measured along the
     * shortest way when the world wraps).
     */
    public int nearest(double px, double py, double maxDistance) {
        int best = -1;
        double bestD2 = maxDistance * maxDistance;
        for (int i = 0; i < count; i++) {
            double dx = params.wrap() ? Torus.delta(px, x[i], params.worldSize()) : x[i] - px;
            double dy = params.wrap() ? Torus.delta(py, y[i], params.worldSize()) : y[i] - py;
            double d2 = dx * dx + dy * dy;
            if (d2 <= bestD2) {
                bestD2 = d2;
                best = i;
            }
        }
        return best;
    }

    /** How many other particles lie within the interaction radius of particle i. */
    public int neighbourCount(int i) {
        double r2 = params.interactionRadius() * params.interactionRadius();
        int n = 0;
        for (int j = 0; j < count; j++) {
            if (j == i) {
                continue;
            }
            double dx = params.wrap() ? Torus.delta(x[i], x[j], params.worldSize()) : x[j] - x[i];
            double dy = params.wrap() ? Torus.delta(y[i], y[j], params.worldSize()) : y[j] - y[i];
            if (dx * dx + dy * dy < r2) {
                n++;
            }
        }
        return n;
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
