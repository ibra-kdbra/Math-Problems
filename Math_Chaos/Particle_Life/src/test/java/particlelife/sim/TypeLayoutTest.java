package particlelife.sim;

import org.junit.jupiter.api.Test;

import java.util.SplittableRandom;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class TypeLayoutTest {

    private static final int N = 5000;

    private static int[] types(int k, long seed) {
        int[] t = new int[N];
        SplittableRandom rng = new SplittableRandom(seed);
        for (int i = 0; i < N; i++) {
            t[i] = rng.nextInt(k);
        }
        return t;
    }

    private static void apply(TypeLayout layout, int[] type, int k) {
        double[] x = new double[N];
        double[] y = new double[N];
        SplittableRandom rng = new SplittableRandom(5);
        for (int i = 0; i < N; i++) {
            x[i] = rng.nextDouble();
            y[i] = rng.nextDouble();
        }
        layout.assign(type, x, y, N, k, 1, rng);
    }

    @Test
    void rotateMovesEveryParticleToTheNextType() {
        int k = 5;
        int[] t = types(k, 1);
        int[] before = t.clone();
        apply(TypeLayout.ROTATE, t, k);
        for (int i = 0; i < N; i++) {
            assertEquals((before[i] + 1) % k, t[i]);
        }
        for (int round = 1; round < k; round++) {
            apply(TypeLayout.ROTATE, t, k);
        }
        assertEquals(java.util.Arrays.toString(before), java.util.Arrays.toString(t), "k rotations are the identity");
    }

    @Test
    void flipReversesTheTypesAndIsItsOwnInverse() {
        int k = 6;
        int[] t = types(k, 2);
        int[] before = t.clone();
        apply(TypeLayout.FLIP, t, k);
        for (int i = 0; i < N; i++) {
            assertEquals(k - 1 - before[i], t[i]);
        }
        apply(TypeLayout.FLIP, t, k);
        assertEquals(java.util.Arrays.toString(before), java.util.Arrays.toString(t));
    }

    @Test
    void randomizeTenChangesAboutAFifthOfTheTypesAtMost() {
        int k = 8;
        int[] t = types(k, 3);
        int[] before = t.clone();
        apply(TypeLayout.RANDOMIZE_TENTH, t, k);
        int changed = 0;
        for (int i = 0; i < N; i++) {
            if (t[i] != before[i]) {
                changed++;
            }
        }
        // 10% are redrawn, and a redraw keeps the old type with probability 1/k
        double expected = N * 0.1 * (1 - 1.0 / k);
        assertEquals(expected, changed, 5 * Math.sqrt(expected));
    }

    @Test
    void moreOfFirstIsBiasedTowardsLowTypes() {
        int k = 6;
        int[] t = new int[N];
        apply(TypeLayout.MORE_OF_FIRST, t, k);
        int[] h = new int[k];
        for (int type : t) {
            assertTrue(type >= 0 && type < k);
            h[type]++;
        }
        for (int i = 1; i < k; i++) {
            assertTrue(h[i] < h[i - 1], "counts decrease: " + java.util.Arrays.toString(h));
        }
        // P(type 0) = P(u^2 < 1/k) = 1/sqrt(k)
        assertEquals(N / Math.sqrt(k), h[0], 5 * Math.sqrt(N));
    }

    @Test
    void slicesAndOnionAreTheOlderNamesOfStripesAndRings() {
        assertEquals(TypeLayout.STRIPES, TypeLayout.byLabel("slices"));
        assertEquals(TypeLayout.RINGS, TypeLayout.byLabel("Onion"));
        assertEquals(TypeLayout.RANDOMIZE_TENTH, TypeLayout.byLabel("randomize 10%"));
        assertEquals(TypeLayout.MORE_OF_FIRST, TypeLayout.byLabel("more of first"));
    }

    @Test
    void everyLayoutKeepsTypesInRangeEvenWhenTheOldTypesAreOutOfRange() {
        int k = 3;
        for (TypeLayout layout : TypeLayout.values()) {
            int[] t = types(9, 4); // types 0..8 although only 3 are allowed
            apply(layout, t, k);
            for (int type : t) {
                if (layout == TypeLayout.RANDOMIZE_TENTH) {
                    continue; // keeps the types it does not redraw
                }
                assertTrue(type >= 0 && type < k, layout.label() + " gave " + type);
            }
        }
    }
}
