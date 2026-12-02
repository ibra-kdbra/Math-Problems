package particlelife.sim;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import java.util.SplittableRandom;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RulePresetTest {

    @ParameterizedTest
    @EnumSource(RulePreset.class)
    void entriesLieInMinusOneToOneAndAreReproducible(RulePreset preset) {
        for (int n = 1; n <= Simulation.MAX_TYPES; n++) {
            RuleMatrix a = preset.create(n, new SplittableRandom(n));
            RuleMatrix b = preset.create(n, new SplittableRandom(n));
            assertEquals(a, b, "same seed, same matrix");
            assertEquals(n, a.size());
            for (int i = 0; i < n; i++) {
                for (int j = 0; j < n; j++) {
                    assertTrue(a.get(i, j) >= -1 && a.get(i, j) <= 1, preset + " entry " + a.get(i, j));
                }
            }
        }
    }

    @Test
    void symmetricIsSymmetricAndRandomUsuallyIsNot() {
        SplittableRandom rng = new SplittableRandom(1);
        for (int k = 0; k < 20; k++) {
            assertTrue(RulePreset.SYMMETRIC.create(6, rng).isSymmetric());
            assertFalse(RulePreset.RANDOM.create(6, rng).isSymmetric());
        }
    }

    @Test
    void structuredPresetsHaveTheirPattern() {
        SplittableRandom rng = new SplittableRandom(1);
        RuleMatrix zero = RulePreset.ZERO.create(5, rng);
        assertEquals(new RuleMatrix(5), zero);

        RuleMatrix snakes = RulePreset.SNAKES.create(4, rng);
        assertEquals(1.0, snakes.get(2, 2), 0);
        assertEquals(0.25, snakes.get(3, 0), 0, "the last type follows the first");
        assertEquals(0.0, snakes.get(0, 3), 0);

        RuleMatrix hunt = RulePreset.PREDATOR_PREY.create(3, rng);
        assertTrue(hunt.get(0, 1) > 0 && hunt.get(1, 0) < 0, "0 hunts 1, 1 flees 0");
        assertTrue(hunt.get(2, 0) > 0 && hunt.get(0, 2) < 0, "cyclic");

        RuleMatrix chains = RulePreset.CHAINS.create(6, rng);
        assertTrue(chains.isSymmetric());
        assertTrue(chains.get(0, 1) > 0 && chains.get(0, 5) > 0 && chains.get(0, 3) < 0);

        RuleMatrix cells = RulePreset.CELLS.create(6, rng);
        for (int i = 0; i < 6; i++) {
            for (int j = 0; j < 6; j++) {
                assertTrue(i == j ? cells.get(i, j) >= 0.6 : cells.get(i, j) <= 0.1);
            }
        }
    }

    @Test
    void resizeKeepsTheOverlap() {
        RuleMatrix m = RuleMatrix.of(new double[]{1, 2}, new double[]{3, 4});
        RuleMatrix filler = RuleMatrix.of(new double[]{9, 9, 9}, new double[]{9, 9, 9}, new double[]{9, 9, 9});
        assertEquals(RuleMatrix.of(new double[]{1, 2, 9}, new double[]{3, 4, 9}, new double[]{9, 9, 9}),
                m.resized(3, filler));
        assertEquals(RuleMatrix.of(new double[]{1}), m.resized(1, new RuleMatrix(1)));
    }

    @Test
    void labelsRoundTrip() {
        for (RulePreset p : RulePreset.values()) {
            assertEquals(p, RulePreset.byLabel(p.label()));
        }
        for (Layout l : Layout.values()) {
            assertEquals(l, Layout.byLabel(l.label()));
        }
        for (TypeLayout l : TypeLayout.values()) {
            assertEquals(l, TypeLayout.byLabel(l.label()));
        }
    }

    @Test
    void directedChainsHaveAForwardPullAndABackwardPush() {
        RuleMatrix m = RulePreset.CHAINS_2.create(5, new SplittableRandom(1));
        for (int i = 0; i < 5; i++) {
            assertEquals(0.8, m.get(i, i), 0);
            assertEquals(0.6, m.get(i, (i + 1) % 5), 0, "pulled by the next type");
            assertEquals(-0.6, m.get(i, (i + 4) % 5), 0, "pushed by the previous type");
            assertEquals(0, m.get(i, (i + 2) % 5), 0);
        }
        assertFalse(m.isSymmetric());
        RuleMatrix two = RulePreset.CHAINS_2.create(2, new SplittableRandom(1));
        assertEquals(RuleMatrix.of(new double[]{0.8, 0.6}, new double[]{-0.6, 0.8}), two);
        assertEquals(RuleMatrix.of(new double[]{0.8}), RulePreset.CHAINS_2.create(1, new SplittableRandom(1)));
    }

    @Test
    void randomChainsHaveBandsOfDifferentStrength() {
        RuleMatrix m = RulePreset.CHAINS_3.create(7, new SplittableRandom(2));
        for (int i = 0; i < 7; i++) {
            assertTrue(m.get(i, i) >= 0.5 && m.get(i, i) <= 1.0);
            assertTrue(m.get(i, (i + 1) % 7) >= 0.2 && m.get(i, (i + 1) % 7) <= 0.7);
            assertTrue(m.get(i, (i + 6) % 7) >= 0.2 && m.get(i, (i + 6) % 7) <= 0.7);
            assertTrue(m.get(i, (i + 3) % 7) >= -0.4 && m.get(i, (i + 3) % 7) <= 0.05);
        }
        assertFalse(m.isSymmetric());
    }

    @Test
    void alternativePresetNamesAreAccepted() {
        assertEquals(RulePreset.RANDOM, RulePreset.byLabel("fully random"));
        assertEquals(RulePreset.SYMMETRIC, RulePreset.byLabel("Symmetry"));
        assertEquals(RulePreset.CHAINS_2, RulePreset.byLabel("chains 2"));
        assertEquals(RulePreset.CHAINS_3, RulePreset.byLabel("Chains 3"));
        assertEquals(RulePreset.ZERO, RulePreset.byLabel("zero"));
    }
}
