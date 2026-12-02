package particlelife.gfx;

import org.lwjgl.system.MemoryUtil;
import particlelife.io.SafeFiles;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.file.Path;

import static org.lwjgl.opengl.GL33C.*;

/** Saves the window's back buffer as a PNG file. */
public final class Screenshot {

    /** An image read from the framebuffer: RGB pixels, top row first. */
    public record Image(int width, int height, int[] rgb) {
    }

    private Screenshot() {
    }

    /** Reads the default framebuffer (w x h pixels). */
    public static Image capture(int w, int h) {
        ByteBuffer pixels = MemoryUtil.memAlloc(w * h * 4);
        try {
            glBindFramebuffer(GL_READ_FRAMEBUFFER, 0);
            glPixelStorei(GL_PACK_ALIGNMENT, 1);
            glReadPixels(0, 0, w, h, GL_RGBA, GL_UNSIGNED_BYTE, pixels);
            int[] rgb = new int[w * h];
            for (int y = 0; y < h; y++) {
                int row = (h - 1 - y) * w * 4; // OpenGL rows start at the bottom
                for (int x = 0; x < w; x++) {
                    int i = row + 4 * x;
                    rgb[y * w + x] = (pixels.get(i) & 255) << 16 | (pixels.get(i + 1) & 255) << 8 | (pixels.get(i + 2) & 255);
                }
            }
            return new Image(w, h, rgb);
        } finally {
            MemoryUtil.memFree(pixels);
        }
    }

    /** PNG bytes of an image. */
    public static byte[] encode(Image image) throws IOException {
        BufferedImage buffered = new BufferedImage(image.width(), image.height(), BufferedImage.TYPE_INT_RGB);
        buffered.setRGB(0, 0, image.width(), image.height(), image.rgb(), 0, image.width());
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        if (!ImageIO.write(buffered, "png", out)) {
            throw new IOException("no PNG writer available");
        }
        return out.toByteArray();
    }

    /** Reads the default framebuffer (w x h pixels) and writes it to a PNG file, replacing the file atomically. */
    public static void save(Path file, int w, int h) throws IOException {
        SafeFiles.writeAtomically(file, encode(capture(w, h)));
    }
}
