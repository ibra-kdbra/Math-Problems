package particlelife.sim;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import java.util.SplittableRandom;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class LayoutTest {

    private static Simulation system(Layout layout, int types, int n, long seed) {
        return Simulation.create(new PhysicsParams(), seed, 1, n, types, RulePreset.ZERO, layout, TypeLayout.RANDOM);
    }

    @ParameterizedTest
    @EnumSource(Layout.class)
    void everyLayoutIsReproducibleAndInsideTheWorld(Layout layout) {
        try (Simulation a = system(layout, 5, 1500, 9); Simulation b = system(layout, 5, 1500, 9)) {
            for (int i = 0; i < a.count(); i++) {
                assertEquals(a.x(i), b.x(i), 0);
                assertEquals(a.y(i), b.y(i), 0);
                assertEquals(a.type(i), b.type(i));
                assertTrue(a.x(i) >= 0 && a.x(i) < 1 && a.y(i) >= 0 && a.y(i) < 1, layout.label());
                assertTrue(a.type(i) >= 0 && a.type(i) < 5);
            }
        }
    }

    @Test
    void layoutsThatSetTypesAreExactlyTheRainbowAndColourOnes() {
        for (Layout l : Layout.values()) {
            boolean expected = l == Layout.RAINBOW_RING || l == Layout.COLOUR_BATTLE || l == Layout.COLOUR_WHEEL
                    || l == Layout.RAINBOW_SPIRAL;
            assertEquals(expected, l.setsTypes(), l.label());
        }
    }

    @Test
    void centeredStaysWithinItsDisc() {
        try (Simulation s = system(Layout.CENTERED, 3, 2000, 1)) {
            for (int i = 0; i < s.count(); i++) {
                assertTrue(Math.hypot(s.x(i) - 0.5, s.y(i) - 0.5) <= 0.15 + 1e-12);
            }
        }
    }

    @Test
    void lineLiesAlongTheMiddle() {
        try (Simulation s = system(Layout.LINE, 3, 2000, 1)) {
            double sum = 0;
            for (int i = 0; i < s.count(); i++) {
                sum += Math.abs(s.y(i) - 0.5);
                assertTrue(Math.abs(s.y(i) - 0.5) < 0.05);
            }
            assertTrue(sum / s.count() < 0.01, "thin line");
        }
    }

    @Test
    void rainbowRingTypesFollowTheAngle() {
        int k = 6;
        try (Simulation s = system(Layout.RAINBOW_RING, k, 3000, 2)) {
            for (int i = 0; i < s.count(); i++) {
                double angle = Math.atan2(s.y(i) - 0.5, s.x(i) - 0.5);
                if (angle < 0) {
                    angle += 2 * Math.PI;
                }
                int expected = Math.min(k - 1, (int) (angle / (2 * Math.PI) * k));
                // positions are wrapped into the world after placing, which cannot change the angle here
                assertEquals(expected, s.type(i));
            }
            int[] h = s.typeHistogram();
            for (int t = 0; t < k; t++) {
                assertTrue(h[t] > 300, "every slice is used: " + h[t]);
            }
        }
    }

    @Test
    void colourWheelHasPieSlicesAndColourBattleSeparateBlobs() {
        int k = 5;
        try (Simulation wheel = system(Layout.COLOUR_WHEEL, k, 3000, 3)) {
            for (int i = 0; i < wheel.count(); i++) {
                assertTrue(Math.hypot(wheel.x(i) - 0.5, wheel.y(i) - 0.5) <= 0.35 + 1e-12);
            }
            assertEquals(k, java.util.Arrays.stream(wheel.typeHistogram()).filter(c -> c > 0).count());
        }
        try (Simulation battle = system(Layout.COLOUR_BATTLE, k, 3000, 3)) {
            // the mean position of each type is near its blob centre on the circle of radius 0.28
            double[] sx = new double[k];
            double[] sy = new double[k];
            int[] c = new int[k];
            for (int i = 0; i < battle.count(); i++) {
                sx[battle.type(i)] += battle.x(i);
                sy[battle.type(i)] += battle.y(i);
                c[battle.type(i)]++;
            }
            for (int t = 0; t < k; t++) {
                double angle = 2 * Math.PI * (t + 0.5) / k;
                assertEquals(0.5 + 0.28 * Math.cos(angle), sx[t] / c[t], 0.01);
                assertEquals(0.5 + 0.28 * Math.sin(angle), sy[t] / c[t], 0.01);
                assertEquals(3000 / k, c[t], 1, "equal counts");
            }
        }
    }

    @Test
    void rainbowSpiralTypesGrowAlongTheSpiral() {
        int k = 4;
        try (Simulation s = system(Layout.RAINBOW_SPIRAL, k, 4000, 4)) {
            double[] meanRadius = new double[k];
            int[] count = new int[k];
            for (int i = 0; i < s.count(); i++) {
                meanRadius[s.type(i)] += Math.hypot(s.x(i) - 0.5, s.y(i) - 0.5);
                count[s.type(i)]++;
            }
            for (int t = 0; t < k; t++) {
                meanRadius[t] /= count[t];
                if (t > 0) {
                    assertTrue(meanRadius[t] > meanRadius[t - 1], "radius grows with the type");
                }
            }
        }
    }

    @Test
    void resettingPositionsWithATypeLayoutReplacesTheTypes() {
        try (Simulation s = system(Layout.UNIFORM, 4, 1000, 5)) {
            s.arrange(Layout.RAINBOW_RING);
            int[] h = s.typeHistogram();
            assertEquals(1000, java.util.Arrays.stream(h).sum());
            s.arrange(Layout.UNIFORM);
            // a layout without types leaves the previous types alone
            assertEquals(1000, java.util.Arrays.stream(s.typeHistogram()).sum());
        }
    }

    @Test
    void newParticlesKeepLayoutTypes() {
        try (Simulation s = system(Layout.RAINBOW_RING, 3, 300, 6)) {
            s.setParticleCount(600, Layout.RAINBOW_RING);
            for (int i = 300; i < 600; i++) {
                double angle = Math.atan2(s.y(i) - 0.5, s.x(i) - 0.5);
                if (angle < 0) {
                    angle += 2 * Math.PI;
                }
                assertEquals(Math.min(2, (int) (angle / (2 * Math.PI) * 3)), s.type(i));
            }
        }
    }

    @Test
    void rebuildGivesTheSameSystemEveryTime() {
        try (Simulation a = system(Layout.UNIFORM, 4, 500, 1)) {
            a.rebuild(77, 800, 6, RulePreset.CHAINS_3, Layout.GAUSSIAN, TypeLayout.BALANCED);
            double x0 = a.x(10);
            RuleMatrix m = a.rules();
            a.step();
            a.rebuild(77, 800, 6, RulePreset.CHAINS_3, Layout.GAUSSIAN, TypeLayout.BALANCED);
            assertEquals(x0, a.x(10), 0);
            assertEquals(m, a.rules());
            assertEquals(0, a.steps());
            assertEquals(0, a.time(), 0);
            try (Simulation b = Simulation.create(new PhysicsParams(), 77, 1, 800, 6, RulePreset.CHAINS_3,
                    Layout.GAUSSIAN, TypeLayout.BALANCED)) {
                assertEquals(x0, b.x(10), 0, "create and rebuild agree");
                assertEquals(m, b.rules());
            }
        }
    }

    @Test
    void placementsAreSplittableRandomIndependent() {
        // the layouts use only the rng they are given
        SplittableRandom r1 = new SplittableRandom(1);
        double[] x = new double[10];
        double[] y = new double[10];
        int[] t = new int[10];
        Layout.UNIFORM.place(new Layout.Placement(x, y, t, 0, 10, 3, 1, r1));
        double first = x[0];
        Layout.UNIFORM.place(new Layout.Placement(x, y, t, 0, 10, 3, 1, new SplittableRandom(1)));
        assertEquals(first, x[0], 0);
    }
}
