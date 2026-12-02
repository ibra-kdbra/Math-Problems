package particlelife.gfx;

/**
 * Maps world coordinates to window pixels. The world point (centreX, centreY) appears in the
 * middle of the window; at zoom 1 the world's side length spans the shorter window side.
 * Both coordinate systems have y pointing down.
 */
public final class Camera {

    public static final double MIN_ZOOM = 0.1;
    public static final double MAX_ZOOM = 200;

    private final double worldSize;
    private double centreX;
    private double centreY;
    private double zoom = 1;
    private int width = 1;
    private int height = 1;

    public Camera(double worldSize) {
        this.worldSize = worldSize;
        reset();
    }

    /** Whole world centred in the window. */
    public void reset() {
        centreX = 0.5 * worldSize;
        centreY = 0.5 * worldSize;
        zoom = 1;
    }

    /** Zoom so that the world covers the whole window (the longer side included). */
    public void fill() {
        reset();
        zoom = Math.max(width, height) / (double) Math.min(width, height);
    }

    public void setWindow(int w, int h) {
        width = Math.max(1, w);
        height = Math.max(1, h);
    }

    /** Window pixels per world unit. */
    public double scale() {
        return zoom * Math.min(width, height) / worldSize;
    }

    public double toScreenX(double wx) {
        return 0.5 * width + (wx - centreX) * scale();
    }

    public double toScreenY(double wy) {
        return 0.5 * height + (wy - centreY) * scale();
    }

    public double toWorldX(double sx) {
        return centreX + (sx - 0.5 * width) / scale();
    }

    public double toWorldY(double sy) {
        return centreY + (sy - 0.5 * height) / scale();
    }

    /** Moves the view by a distance in pixels (the world appears to move the opposite way). */
    public void panPixels(double dx, double dy) {
        centreX += dx / scale();
        centreY += dy / scale();
    }

    /** Multiplies the zoom by a factor, keeping the world point under the pixel (sx, sy) fixed. */
    public void zoomAt(double factor, double sx, double sy) {
        double wx = toWorldX(sx);
        double wy = toWorldY(sy);
        zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * factor));
        centreX = wx - (sx - 0.5 * width) / scale();
        centreY = wy - (sy - 0.5 * height) / scale();
    }

    /** Keeps the centre inside the first copy of a periodic world, so numbers stay small. */
    public void wrapCentre() {
        centreX -= worldSize * Math.floor(centreX / worldSize);
        centreY -= worldSize * Math.floor(centreY / worldSize);
    }

    /** World x range [left, right] visible in the window. */
    public double left() {
        return toWorldX(0);
    }

    public double right() {
        return toWorldX(width);
    }

    public double top() {
        return toWorldY(0);
    }

    public double bottom() {
        return toWorldY(height);
    }

    public double centreX() {
        return centreX;
    }

    public double centreY() {
        return centreY;
    }

    public double zoom() {
        return zoom;
    }

    public int width() {
        return width;
    }

    public int height() {
        return height;
    }
}
