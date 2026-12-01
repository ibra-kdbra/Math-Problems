package particlelife.gfx;

import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.IOException;

import static org.junit.jupiter.api.Assertions.assertEquals;

class ScreenshotTest {

    @Test
    void encodesPixelsToAPngThatReadsBack() throws IOException {
        int w = 5;
        int h = 3;
        int[] rgb = new int[w * h];
        for (int i = 0; i < rgb.length; i++) {
            rgb[i] = (i * 17 & 255) << 16 | (i * 40 & 255) << 8 | (255 - i * 9);
        }
        byte[] png = Screenshot.encode(new Screenshot.Image(w, h, rgb));
        assertEquals(0x89, png[0] & 255);
        assertEquals('P', png[1]);
        BufferedImage back = ImageIO.read(new ByteArrayInputStream(png));
        assertEquals(w, back.getWidth());
        assertEquals(h, back.getHeight());
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                assertEquals(rgb[y * w + x] & 0xffffff, back.getRGB(x, y) & 0xffffff, "pixel " + x + "," + y);
            }
        }
    }
}
