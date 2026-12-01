package particlelife.sim;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** What the additional force laws do to particles, through the whole simulation step. */
class LawDynamicsTest {

    private static Simulation pair(ForceLaw law, double a, double gap, double rMax) {
        PhysicsParams p = new PhysicsParams().law(law).interactionRadius(rMax);
        Simulation sim = new Simulation(p, RuleMatrix.of(new double[]{a}), 1, 1);
        sim.add(0.5, 0.5, 0);
        sim.add(0.5 + gap, 0.5, 0);
        return sim;
    }

    @Test
    void planetsAttractWhateverTheMatrixSays() {
        for (double a : new double[]{-1, 0, 1}) {
            try (Simulation sim = pair(ForceLaw.PLANETS, a, 0.05, 0.1)) {
                sim.step();
                assertTrue(sim.vx(0) > 0 && sim.vx(1) < 0, "pulled together for a = " + a);
                assertEquals(sim.vx(0), -sim.vx(1), 1e-15, "equal and opposite");
            }
        }
    }

    @Test
    void planetsFollowTheInverseSquareLaw() {
        // a step from rest: v = k rMax F dt with F = 0.01 / r^2 and r = gap / rMax
        double rMax = 0.1;
        PhysicsParams p = new PhysicsParams().law(ForceLaw.PLANETS).interactionRadius(rMax);
        for (double gap : new double[]{0.02, 0.04, 0.08}) {
            try (Simulation sim = pair(ForceLaw.PLANETS, 0, gap, rMax)) {
                sim.step();
                double r = gap / rMax;
                double expected = p.forceScale() * rMax * ForceLaw.PLANET_STRENGTH / (r * r) * p.timeStep();
                assertEquals(expected, sim.vx(0), 1e-12 * expected);
            }
        }
    }

    @Test
    void rotatorMakesAPairSpinWhileTheCoreKeepsItApart() {
        // with a > 0 the sideways force turns the line between the particles counter-clockwise on screen
        try (Simulation sim = pair(ForceLaw.ROTATOR, 0.8, 0.06, 0.1)) {
            for (int s = 0; s < 40; s++) {
                sim.step();
            }
            double angle = Math.atan2(sim.y(1) - sim.y(0), sim.x(1) - sim.x(0));
            assertTrue(Math.abs(angle) > 0.05, "the pair has turned: " + angle);
            assertTrue(angle < 0, "counter-clockwise on screen (y down): " + angle);
            assertEquals(0.5 + 0.03, 0.5 * (sim.x(0) + sim.x(1)), 1e-9, "turning about the centre of the pair");
        }
    }

    @Test
    void rotatorAttractWithZeroEntryPullsTheParticlesTogether() {
        try (Simulation sim = pair(ForceLaw.ROTATOR_ATTRACT, 0, 0.06, 0.1)) {
            sim.step();
            assertTrue(sim.vx(0) > 0 && sim.vx(1) < 0);
            assertEquals(0, sim.vy(0), 1e-15);
        }
        // with a = 1/2 the same pair is pushed sideways instead
        try (Simulation sim = pair(ForceLaw.ROTATOR_ATTRACT, 0.5, 0.06, 0.1)) {
            sim.step();
            assertEquals(0, sim.vx(0), 1e-15);
            assertTrue(Math.abs(sim.vy(0)) > 1e-6);
            assertEquals(-sim.vy(0), sim.vy(1), 1e-15);
        }
    }

    @Test
    void inverseLawsActMoreStronglyUpClose() {
        double near = 0.02;
        double far = 0.06;
        double[] ratio = new double[3];
        ForceLaw[] laws = {ForceLaw.CLASSIC, ForceLaw.INVERSE, ForceLaw.INVERSE_SQUARE};
        for (int i = 0; i < laws.length; i++) {
            try (Simulation a = pair(laws[i], 0.5, near, 0.1); Simulation b = pair(laws[i], 0.5, far, 0.1)) {
                a.step();
                b.step();
                ratio[i] = Math.abs(a.vx(0)) / Math.abs(b.vx(0));
            }
        }
        assertTrue(ratio[1] > ratio[0] * 1.5, "r^-1 law: near/far force ratio " + ratio[1] + " vs " + ratio[0]);
        assertTrue(ratio[2] > ratio[1] * 1.5, "r^-2 law: near/far force ratio " + ratio[2] + " vs " + ratio[1]);
    }

    @Test
    void everyLawKeepsASymmetricSystemsMomentumDecayingExactly() {
        for (ForceLaw law : ForceLaw.values()) {
            PhysicsParams p = new PhysicsParams().law(law).interactionRadius(0.06);
            try (Simulation sim = Simulation.create(p, 3, 2, 800, 4, RulePreset.SYMMETRIC, Layout.UNIFORM,
                    TypeLayout.RANDOM)) {
                double px = 0;
                double py = 0;
                for (int i = 0; i < sim.count(); i++) {
                    px += sim.vx(i);
                    py += sim.vy(i);
                }
                assertEquals(0, px, 0);
                for (int s = 0; s < 10; s++) {
                    sim.step();
                }
                px = 0;
                py = 0;
                double scale = 0;
                for (int i = 0; i < sim.count(); i++) {
                    px += sim.vx(i);
                    py += sim.vy(i);
                    scale += Math.abs(sim.vx(i)) + Math.abs(sim.vy(i));
                }
                assertEquals(0, px, 1e-9 * (1 + scale), law.label());
                assertEquals(0, py, 1e-9 * (1 + scale), law.label());
            }
        }
    }

    @Test
    void everyLawIsDeterministicAcrossThreadCounts() {
        for (ForceLaw law : ForceLaw.values()) {
            double[] ref = null;
            for (int threads : new int[]{1, 3, 4}) {
                PhysicsParams p = new PhysicsParams().law(law).interactionRadius(0.04);
                try (Simulation sim = Simulation.create(p, 11, threads, 3000, 5, RulePreset.RANDOM, Layout.UNIFORM,
                        TypeLayout.RANDOM)) {
                    for (int s = 0; s < 8; s++) {
                        sim.step();
                    }
                    double[] state = new double[2 * sim.count()];
                    for (int i = 0; i < sim.count(); i++) {
                        state[2 * i] = sim.x(i);
                        state[2 * i + 1] = sim.y(i);
                    }
                    if (ref == null) {
                        ref = state;
                    } else {
                        org.junit.jupiter.api.Assertions.assertArrayEquals(ref, state, law.label() + ", threads " + threads);
                    }
                }
            }
        }
    }
}
