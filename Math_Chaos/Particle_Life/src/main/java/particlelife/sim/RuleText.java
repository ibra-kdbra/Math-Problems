package particlelife.sim;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * The plain-text form of a {@link RuleMatrix}, used for the clipboard and for matrix files.
 *
 * <p>Writing gives one row per line, entries with six decimals separated by single spaces.
 * Reading is forgiving: the text is split at whitespace, commas, semicolons and brackets, every
 * piece that is a decimal number is taken in reading order and everything else (labels,
 * comments) is skipped. The count of numbers must be a perfect square n^2; they fill an n x n
 * matrix row by row. So "0.1 0.2\n0.3 0.4", "[[0.1, 0.2], [0.3, 0.4]]" and "a: 0.1 0.2 b: 0.3 0.4"
 * all give the same matrix.
 */
public final class RuleText {

    private static final Pattern SEPARATORS = Pattern.compile("[\\s,;\\[\\](){}]+");
    private static final Pattern NUMBER = Pattern.compile("[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?");

    private RuleText() {
    }

    /** Largest absolute value of a matrix entry that is accepted when reading. */
    public static final double MAX_ENTRY = 10;

    /**
     * Reads a matrix, or returns {@code null} when the text is not acceptable: no numbers, a
     * count of numbers that is not a square (nothing is guessed in that case), too many numbers,
     * or an entry that is not finite or larger than {@value #MAX_ENTRY} in absolute value.
     */
    public static RuleMatrix parse(String text) {
        try {
            return parseStrict(text);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    /**
     * Like {@link #parse} but says what is wrong.
     *
     * @throws IllegalArgumentException describing the problem
     */
    public static RuleMatrix parseStrict(String text) {
        if (text == null || text.isBlank()) {
            throw new IllegalArgumentException("the text is empty");
        }
        int limit = Simulation.MAX_TYPES * Simulation.MAX_TYPES;
        List<Double> numbers = new ArrayList<>();
        for (String token : SEPARATORS.split(text)) {
            if (NUMBER.matcher(token).matches()) {
                double v = Double.parseDouble(token);
                if (!(Math.abs(v) <= MAX_ENTRY)) {
                    throw new IllegalArgumentException("entry " + (numbers.size() + 1) + " (" + token
                            + ") is outside [-" + (int) MAX_ENTRY + ", " + (int) MAX_ENTRY + "]");
                }
                numbers.add(v);
                if (numbers.size() > limit) {
                    throw new IllegalArgumentException("more than " + limit + " numbers: at most "
                            + Simulation.MAX_TYPES + " types are supported");
                }
            }
        }
        int n = (int) Math.round(Math.sqrt(numbers.size()));
        if (numbers.isEmpty() || n * n != numbers.size()) {
            throw new IllegalArgumentException(numbers.size() + " numbers do not fill a square matrix");
        }
        RuleMatrix m = new RuleMatrix(n);
        for (int k = 0; k < numbers.size(); k++) {
            m.set(k / n, k % n, numbers.get(k));
        }
        return m;
    }

    /** One line per row, six decimals, single spaces, a newline after every row. */
    public static String format(RuleMatrix m) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < m.size(); i++) {
            for (int j = 0; j < m.size(); j++) {
                if (j > 0) {
                    sb.append(' ');
                }
                sb.append(String.format(Locale.ROOT, "%.6f", m.get(i, j)));
            }
            sb.append('\n');
        }
        return sb.toString();
    }
}
