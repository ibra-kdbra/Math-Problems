package particlelife.gfx;

import org.lwjgl.system.MemoryUtil;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.lwjgl.opengl.GL33C.*;

/** Saves the window's back buffer as a PNG file. */
public final class Screenshot {

    private Screenshot() {
    }

    /** Reads the default framebuffer (w x h pixels) and writes it to a PNG file. */
    public static void save(Path file, int w, int h) throws IOException {
        ByteBuffer pixels = MemoryUtil.memAlloc(w * h * 4);
        try {
            glBindFramebuffer(GL_READ_FRAMEBUFFER, 0);
            glPixelStorei(GL_PACK_ALIGNMENT, 1);
            glReadPixels(0, 0, w, h, GL_RGBA, GL_UNSIGNED_BYTE, pixels);
            BufferedImage image = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
            for (int y = 0; y < h; y++) {
                int row = (h - 1 - y) * w * 4; // OpenGL rows start at the bottom
                for (int x = 0; x < w; x++) {
                    int i = row + 4 * x;
                    int rgb = (pixels.get(i) & 255) << 16 | (pixels.get(i + 1) & 255) << 8 | (pixels.get(i + 2) & 255);
                    image.setRGB(x, y, rgb);
                }
            }
            Path parent = file.toAbsolutePath().getParent();
            if (parent != null) {
                Files.createDirectories(parent);
            }
            if (!ImageIO.write(image, "png", file.toFile())) {
                throw new IOException("no PNG writer available");
            }
        } finally {
            MemoryUtil.memFree(pixels);
        }
    }
}
