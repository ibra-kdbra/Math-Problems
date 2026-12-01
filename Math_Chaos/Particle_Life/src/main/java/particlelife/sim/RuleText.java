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

    /**
     * Reads a matrix, or returns {@code null} when the text holds no numbers or a count of
     * numbers that is not a square (nothing is guessed in that case).
     */
    public static RuleMatrix parse(String text) {
        if (text == null) {
            return null;
        }
        List<Double> numbers = new ArrayList<>();
        for (String token : SEPARATORS.split(text)) {
            if (NUMBER.matcher(token).matches()) {
                numbers.add(Double.parseDouble(token));
            }
        }
        int n = (int) Math.round(Math.sqrt(numbers.size()));
        if (numbers.isEmpty() || n * n != numbers.size()) {
            return null;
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
