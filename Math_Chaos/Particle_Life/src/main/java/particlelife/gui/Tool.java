package particlelife.gui;

/** What dragging with the left mouse button does inside the cursor circle. */
public enum Tool {
    /** Particles under the cursor follow the mouse. */
    DRAG("drag"),
    /** New particles appear under the cursor. */
    SPAWN("spawn"),
    /** Particles under the cursor are removed. */
    ERASE("erase");

    private final String label;

    Tool(String label) {
        this.label = label;
    }

    public String label() {
        return label;
    }
}
