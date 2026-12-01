package particlelife.gfx;

import static org.lwjgl.opengl.GL33C.*;

/**
 * An off-screen image the particles are drawn into. Without trails it is cleared every frame;
 * with trails it is darkened towards the background by a factor (1 - persistence) per frame,
 * so older frames fade out exponentially. A half-float texture avoids the faint permanent
 * ghosts that 8-bit rounding leaves behind. The image is then copied to the window.
 */
public final class TrailBuffer implements AutoCloseable {

    private final ShaderProgram program;
    private final int emptyVao;
    private int framebuffer;
    private int texture;
    private int width;
    private int height;
    private boolean fresh;

    public TrailBuffer() {
        program = ShaderProgram.load("screen");
        emptyVao = glGenVertexArrays();
    }

    private void allocate(int w, int h) {
        release();
        width = w;
        height = h;
        texture = glGenTextures();
        glBindTexture(GL_TEXTURE_2D, texture);
        glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA16F, w, h, 0, GL_RGBA, GL_FLOAT, (java.nio.ByteBuffer) null);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
        framebuffer = glGenFramebuffers();
        glBindFramebuffer(GL_FRAMEBUFFER, framebuffer);
        glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, texture, 0);
        int status = glCheckFramebufferStatus(GL_FRAMEBUFFER);
        if (status != GL_FRAMEBUFFER_COMPLETE) {
            throw new IllegalStateException("off-screen framebuffer incomplete (status 0x" + Integer.toHexString(status) + ")");
        }
        glBindFramebuffer(GL_FRAMEBUFFER, 0);
        fresh = true;
    }

    /**
     * Binds the off-screen image (framebuffer size w x h) and prepares it for a new frame:
     * cleared, or faded when trails are on.
     */
    public void begin(int w, int h, RenderSettings settings) {
        if (w != width || h != height || texture == 0) {
            allocate(w, h);
        }
        glBindFramebuffer(GL_FRAMEBUFFER, framebuffer);
        glViewport(0, 0, w, h);
        float[] bg = settings.background;
        if (!settings.trails || fresh) {
            glClearColor(bg[0], bg[1], bg[2], 1);
            glClear(GL_COLOR_BUFFER_BIT);
            fresh = false;
            return;
        }
        glEnable(GL_BLEND);
        glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
        program.use();
        program.set("uMode", 0);
        program.set("uColour", bg[0], bg[1], bg[2], 1 - settings.trailPersistence);
        glBindVertexArray(emptyVao);
        glDrawArrays(GL_TRIANGLES, 0, 3);
        glBindVertexArray(0);
        glDisable(GL_BLEND);
    }

    /** Copies the image to the default framebuffer (the window). */
    public void present(int w, int h) {
        glBindFramebuffer(GL_FRAMEBUFFER, 0);
        glViewport(0, 0, w, h);
        program.use();
        program.set("uMode", 1);
        program.set("uImage", 0);
        glActiveTexture(GL_TEXTURE0);
        glBindTexture(GL_TEXTURE_2D, texture);
        glBindVertexArray(emptyVao);
        glDrawArrays(GL_TRIANGLES, 0, 3);
        glBindVertexArray(0);
    }

    /** Forgets the trail image (the next frame starts from a cleared image). */
    public void clear() {
        fresh = true;
    }

    private void release() {
        if (framebuffer != 0) {
            glDeleteFramebuffers(framebuffer);
            framebuffer = 0;
        }
        if (texture != 0) {
            glDeleteTextures(texture);
            texture = 0;
        }
    }

    @Override
    public void close() {
        release();
        glDeleteVertexArrays(emptyVao);
        program.close();
    }
}
