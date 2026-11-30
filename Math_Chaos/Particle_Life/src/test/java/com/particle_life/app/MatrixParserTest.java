package com.particle_life.app;

import com.particle_life.DefaultMatrix;
import com.particle_life.Matrix;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class MatrixParserTest {

    private static final double EPS = 1e-6;

    @Test
    void parsesRowsInOrder() {
        Matrix m = MatrixParser.parseMatrix("0.1 0.2\n-0.3 0.4");
        assertNotNull(m);
        assertEquals(2, m.size());
        assertEquals(0.1, m.get(0, 0), EPS);
        assertEquals(0.2, m.get(0, 1), EPS);
        assertEquals(-0.3, m.get(1, 0), EPS);
        assertEquals(0.4, m.get(1, 1), EPS);
    }

    @Test
    void roundTripsThroughMatrixToString() {
        Matrix m = MatrixParser.parseMatrix("0.1 0.2\n-0.3 0.4");
        String text = MatrixParser.matrixToString(m);
        assertEquals("0.100000 0.200000\n-0.300000 0.400000\n", text);

        Matrix again = MatrixParser.parseMatrix(text);
        assertNotNull(again);
        assertEquals(m.size(), again.size());
        for (int i = 0; i < m.size(); i++) {
            for (int j = 0; j < m.size(); j++) {
                assertEquals(m.get(i, j), again.get(i, j), EPS);
            }
        }
    }

    @Test
    void parsesThreeByThreeWithMixedWhitespace() {
        Matrix m = MatrixParser.parseMatrix("1 2\t3\n4  5 6\r\n7 8 9\n");
        assertNotNull(m);
        assertEquals(3, m.size());
        assertEquals(6, m.get(1, 2), EPS);
        assertEquals(7, m.get(2, 0), EPS);
        assertEquals(9, m.get(2, 2), EPS);
    }

    @Test
    void ignoresTokensThatAreNotNumbers() {
        Matrix m = MatrixParser.parseMatrix("a: 1 2 b: 3 4");
        assertNotNull(m);
        assertEquals(2, m.size());
        assertEquals(3, m.get(1, 0), EPS);
    }

    @Test
    void rejectsCountsThatAreNotSquares() {
        // 5 numbers: not a full matrix, so nothing is guessed
        assertNull(MatrixParser.parseMatrix("1 2 3 4 5"));
        // a 3x3 matrix with one entry missing
        assertNull(MatrixParser.parseMatrix("1 2 3\n4 5 6\n7 8"));
    }

    @Test
    void rejectsInputWithoutNumbers() {
        assertNull(MatrixParser.parseMatrix(""));
        assertNull(MatrixParser.parseMatrix("   \n"));
        assertNull(MatrixParser.parseMatrix("no numbers here"));
        assertNull(MatrixParser.parseMatrix(null));
    }

    @Test
    void singleNumberIsOneByOneMatrix() {
        Matrix m = MatrixParser.parseMatrix("-0.5");
        assertNotNull(m);
        assertEquals(1, m.size());
        assertEquals(-0.5, m.get(0, 0), EPS);
    }

    @Test
    void roundAndFormatUsesOneDecimal() {
        DefaultMatrix m = new DefaultMatrix(2);
        m.set(0, 0, 0.123);
        m.set(0, 1, -1);
        m.set(1, 0, 0.96);
        m.set(1, 1, 0);
        assertEquals(" 0.1 -1.0\n 1.0  0.0\n", MatrixParser.matrixToStringRoundAndFormat(m));
    }
}
