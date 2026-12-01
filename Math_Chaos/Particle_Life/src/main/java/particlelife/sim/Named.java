package particlelife.sim;

/**
 * Something with a short name for menus and the command line, and optionally other spellings
 * that are accepted when a name is typed.
 */
public interface Named {

    /** The name shown in menus and used on the command line. */
    String label();

    /** Other accepted spellings, e.g. alternative names for the same thing. */
    default String[] aliases() {
        return new String[0];
    }
}
