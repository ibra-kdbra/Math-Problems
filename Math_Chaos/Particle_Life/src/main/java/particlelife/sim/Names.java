package particlelife.sim;

import java.util.Locale;
import java.util.StringJoiner;

/**
 * Looks things up by name. Names match when they agree in their letters and digits: case,
 * spaces, dashes, slashes and other punctuation do not matter, so "Fully Random", "fully-random"
 * and "FULLYRANDOM" are the same name.
 */
public final class Names {

    private Names() {
    }

    /** The letters and digits of a name, lower case. */
    public static String squash(String name) {
        StringBuilder sb = new StringBuilder(name.length());
        for (int i = 0; i < name.length(); i++) {
            char c = name.charAt(i);
            if (Character.isLetterOrDigit(c)) {
                sb.append(Character.toLowerCase(c));
            }
        }
        return sb.toString().toLowerCase(Locale.ROOT);
    }

    /**
     * Finds the value whose label or alias matches the name.
     *
     * @param what a description for the error message, e.g. "force law"
     * @throws IllegalArgumentException listing the valid names when nothing matches
     */
    public static <T extends Named> T find(T[] values, String name, String what) {
        T found = tryFind(values, name);
        if (found == null) {
            throw new IllegalArgumentException("unknown " + what + " '" + name + "'; available: " + list(values));
        }
        return found;
    }

    /** Like {@link #find} but returns null when nothing matches. */
    public static <T extends Named> T tryFind(T[] values, String name) {
        if (name == null) {
            return null;
        }
        String wanted = squash(name);
        if (wanted.isEmpty()) {
            return null;
        }
        for (T v : values) {
            if (squash(v.label()).equals(wanted)) {
                return v;
            }
        }
        for (T v : values) {
            for (String alias : v.aliases()) {
                if (squash(alias).equals(wanted)) {
                    return v;
                }
            }
        }
        return null;
    }

    /** The labels, separated by commas. */
    public static String list(Named[] values) {
        StringJoiner sj = new StringJoiner(", ");
        for (Named v : values) {
            sj.add(v.label());
        }
        return sj.toString();
    }
}
