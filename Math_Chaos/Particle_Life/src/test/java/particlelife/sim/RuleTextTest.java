package particlelife.sim;

import org.junit.jupiter.api.Test;

import java.util.SplittableRandom;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** The clipboard / file text format of the interaction matrix. */
class RuleTextTest {

    private static final double EPS = 1e-12;

    @Test
    void readsRowsInOrder() {
        RuleMatrix m = RuleText.parse("0.1 0.2\n-0.3 0.4");
        assertNotNull(m);
        assertEquals(2, m.size());
        assertEquals(0.1, m.get(0, 0), EPS);
        assertEquals(0.2, m.get(0, 1), EPS);
        assertEquals(-0.3, m.get(1, 0), EPS);
        assertEquals(0.4, m.get(1, 1), EPS);
    }

    @Test
    void writesSixDecimalsOneRowPerLine() {
        RuleMatrix m = RuleMatrix.of(new double[]{0.1, 0.2}, new double[]{-0.3, 0.4});
        assertEquals("0.100000 0.200000\n-0.300000 0.400000\n", RuleText.format(m));
    }

    @Test
    void roundTripsRandomMatrices() {
        SplittableRandom rng = new SplittableRandom(5);
        for (int n = 1; n <= 12; n++) {
            RuleMatrix m = RulePreset.RANDOM.create(n, rng);
            RuleMatrix again = RuleText.parse(RuleText.format(m));
            assertNotNull(again);
            assertEquals(n, again.size());
            for (int i = 0; i < n; i++) {
                for (int j = 0; j < n; j++) {
                    assertEquals(m.get(i, j), again.get(i, j), 5e-7);
                }
            }
        }
    }

    @Test
    void acceptsMixedWhitespaceAndWindowsLineEnds() {
        RuleMatrix m = RuleText.parse("1 2\t3\n4  5 6\r\n7 8 9\n");
        assertNotNull(m);
        assertEquals(3, m.size());
        assertEquals(6, m.get(1, 2), EPS);
        assertEquals(7, m.get(2, 0), EPS);
        assertEquals(9, m.get(2, 2), EPS);
    }

    @Test
    void acceptsListSyntaxWithCommasAndBrackets() {
        RuleMatrix m = RuleText.parse("[[0.5, -1], [1e-1, +.25]]");
        assertNotNull(m);
        assertEquals(RuleMatrix.of(new double[]{0.5, -1}, new double[]{0.1, 0.25}), m);
    }

    @Test
    void skipsWordsBetweenTheNumbers() {
        RuleMatrix m = RuleText.parse("a: 1 2 b: 3 4");
        assertNotNull(m);
        assertEquals(2, m.size());
        assertEquals(3, m.get(1, 0), EPS);
    }

    @Test
    void rejectsCountsThatAreNotSquares() {
        assertNull(RuleText.parse("1 2 3 4 5"));
        assertNull(RuleText.parse("1 2 3\n4 5 6\n7 8"));
    }

    @Test
    void rejectsTextWithoutNumbers() {
        assertNull(RuleText.parse(""));
        assertNull(RuleText.parse("   \n"));
        assertNull(RuleText.parse("no numbers here"));
        assertNull(RuleText.parse("NaN Infinity 0x1p3 1f"), "only plain decimal numbers count");
        assertNull(RuleText.parse(null));
    }

    @Test
    void singleNumberIsAOneByOneMatrix() {
        RuleMatrix m = RuleText.parse("-0.5");
        assertNotNull(m);
        assertEquals(1, m.size());
        assertEquals(-0.5, m.get(0, 0), EPS);
    }

    @Test
    void strictParsingSaysWhatIsWrong() {
        String empty = assertThrows(IllegalArgumentException.class, () -> RuleText.parseStrict("   ")).getMessage();
        assertTrue(empty.contains("empty"), empty);
        String shape = assertThrows(IllegalArgumentException.class, () -> RuleText.parseStrict("1 2 3")).getMessage();
        assertTrue(shape.contains("3 numbers do not fill a square matrix"), shape);
        String big = assertThrows(IllegalArgumentException.class, () -> RuleText.parseStrict("0 0 0 11")).getMessage();
        assertTrue(big.contains("entry 4") && big.contains("outside"), big);
        String inf = assertThrows(IllegalArgumentException.class, () -> RuleText.parseStrict("1e999")).getMessage();
        assertTrue(inf.contains("outside"), inf);
    }

    @Test
    void rejectsMoreNumbersThanTheLargestMatrix() {
        String text = "0 ".repeat(Simulation.MAX_TYPES * Simulation.MAX_TYPES + 1);
        assertNull(RuleText.parse(text));
        String ok = "0 ".repeat(Simulation.MAX_TYPES * Simulation.MAX_TYPES);
        assertEquals(Simulation.MAX_TYPES, RuleText.parse(ok).size());
        assertEquals(RuleText.MAX_ENTRY, RuleText.parse("10 -10 0 0").get(0, 0), 0, "the bound itself is allowed");
    }

    @Test
    void nonFiniteAndHugeEntriesGiveNull() {
        assertNull(RuleText.parse("1e999 0 0 0"));
        assertNull(RuleText.parse("0 0 0 -50"));
        assertNull(RuleText.parse(null));
    }
}
