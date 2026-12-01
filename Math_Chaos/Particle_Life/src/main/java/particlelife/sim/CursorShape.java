package particlelife.sim;

/** The area a mouse tool acts on, around the cursor position. */
public enum CursorShape implements Named {

    /** All points within the radius. */
    CIRCLE("circle") {
        @Override
        public boolean contains(double dx, double dy, double radius) {
            return dx * dx + dy * dy <= radius * radius;
        }
    },

    /** The square whose half side is the radius. */
    SQUARE("square") {
        @Override
        public boolean contains(double dx, double dy, double radius) {
            return Math.abs(dx) <= radius && Math.abs(dy) <= radius;
        }
    },

    /** The whole world, whatever the radius. */
    EVERYTHING("infinity", "everything", "all") {
        @Override
        public boolean contains(double dx, double dy, double radius) {
            return true;
        }
    };

    private final String label;
    private final String[] aliases;

    CursorShape(String label, String... aliases) {
        this.label = label;
        this.aliases = aliases;
    }

    /** Whether the point at offset (dx, dy) from the cursor lies inside the shape. */
    public abstract boolean contains(double dx, double dy, double radius);

    @Override
    public String label() {
        return label;
    }

    @Override
    public String[] aliases() {
        return aliases.clone();
    }

    public static CursorShape byLabel(String name) {
        return Names.find(values(), name, "cursor shape");
    }
}
