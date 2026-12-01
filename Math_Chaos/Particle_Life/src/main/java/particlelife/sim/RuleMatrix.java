package particlelife.sim;

import java.util.Arrays;

/**
 * The interaction rules: a square matrix where entry (i, j) says how strongly a particle of
 * type i is attracted to (positive) or repelled by (negative) a particle of type j.
 * The matrix need not be symmetric, which is what makes the dynamics "alive": type i may chase
 * type j while j flees from i, and Newton's third law no longer holds.
 */
public final class RuleMatrix {

    private final int size;
    private final double[] entries;

    /** A size x size matrix of zeros. */
    public RuleMatrix(int size) {
        if (size < 1) {
            throw new IllegalArgumentException("matrix size must be at least 1, got " + size);
        }
        this.size = size;
        this.entries = new double[size * size];
    }

    /** Builds a matrix from rows, which must all have the same length as the number of rows. */
    public static RuleMatrix of(double[]... rows) {
        RuleMatrix m = new RuleMatrix(rows.length);
        for (int i = 0; i < rows.length; i++) {
            if (rows[i].length != rows.length) {
                throw new IllegalArgumentException("row " + i + " has " + rows[i].length
                        + " entries, expected " + rows.length);
            }
            System.arraycopy(rows[i], 0, m.entries, i * m.size, m.size);
        }
        return m;
    }

    public int size() {
        return size;
    }

    public double get(int i, int j) {
        return entries[i * size + j];
    }

    public void set(int i, int j, double value) {
        entries[i * size + j] = value;
    }

    /** The entries row by row (shared array, for the inner loop of the physics). */
    double[] entries() {
        return entries;
    }

    public RuleMatrix copy() {
        RuleMatrix m = new RuleMatrix(size);
        System.arraycopy(entries, 0, m.entries, 0, entries.length);
        return m;
    }

    /**
     * A matrix of a new size whose top-left block is copied from this one; the other entries
     * are taken from {@code filler}, which must have the new size.
     */
    public RuleMatrix resized(int newSize, RuleMatrix filler) {
        if (filler.size != newSize) {
            throw new IllegalArgumentException("filler has size " + filler.size + ", expected " + newSize);
        }
        RuleMatrix m = filler.copy();
        int keep = Math.min(size, newSize);
        for (int i = 0; i < keep; i++) {
            System.arraycopy(entries, i * size, m.entries, i * newSize, keep);
        }
        return m;
    }

    public boolean isSymmetric() {
        for (int i = 0; i < size; i++) {
            for (int j = i + 1; j < size; j++) {
                if (get(i, j) != get(j, i)) {
                    return false;
                }
            }
        }
        return true;
    }

    @Override
    public boolean equals(Object o) {
        return o instanceof RuleMatrix other && other.size == size && Arrays.equals(other.entries, entries);
    }

    @Override
    public int hashCode() {
        return 31 * size + Arrays.hashCode(entries);
    }

    @Override
    public String toString() {
        return RuleText.format(this);
    }
}
