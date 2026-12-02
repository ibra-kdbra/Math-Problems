package particlelife.sim;

/**
 * Helpers for coordinates on a periodic interval [0, size), the building block of the
 * square torus the particles live on when wrapping is switched on.
 */
public final class Torus {

    private Torus() {
    }

    /**
     * Maps {@code x} into [0, size). Works for any finite x, also far outside the interval.
     */
    public static double wrap(double x, double size) {
        double w = x - size * Math.floor(x / size);
        // A value a tiny bit below 0 becomes size - tiny, which can round to exactly size.
        return w >= size ? w - size : w;
    }

    /**
     * Shortest signed displacement from {@code from} to {@code to} on a circle of the given
     * circumference ("minimum image convention"). The result lies in [-size/2, size/2].
     */
    public static double delta(double from, double to, double size) {
        double d = to - from;
        return d - size * Math.rint(d / size);
    }

    /**
     * Euclidean distance between two points of the torus [0, size)^2, measured along the
     * shortest way, which may cross the edges.
     */
    public static double distance(double x1, double y1, double x2, double y2, double size) {
        double dx = delta(x1, x2, size);
        double dy = delta(y1, y2, size);
        return Math.sqrt(dx * dx + dy * dy);
    }
}
