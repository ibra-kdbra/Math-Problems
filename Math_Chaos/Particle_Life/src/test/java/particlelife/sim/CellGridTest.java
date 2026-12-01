package particlelife.sim;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.SplittableRandom;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

/** The neighbour grid must find exactly the pairs a brute-force search finds. */
class CellGridTest {

    /**
     * Radii cover grids from 1 x 1 (radius 0.6) and 2 x 2 (0.4 and 0.5: the cyclic 3 x 3 block
     * would list cells twice) up to 33 x 33 (0.03).
     */
    @ParameterizedTest
    @CsvSource({
            "0.03, true", "0.03, false",
            "0.07, true", "0.07, false",
            "0.3, true", "0.4, true", "0.4, false",
            "0.5, true", "0.5, false",
            "0.6, true", "0.6, false",
    })
    void findsTheSamePairsAsBruteForce(double radius, boolean wrap) {
        SplittableRandom rng = new SplittableRandom(Double.hashCode(radius) * 31L + (wrap ? 1 : 0));
        int n = 1200;
        double[] x = new double[n];
        double[] y = new double[n];
        for (int i = 0; i < n; i++) {
            // some points exactly on cell borders and on the world edge
            x[i] = i % 50 == 0 ? (i % 100 == 0 ? 0.0 : radius) : rng.nextDouble();
            y[i] = rng.nextDouble();
        }
        if (!wrap) {
            x[1] = 1.0; // a closed box includes its far wall
            y[1] = 1.0;
        }
        CellGrid grid = new CellGrid();
        grid.rebuild(x, y, new int[n], n, 1.0, radius, wrap);
        assertTrue(grid.side() >= 1 && 1.0 / grid.side() >= radius, "cells are at least one radius wide");

        // For each particle, stamp every neighbour the grid reports (a neighbour reported twice is
        // an error), then check against all other particles that exactly the close ones are stamped.
        int[] stamp = new int[n];
        long pairs = 0;
        for (int i = 0; i < n; i++) {
            int cell = grid.cellOf(i);
            for (int c = 0; c < grid.neighbourCount(cell); c++) {
                int nc = grid.neighbour(cell, c);
                for (int k = grid.start(nc); k < grid.end(nc); k++) {
                    int j = grid.member(k);
                    if (j != i && within(x, y, i, j, radius, wrap)) {
                        if (stamp[j] == i + 1) {
                            fail("pair (" + i + ", " + j + ") found twice");
                        }
                        stamp[j] = i + 1;
                    }
                }
            }
            for (int j = 0; j < n; j++) {
                if (j != i) {
                    boolean close = within(x, y, i, j, radius, wrap);
                    if (close != (stamp[j] == i + 1)) {
                        fail("pair (" + i + ", " + j + "): close " + close + " but grid says " + !close);
                    }
                    pairs += close ? 1 : 0;
                }
            }
        }
        assertTrue(pairs > n, "the test should see plenty of pairs, saw " + pairs);
    }

    @ParameterizedTest
    @CsvSource({"0.03, true", "0.05, false", "0.45, true"})
    void everyParticleIsInExactlyOneCellInIncreasingOrder(double radius, boolean wrap) {
        SplittableRandom rng = new SplittableRandom(9);
        int n = 3000;
        double[] x = new double[n];
        double[] y = new double[n];
        int[] tag = new int[n];
        for (int i = 0; i < n; i++) {
            x[i] = rng.nextDouble();
            y[i] = rng.nextDouble();
            tag[i] = i * 7;
        }
        CellGrid grid = new CellGrid();
        grid.rebuild(x, y, tag, n, 1.0, radius, wrap);
        int cells = grid.side() * grid.side();
        boolean[] seen = new boolean[n];
        int total = 0;
        for (int c = 0; c < cells; c++) {
            int previous = -1;
            for (int k = grid.start(c); k < grid.end(c); k++) {
                int i = grid.member(k);
                assertTrue(i > previous, "stable order inside a cell");
                previous = i;
                assertTrue(!seen[i]);
                seen[i] = true;
                assertEquals(c, grid.cellOf(i));
                assertEquals(k, grid.slotOf(i));
                assertEquals(x[i], grid.sortedX()[k], 0);
                assertEquals(tag[i], grid.sortedTag()[k]);
                total++;
            }
        }
        assertEquals(n, total);
    }

    private static boolean within(double[] x, double[] y, int i, int j, double radius, boolean wrap) {
        double dx = wrap ? Torus.delta(x[i], x[j], 1.0) : x[j] - x[i];
        double dy = wrap ? Torus.delta(y[i], y[j], 1.0) : y[j] - y[i];
        return dx * dx + dy * dy < radius * radius;
    }
}
