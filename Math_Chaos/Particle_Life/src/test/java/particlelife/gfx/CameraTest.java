package particlelife.gfx;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class CameraTest {

    @Test
    void wholeWorldFitsTheShorterSideAtZoomOne() {
        Camera c = new Camera(1.0);
        c.setWindow(1200, 800);
        assertEquals(800, c.scale(), 1e-12);
        assertEquals(200, c.toScreenX(0), 1e-9);
        assertEquals(1000, c.toScreenX(1), 1e-9);
        assertEquals(0, c.toScreenY(0), 1e-9);
        assertEquals(800, c.toScreenY(1), 1e-9);
        c.fill();
        assertEquals(1200, c.scale(), 1e-9, "fill: the world covers the longer side too");
    }

    @Test
    void screenAndWorldAreInverse() {
        Camera c = new Camera(2.0);
        c.setWindow(640, 480);
        c.zoomAt(3.7, 100, 50);
        c.panPixels(-33, 12);
        for (double sx = 0; sx <= 640; sx += 80) {
            assertEquals(sx, c.toScreenX(c.toWorldX(sx)), 1e-9);
            assertEquals(sx * 0.5, c.toScreenY(c.toWorldY(sx * 0.5)), 1e-9);
        }
    }

    @Test
    void zoomKeepsThePointUnderTheMouse() {
        Camera c = new Camera(1.0);
        c.setWindow(1000, 700);
        double wx = c.toWorldX(123);
        double wy = c.toWorldY(456);
        c.zoomAt(2.5, 123, 456);
        assertEquals(wx, c.toWorldX(123), 1e-12);
        assertEquals(wy, c.toWorldY(456), 1e-12);
        c.zoomAt(1e9, 0, 0);
        assertEquals(Camera.MAX_ZOOM, c.zoom(), 0, "zoom is limited");
    }

    @Test
    void panningMovesTheViewByPixels() {
        Camera c = new Camera(1.0);
        c.setWindow(500, 500);
        double before = c.toWorldX(250);
        c.panPixels(50, 0);
        assertEquals(before + 0.1, c.toWorldX(250), 1e-12);
        c.panPixels(500 * 3, 0);
        c.wrapCentre();
        assertEquals(0.6, c.centreX(), 1e-12);
    }
}
