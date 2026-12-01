package particlelife.sim;

import org.junit.jupiter.api.Test;

import java.util.SplittableRandom;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class TorusTest {

    @Test
    void wrapMapsIntoTheHalfOpenInterval() {
        assertEquals(0.25, Torus.wrap(0.25, 1), 0);
        assertEquals(0.75, Torus.wrap(-0.25, 1), 1e-15);
        assertEquals(0.5, Torus.wrap(3.5, 1), 1e-15);
        assertEquals(0.0, Torus.wrap(1.0, 1), 0);
        assertEquals(1.0, Torus.wrap(-7.0, 2), 0);
        // the classic pitfall: -tiny + 1 rounds to exactly 1, which is outside [0, 1)
        double w = Torus.wrap(-1e-18, 1);
        assertTrue(w >= 0 && w < 1, "wrap(-1e-18) = " + w);
    }

    @Test
    void wrapIsPeriodicAndStaysInRange() {
        SplittableRandom rng = new SplittableRandom(1);
        for (int k = 0; k < 10_000; k++) {
            double size = 0.1 + 3 * rng.nextDouble();
            double x = 100 * (rng.nextDouble() - 0.5);
            double w = Torus.wrap(x, size);
            assertTrue(w >= 0 && w < size);
            double shifts = (x - w) / size;
            assertEquals(Math.rint(shifts), shifts, 1e-9, "x - wrap(x) must be a multiple of the size");
        }
    }

    @Test
    void deltaTakesTheShortWayAcrossTheEdge() {
        assertEquals(0.2, Torus.delta(0.9, 0.1, 1), 1e-15);   // forwards over the edge
        assertEquals(-0.2, Torus.delta(0.1, 0.9, 1), 1e-15);  // backwards over the edge
        assertEquals(0.3, Torus.delta(0.2, 0.5, 1), 1e-15);   // no crossing needed
        assertEquals(0.5, Math.abs(Torus.delta(0.0, 0.5, 1)), 1e-15);
    }

    @Test
    void deltaIsAntisymmetricAndBounded() {
        SplittableRandom rng = new SplittableRandom(2);
        for (int k = 0; k < 10_000; k++) {
            double a = rng.nextDouble();
            double b = rng.nextDouble();
            double d = Torus.delta(a, b, 1);
            assertTrue(Math.abs(d) <= 0.5);
            assertEquals(-d, Torus.delta(b, a, 1), 1e-15);
            assertEquals(0, Torus.wrap(a + d - b + 1e-12, 1) - 1e-12, 1e-9, "a + delta lands on b");
        }
    }

    @Test
    void distanceIsAMetricBoundedByHalfTheDiagonal() {
        SplittableRandom rng = new SplittableRandom(3);
        for (int k = 0; k < 2000; k++) {
            double[] p = {rng.nextDouble(), rng.nextDouble()};
            double[] q = {rng.nextDouble(), rng.nextDouble()};
            double[] r = {rng.nextDouble(), rng.nextDouble()};
            double pq = Torus.distance(p[0], p[1], q[0], q[1], 1);
            assertEquals(pq, Torus.distance(q[0], q[1], p[0], p[1], 1), 1e-15);
            assertTrue(pq <= Math.sqrt(0.5) + 1e-15);
            assertTrue(pq <= Math.hypot(p[0] - q[0], p[1] - q[1]) + 1e-15, "never longer than the straight line");
            double pr = Torus.distance(p[0], p[1], r[0], r[1], 1);
            double rq = Torus.distance(r[0], r[1], q[0], q[1], 1);
            assertTrue(pq <= pr + rq + 1e-12, "triangle inequality");
        }
        assertEquals(0.0, Torus.distance(0.3, 0.4, 0.3, 0.4, 1), 0);
        assertEquals(Math.hypot(0.1, 0.1), Torus.distance(0.95, 0.95, 0.05, 0.05, 1), 1e-12);
    }
}
