package particlelife.sim;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Cursor shapes and the tools that use them. */
class CursorToolsTest {

    private static Simulation grid(boolean wrap) {
        PhysicsParams p = new PhysicsParams().wrap(wrap);
        Simulation sim = new Simulation(p, new RuleMatrix(2), 1, 1);
        // a 21 x 21 lattice with spacing 0.05 covering 0..1
        for (int i = 0; i <= 20; i++) {
            for (int j = 0; j <= 20; j++) {
                if (i < 20 && j < 20 || !wrap) {
                    sim.add(0.05 * i, 0.05 * j, (i + j) % 2);
                }
            }
        }
        return sim;
    }

    @Test
    void shapesContainTheRightPoints() {
        assertTrue(CursorShape.CIRCLE.contains(0.03, 0.04, 0.05));
        assertFalse(CursorShape.CIRCLE.contains(0.04, 0.04, 0.05));
        assertTrue(CursorShape.SQUARE.contains(0.04, -0.04, 0.05), "corner of the square is outside the circle");
        assertFalse(CursorShape.SQUARE.contains(0.06, 0, 0.05));
        assertTrue(CursorShape.EVERYTHING.contains(1e9, -1e9, 0));
        assertEquals(CursorShape.EVERYTHING, CursorShape.byLabel("infinity"));
        assertEquals(CursorShape.EVERYTHING, CursorShape.byLabel("all"));
    }

    @Test
    void eraseRemovesExactlyTheParticlesInsideTheShape() {
        try (Simulation circle = grid(false); Simulation square = grid(false); Simulation all = grid(false)) {
            int total = circle.count();
            int c = circle.erase(0.5, 0.5, CursorShape.CIRCLE, 0.101);
            int s = square.erase(0.5, 0.5, CursorShape.SQUARE, 0.101);
            int a = all.erase(0.5, 0.5, CursorShape.EVERYTHING, 0.101);
            assertEquals(13, c, "lattice points within 0.1 of the centre (spacing 0.05)");
            assertEquals(25, s, "5 x 5 points in the square");
            assertEquals(total, a);
            assertEquals(0, all.count());
            assertEquals(total - 13, circle.count());
        }
    }

    @Test
    void pushMovesOnlyTheParticlesInsideTheShape() {
        try (Simulation sim = grid(false)) {
            int moved = sim.push(0.5, 0.5, CursorShape.SQUARE, 0.101, 0.0, 0.02);
            assertEquals(25, moved);
            int shifted = 0;
            for (int i = 0; i < sim.count(); i++) {
                double fy = sim.y(i) / 0.05;
                if (Math.abs(fy - Math.rint(fy)) > 0.3) {
                    shifted++;
                }
            }
            assertEquals(25, shifted);
            assertEquals(sim.count(), sim.push(0, 0, CursorShape.EVERYTHING, 0, 0, 0));
        }
    }

    @Test
    void shapesWorkAcrossTheEdgeOfAWrappingWorld() {
        try (Simulation sim = grid(true)) {
            int removed = sim.erase(0.0, 0.0, CursorShape.SQUARE, 0.06);
            assertEquals(9, removed, "3 x 3 points around the corner, wrapped");
        }
    }

    @Test
    void spawnFillsTheShape() {
        PhysicsParams p = new PhysicsParams();
        try (Simulation sim = new Simulation(p, new RuleMatrix(3), 7, 1)) {
            assertEquals(400, sim.spawn(0.5, 0.5, CursorShape.SQUARE, 0.1, 400, 1));
            for (int i = 0; i < sim.count(); i++) {
                assertTrue(Math.abs(sim.x(i) - 0.5) <= 0.1 + 1e-12 && Math.abs(sim.y(i) - 0.5) <= 0.1 + 1e-12);
                assertEquals(1, sim.type(i));
            }
            assertEquals(300, sim.spawn(0.5, 0.5, CursorShape.EVERYTHING, 0.1, 300, -1));
            double far = 0;
            for (int i = 400; i < sim.count(); i++) {
                far = Math.max(far, Math.hypot(sim.x(i) - 0.5, sim.y(i) - 0.5));
            }
            assertTrue(far > 0.3, "the whole world is used: " + far);
        }
    }

    @Test
    void nearestFindsTheClosestParticleAcrossTheEdge() {
        PhysicsParams p = new PhysicsParams();
        try (Simulation sim = new Simulation(p, new RuleMatrix(1), 1, 1)) {
            sim.add(0.01, 0.5, 0);
            sim.add(0.5, 0.5, 0);
            sim.add(0.97, 0.5, 0);
            assertEquals(2, sim.nearest(0.99, 0.5, 0.05), "0.97 is nearer than 0.01, which is 0.02 away through the edge");
            assertEquals(0, sim.nearest(0.995, 0.5, 0.05));
            assertEquals(-1, sim.nearest(0.75, 0.9, 0.05));
            p.wrap(false);
            assertEquals(-1, sim.nearest(0.995, 0.5, 0.01));
        }
    }

    @Test
    void neighbourCountCountsParticlesWithinTheRadius() {
        PhysicsParams p = new PhysicsParams().interactionRadius(0.05);
        try (Simulation sim = new Simulation(p, new RuleMatrix(1), 1, 1)) {
            sim.add(0.5, 0.5, 0);
            sim.add(0.52, 0.5, 0);
            sim.add(0.5, 0.54, 0);
            sim.add(0.6, 0.5, 0);
            sim.add(0.99, 0.99, 0);
            assertEquals(2, sim.neighbourCount(0));
            assertEquals(2, sim.neighbourCount(1), "particle 1 sees 0 (0.02) and 2 (hypot(0.02, 0.04) = 0.0447)");
            assertEquals(2, sim.neighbourCount(2), "particle 2 sees 0 and 1");
            assertEquals(0, sim.neighbourCount(3));
        }
    }
}
