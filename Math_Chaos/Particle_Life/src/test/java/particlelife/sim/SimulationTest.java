package particlelife.sim;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import java.util.SplittableRandom;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SimulationTest {

    private static Simulation randomSystem(PhysicsParams params, long seed, int threads, int n, RulePreset preset) {
        return Simulation.create(params, seed, threads, n, 5, preset, Layout.UNIFORM, TypeLayout.RANDOM);
    }

    /** A system with the given particles (x, y pairs), all of type 0, at rest. */
    private static Simulation particlesAt(PhysicsParams params, RuleMatrix rules, double... xy) {
        Simulation sim = new Simulation(params, rules, 1, 1);
        for (int i = 0; i < xy.length; i += 2) {
            sim.add(xy[i], xy[i + 1], 0);
        }
        return sim;
    }

    // ------------------------------------------------------------------ neighbour grid vs brute force

    @ParameterizedTest
    @EnumSource(ForceLaw.class)
    void gridSumsEqualBruteForceSums(ForceLaw law) {
        for (boolean wrap : new boolean[]{true, false}) {
            for (double radius : new double[]{0.02, 0.06, 0.3, 0.5}) {
                PhysicsParams p = new PhysicsParams().law(law).wrap(wrap).interactionRadius(radius);
                int n = radius > 0.1 ? 700 : 2500; // keep the O(N^2) reference affordable
                try (Simulation sim = randomSystem(p, 3, 2, n, RulePreset.RANDOM)) {
                    // let structure form, so cells are unevenly filled
                    for (int s = 0; s < 20; s++) {
                        sim.step();
                    }
                    double[] gx = new double[sim.count()];
                    double[] gy = new double[sim.count()];
                    double[] bx = new double[sim.count()];
                    double[] by = new double[sim.count()];
                    sim.gridAccelerations(gx, gy);
                    sim.bruteForceAccelerations(bx, by);
                    double largest = 0;
                    for (int i = 0; i < sim.count(); i++) {
                        // only the order of the terms differs; the inverse laws have large terms
                        double tolerance = 1e-9 + 1e-12 * (Math.abs(bx[i]) + Math.abs(by[i]));
                        assertEquals(bx[i], gx[i], tolerance, "x, particle " + i + ", wrap " + wrap + ", radius " + radius + ", " + law);
                        assertEquals(by[i], gy[i], tolerance, "y, particle " + i + ", wrap " + wrap + ", radius " + radius + ", " + law);
                        largest = Math.max(largest, Math.abs(bx[i]) + Math.abs(by[i]));
                    }
                    assertTrue(largest > 0.1, "forces should not all vanish");
                }
            }
        }
    }

    // ------------------------------------------------------------------ determinism

    @Test
    void sameSeedGivesTheSameRunWhateverTheThreadCount() {
        PhysicsParams p = new PhysicsParams();
        double[][] reference = null;
        for (int threads : new int[]{1, 3, 4}) {
            try (Simulation sim = randomSystem(new PhysicsParams(p), 2024, threads, 4000, RulePreset.RANDOM)) {
                for (int s = 0; s < 60; s++) {
                    sim.step();
                }
                double[][] state = state(sim);
                if (reference == null) {
                    reference = state;
                } else {
                    for (int k = 0; k < state.length; k++) {
                        assertArrayEquals(reference[k], state[k], 0, "threads = " + threads);
                    }
                }
            }
        }
    }

    @Test
    void differentSeedsGiveDifferentRuns() {
        try (Simulation a = randomSystem(new PhysicsParams(), 1, 1, 500, RulePreset.RANDOM);
             Simulation b = randomSystem(new PhysicsParams(), 2, 1, 500, RulePreset.RANDOM)) {
            assertNotEquals(a.rules(), b.rules());
            assertFalse(java.util.Arrays.equals(state(a)[0], state(b)[0]));
        }
    }

    private static double[][] state(Simulation sim) {
        int n = sim.count();
        double[][] s = new double[5][n];
        for (int i = 0; i < n; i++) {
            s[0][i] = sim.x(i);
            s[1][i] = sim.y(i);
            s[2][i] = sim.vx(i);
            s[3][i] = sim.vy(i);
            s[4][i] = sim.type(i);
        }
        return s;
    }

    // ------------------------------------------------------------------ the integrator

    @Test
    void oneStepFromRestMatchesTheFormula() {
        PhysicsParams p = new PhysicsParams().interactionRadius(0.1).repulsionRadius(0.3)
                .forceScale(10).timeStep(0.01).frictionHalfLife(0.05);
        double d = 0.065; // r = 0.65 = (1 + beta) / 2, the peak of the tent
        try (Simulation sim = particlesAt(p, RuleMatrix.of(new double[]{0.8}), 0.5, 0.5, 0.5 + d, 0.5)) {
            sim.step();
            double accel = p.forceScale() * p.interactionRadius() * 0.8; // k rMax F
            double v = accel * p.timeStep();
            assertEquals(v, sim.vx(0), 1e-15);
            assertEquals(-v, sim.vx(1), 1e-15);
            assertEquals(0.5 + v * p.timeStep(), sim.x(0), 1e-15);
            assertEquals(0.5 + d - v * p.timeStep(), sim.x(1), 1e-15);
            assertEquals(0, sim.vy(0), 0);
            assertEquals(p.timeStep(), sim.time(), 1e-15);
            assertEquals(1, sim.steps());
        }
    }

    @Test
    void frictionHalvesTheSpeedAfterOneHalfLife() {
        PhysicsParams p = new PhysicsParams().timeStep(0.005).frictionHalfLife(0.1);
        try (Simulation sim = particlesAt(p, new RuleMatrix(1), 0.5, 0.5)) {
            sim.setParticle(0, 0.5, 0.5, 0.3, -0.2, 0);
            for (int s = 0; s < 20; s++) { // 20 * 0.005 = 0.1 s
                sim.step();
            }
            assertEquals(0.15, sim.vx(0), 1e-12);
            assertEquals(-0.1, sim.vy(0), 1e-12);
            assertEquals(Math.pow(0.5, 0.05), p.dampingPerStep(), 1e-15);
        }
    }

    @ParameterizedTest
    @EnumSource(ForceLaw.class)
    void symmetricRulesConserveMomentumUpToFriction(ForceLaw law) {
        PhysicsParams p = new PhysicsParams().law(law).interactionRadius(0.05);
        try (Simulation sim = randomSystem(p, 8, 2, 3000, RulePreset.SYMMETRIC)) {
            double[] ax = new double[sim.count()];
            double[] ay = new double[sim.count()];
            for (int s = 0; s < 30; s++) {
                sim.gridAccelerations(ax, ay);
                double sumX = 0;
                double sumY = 0;
                double scale = 0;
                for (int i = 0; i < sim.count(); i++) {
                    sumX += ax[i];
                    sumY += ay[i];
                    scale += Math.abs(ax[i]) + Math.abs(ay[i]);
                }
                // Newton's third law: pair forces cancel, so the total is zero up to rounding
                assertEquals(0, sumX, 1e-9 * scale);
                assertEquals(0, sumY, 1e-9 * scale);
                double px = momentum(sim, true);
                sim.step();
                assertEquals(p.dampingPerStep() * px, momentum(sim, true), 1e-9 * (1 + scale));
            }
        }
    }

    @Test
    void asymmetricRulesBreakNewtonsThirdLaw() {
        // type 0 chases type 1, type 1 flees from type 0: both accelerate the same way
        RuleMatrix chase = RuleMatrix.of(new double[]{0, 1}, new double[]{-1, 0});
        PhysicsParams p = new PhysicsParams().interactionRadius(0.1);
        try (Simulation sim = new Simulation(p, chase, 1, 1)) {
            sim.add(0.40, 0.5, 0);
            sim.add(0.47, 0.5, 1);
            sim.step();
            assertTrue(sim.vx(0) > 0 && sim.vx(1) > 0, "the pair runs off together");
        }
    }

    @Test
    void swirlMakesAPairCircleCounterClockwiseOnScreen() {
        PhysicsParams p = new PhysicsParams().law(ForceLaw.SWIRL).interactionRadius(0.1);
        try (Simulation sim = particlesAt(p, RuleMatrix.of(new double[]{0.5}), 0.5, 0.5, 0.565, 0.5)) {
            for (int s = 0; s < 5; s++) {
                sim.step();
            }
            // with y pointing down, a decreasing atan2 angle is a counter-clockwise turn on screen
            double angle = Math.atan2(sim.y(1) - sim.y(0), sim.x(1) - sim.x(0));
            assertTrue(angle < 0, "angle " + angle);
            assertEquals(0.5325, (sim.x(0) + sim.x(1)) / 2, 1e-12, "the pair turns about its centre");
        }
    }

    private static double momentum(Simulation sim, boolean xComponent) {
        double sum = 0;
        for (int i = 0; i < sim.count(); i++) {
            sum += xComponent ? sim.vx(i) : sim.vy(i);
        }
        return sum;
    }

    // ------------------------------------------------------------------ simple two-body behaviour

    @Test
    void coreRepulsionSeparatesOverlappingParticles() {
        PhysicsParams p = new PhysicsParams().interactionRadius(0.05).repulsionRadius(0.3);
        try (Simulation sim = particlesAt(p, new RuleMatrix(1), 0.5, 0.5, 0.501, 0.5, 0.5, 0.5)) {
            for (int s = 0; s < 400; s++) {
                sim.step();
            }
            for (int i = 0; i < 3; i++) {
                for (int j = i + 1; j < 3; j++) {
                    double d = Torus.distance(sim.x(i), sim.y(i), sim.x(j), sim.y(j), 1);
                    assertTrue(d > 0.9 * 0.3 * 0.05, "pair " + i + "," + j + " still overlaps: " + d);
                }
            }
        }
    }

    @Test
    void attractionPullsAPairToTheEdgeOfTheCore() {
        PhysicsParams p = new PhysicsParams().interactionRadius(0.05).repulsionRadius(0.3);
        try (Simulation sim = particlesAt(p, RuleMatrix.of(new double[]{1}), 0.5, 0.5, 0.54, 0.5)) {
            for (int s = 0; s < 1000; s++) {
                sim.step();
            }
            double d = Torus.distance(sim.x(0), sim.y(0), sim.x(1), sim.y(1), 1);
            assertEquals(0.3 * 0.05, d, 0.002, "settles where core repulsion and attraction meet");
            assertEquals(0.52, (sim.x(0) + sim.x(1)) / 2, 1e-9, "the centre of mass stays put");
        }
    }

    @Test
    void particlesCrossTheEdgeOfTheTorus() {
        PhysicsParams p = new PhysicsParams().wrap(true);
        try (Simulation sim = particlesAt(p, new RuleMatrix(1), 0.999, 0.001)) {
            sim.setParticle(0, 0.999, 0.001, 1.0, -1.0, 0);
            sim.step();
            assertTrue(sim.x(0) >= 0 && sim.x(0) < 0.01, "x wrapped to " + sim.x(0));
            assertTrue(sim.y(0) > 0.99 && sim.y(0) < 1, "y wrapped to " + sim.y(0));
        }
    }

    @Test
    void forcesActAcrossTheEdgeOnlyWhenWrapping() {
        RuleMatrix attract = RuleMatrix.of(new double[]{1});
        for (boolean wrap : new boolean[]{true, false}) {
            PhysicsParams p = new PhysicsParams().wrap(wrap).interactionRadius(0.1);
            try (Simulation sim = particlesAt(p, attract, 0.02, 0.5, 0.95, 0.5)) {
                sim.step();
                if (wrap) {
                    assertTrue(sim.vx(0) < 0 && sim.vx(1) > 0, "neighbours across the edge attract");
                } else {
                    assertEquals(0, sim.vx(0), 0);
                    assertEquals(0, sim.vx(1), 0);
                }
            }
        }
    }

    @Test
    void wallsReflectWhenNotWrapping() {
        PhysicsParams p = new PhysicsParams().wrap(false);
        try (Simulation sim = particlesAt(p, new RuleMatrix(1), 0.999, 0.5)) {
            sim.setParticle(0, 0.999, 0.002, 1.0, -1.0, 0);
            sim.step();
            assertTrue(sim.x(0) <= 1 && sim.x(0) > 0.98, "x = " + sim.x(0));
            assertTrue(sim.vx(0) < 0, "bounced off the right wall");
            assertTrue(sim.y(0) >= 0 && sim.vy(0) > 0, "bounced off the top wall");
        }
    }

    // ------------------------------------------------------------------ editing the system

    @Test
    void particleAndTypeCountsCanChange() {
        PhysicsParams p = new PhysicsParams();
        try (Simulation sim = Simulation.create(p, 4, 1, 1000, 4, RulePreset.RANDOM, Layout.DISK, TypeLayout.BALANCED)) {
            assertArrayEquals(new int[]{250, 250, 250, 250}, sim.typeHistogram());
            RuleMatrix before = sim.rules();
            double x0 = sim.x(0);
            sim.setParticleCount(1500, Layout.UNIFORM);
            assertEquals(1500, sim.count());
            assertEquals(x0, sim.x(0), 0, "existing particles are kept");
            sim.setParticleCount(200, Layout.UNIFORM);
            assertEquals(200, sim.count());

            sim.setTypeCount(6, RulePreset.ZERO, TypeLayout.BALANCED);
            assertEquals(6, sim.typeCount());
            for (int i = 0; i < 6; i++) {
                for (int j = 0; j < 6; j++) {
                    double expected = i < 4 && j < 4 ? before.get(i, j) : 0;
                    assertEquals(expected, sim.rule(i, j), 0, "entry " + i + "," + j);
                }
            }
            for (int i = 0; i < sim.count(); i++) {
                assertTrue(sim.type(i) >= 0 && sim.type(i) < 6);
            }
            assertThrows(IllegalArgumentException.class, () -> sim.setTypeCount(Simulation.MAX_TYPES + 1,
                    RulePreset.ZERO, TypeLayout.RANDOM));
        }
    }

    @Test
    void spawnEraseAndPushActInsideTheCursor() {
        PhysicsParams p = new PhysicsParams();
        try (Simulation sim = new Simulation(p, new RuleMatrix(3), 6, 1)) {
            assertEquals(500, sim.spawn(0.98, 0.5, 0.05, 500, -1));
            assertEquals(500, sim.count());
            for (int i = 0; i < sim.count(); i++) {
                assertTrue(Torus.distance(0.98, 0.5, sim.x(i), sim.y(i), 1) <= 0.05 + 1e-12);
                assertTrue(sim.x(i) >= 0 && sim.x(i) < 1, "spawned positions are wrapped");
            }
            int[] histogram = sim.typeHistogram();
            assertTrue(histogram[0] > 100 && histogram[1] > 100 && histogram[2] > 100, "random types");

            int moved = sim.push(0.98, 0.5, 0.02, 0.0, 0.25);
            assertTrue(moved > 0 && moved < 500);
            int near = 0;
            for (int i = 0; i < sim.count(); i++) {
                if (Torus.distance(0.98, 0.75, sim.x(i), sim.y(i), 1) <= 0.02 + 1e-12) {
                    near++;
                }
            }
            assertEquals(moved, near, "the pushed particles now sit around the new point");

            int removed = sim.erase(0.98, 0.5, 0.03);
            assertEquals(500 - removed, sim.count());
            for (int i = 0; i < sim.count(); i++) {
                assertTrue(Torus.distance(0.98, 0.5, sim.x(i), sim.y(i), 1) > 0.03);
            }
        }
    }

    @Test
    void layoutsAndTypeLayoutsStayInRange() {
        SplittableRandom rng = new SplittableRandom(3);
        for (Layout layout : Layout.values()) {
            for (boolean wrap : new boolean[]{true, false}) {
                PhysicsParams p = new PhysicsParams().wrap(wrap);
                try (Simulation sim = Simulation.create(p, rng.nextLong(), 1, 2000, 7, RulePreset.RANDOM,
                        layout, TypeLayout.RANDOM)) {
                    for (TypeLayout tl : TypeLayout.values()) {
                        sim.assignTypes(tl);
                        int[] h = sim.typeHistogram();
                        assertEquals(2000, java.util.Arrays.stream(h).sum());
                        for (int i = 0; i < sim.count(); i++) {
                            assertTrue(sim.x(i) >= 0 && sim.x(i) <= 1 && sim.y(i) >= 0 && sim.y(i) <= 1,
                                    layout + " put a particle outside the world");
                            assertTrue(sim.type(i) >= 0 && sim.type(i) < 7);
                        }
                    }
                }
            }
        }
    }

    /**
     * A pinned result: the physics uses only correctly rounded arithmetic and StrictMath, so this
     * fingerprint is the same on every JDK, platform and thread count. A change here means the
     * numerical behaviour of the simulation changed.
     */
    @ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(ints = {1, 3})
    void theStateAfterFortyStepsHasAKnownFingerprint(int threads) {
        PhysicsParams p = new PhysicsParams();
        try (Simulation sim = Simulation.create(p, 7, threads, 2500, 6, RulePreset.RANDOM, Layout.UNIFORM,
                TypeLayout.RANDOM)) {
            for (int s = 0; s < 40; s++) {
                sim.step();
            }
            long fingerprint = 17;
            for (int i = 0; i < sim.count(); i++) {
                fingerprint = 31 * fingerprint + Double.doubleToLongBits(sim.x(i));
                fingerprint = 31 * fingerprint + Double.doubleToLongBits(sim.y(i));
            }
            assertEquals(PINNED, String.format("%016x", fingerprint));
        }
    }

    private static final String PINNED = "348bf29f7413c10c";
}
