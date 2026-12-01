package particlelife.gui;

/** The keyboard and mouse controls, as shown by the help overlay (F1). */
public final class Shortcuts {

    /** A group of related controls. */
    public record Group(String title, String[][] rows) {
    }

    /** Every control, grouped; each row is {keys, what it does}. */
    public static final Group[] ALL = {
            new Group("Mouse", new String[][]{
                    {"left drag", "use the mouse tool inside the cursor shape"},
                    {"right / middle drag", "move the camera"},
                    {"scroll", "zoom (the point under the mouse stays put)"},
                    {"ctrl + scroll", "particle size"},
                    {"shift + scroll", "cursor size"},
                    {"matrix cell", "left +0.2, right -0.2, middle 0"},
            }),
            new Group("Simulation", new String[][]{
                    {"space", "pause or resume"},
                    {"n", "advance one step (pauses)"},
                    {"m", "new matrix from the preset"},
                    {"r / R", "next / previous matrix preset"},
                    {"p", "reset the positions"},
                    {"x / X", "next / previous position layout"},
                    {"t", "reassign the types"},
                    {"y / Y", "next / previous type layout"},
                    {"v / V", "next / previous force law"},
                    {"w", "wrap around or walls"},
                    {"d", "fixed or automatic time step"},
                    {"ctrl+c / ctrl+v", "copy / paste the matrix (cmd on macOS)"},
            }),
            new Group("Look", new String[][]{
                    {"s / S", "next / previous particle style"},
                    {"l / L", "next / previous palette"},
                    {"c", "trails on or off"},
                    {"b", "glow (bloom) on or off"},
                    {"+ / -, arrows", "zoom, move the camera"},
                    {"z / Z", "reset the view / fill the window"},
            }),
            new Group("Tools and windows", new String[][]{
                    {"1 2 3 4", "tool: drag, spawn, erase, inspect"},
                    {"g / G", "next / previous cursor shape"},
                    {"a", "basic or advanced panel"},
                    {"h", "hide or show the panel"},
                    {"F1, ?", "this help"},
                    {"ctrl+s", "save the scene to particle-life-<time>.scene"},
                    {"F10", "start / stop recording PNG frames"},
                    {"F11", "full screen"},
                    {"F12", "save a screenshot"},
                    {"esc", "close the help, deselect the particle"},
            }),
    };

    private Shortcuts() {
    }
}
