package com.particle_life.app;

import com.particle_life.DefaultMatrix;
import com.particle_life.Matrix;

import java.util.ArrayList;
import java.util.Locale;

public final class MatrixParser {

    private interface DoubleEncoder {
        String encode(double f);
    }

    private static final DoubleEncoder doubleEncoderDefault = f -> String.format(Locale.US, "%f", f);
    private static final DoubleEncoder doubleEncoderRoundAndFormat = f -> String.format(Locale.US, "%4.1f", f);

    /**
     * Expects input to look like this:<br><br>
     * <code>
     * 0.1 0.2 -0.3<br>
     * -0.1 0.4 0.1<br>
     * 1.0 -1.0 0.0
     * </code>
     * <br><br>
     * Numbers can be separated by any whitespace; other tokens are ignored.
     * The number of numbers must be a square (1, 4, 9, ...): a 3x3 matrix with a
     * missing entry is rejected instead of being cut down to a 2x2 matrix whose
     * entries would be shifted.
     *
     * @return the parsed matrix, or null if there are no numbers or their count is not a square.
     */
    public static Matrix parseMatrix(String s) {
        if (s == null) {
            return null;  // e.g. empty clipboard
        }
        String[] parts = s.split("\\s");
        ArrayList<Float> numbers = new ArrayList<>(parts.length);
        for (String p : parts) {
            float f;
            try {
                f = Float.parseFloat(p);
            } catch (NumberFormatException e) {
                continue;
            }
            numbers.add(f);
        }

        int matrixSize = (int) Math.round(Math.sqrt(numbers.size()));
        if (matrixSize < 1 || matrixSize * matrixSize != numbers.size()) {
            return null;
        }

        DefaultMatrix matrix = new DefaultMatrix(matrixSize);
        for (int i = 0; i < matrixSize; i++) {
            for (int j = 0; j < matrixSize; j++) {
                matrix.set(i, j, numbers.get(i * matrixSize + j));
            }
        }
        return matrix;
    }

    public static String matrixToString(Matrix matrix) {
        return matrixToString(matrix, doubleEncoderDefault);
    }

    public static String matrixToStringRoundAndFormat(Matrix matrix) {
        return matrixToString(matrix, doubleEncoderRoundAndFormat);
    }

    private static String matrixToString(Matrix matrix, DoubleEncoder doubleEncoder) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < matrix.size(); i++) {
            for (int j = 0; j < matrix.size() - 1; j++) {
                sb.append(doubleEncoder.encode(matrix.get(i, j)));
                sb.append(" ");
            }
            sb.append(doubleEncoder.encode(matrix.get(i, matrix.size() - 1)));
            sb.append("\n");
        }
        return sb.toString();
    }
}
