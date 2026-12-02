package particlelife.gui;

import particlelife.sim.Named;

/** What dragging with the left mouse button does inside the cursor shape. */
public enum Tool implements Named {
    /** Particles under the cursor follow the mouse. */
    DRAG("drag"),
    /** New particles appear under the cursor. */
    SPAWN("spawn"),
    /** Particles under the cursor are removed. */
    ERASE("erase"),
    /** A click selects the nearest particle and shows its data. */
    INSPECT("inspect");

    private final String label;

    Tool(String label) {
        this.label = label;
    }

    @Override
    public String label() {
        return label;
    }
}
