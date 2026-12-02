package particlelife.gfx;

import static org.lwjgl.opengl.GL33C.*;

/**
 * An off-screen image the particles are drawn into. Without trails it is cleared every frame;
 * with trails it is darkened towards the background by a factor (1 - persistence) per frame,
 * so older frames fade out exponentially. A half-float texture avoids the faint permanent
 * ghosts that 8-bit rounding leaves behind. The image is then copied to the window, optionally
 * with a soft halo ("bloom"): the bright parts are blurred at half and quarter resolution and
 * added back.
 */
public final class TrailBuffer implements AutoCloseable {

    /** A texture with a framebuffer to draw into it. */
    private static final class Target {
        int framebuffer;
        int texture;
        int width;
        int height;

        void allocate(int w, int h) {
            release();
            width = Math.max(1, w);
            height = Math.max(1, h);
            texture = glGenTextures();
            glBindTexture(GL_TEXTURE_2D, texture);
            glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA16F, width, height, 0, GL_RGBA, GL_FLOAT, (java.nio.ByteBuffer) null);
            glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
            glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
            glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
            glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
            framebuffer = glGenFramebuffers();
            glBindFramebuffer(GL_FRAMEBUFFER, framebuffer);
            glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, texture, 0);
            int status = glCheckFramebufferStatus(GL_FRAMEBUFFER);
            glBindFramebuffer(GL_FRAMEBUFFER, 0);
            if (status != GL_FRAMEBUFFER_COMPLETE) {
                throw new IllegalStateException("off-screen framebuffer incomplete (status 0x"
                        + Integer.toHexString(status) + ")");
            }
        }

        void bind() {
            glBindFramebuffer(GL_FRAMEBUFFER, framebuffer);
            glViewport(0, 0, width, height);
        }

        void release() {
            if (framebuffer != 0) {
                glDeleteFramebuffers(framebuffer);
                framebuffer = 0;
            }
            if (texture != 0) {
                glDeleteTextures(texture);
                texture = 0;
            }
        }
    }

    private final ShaderProgram program;
    private final int emptyVao;
    private final Target main = new Target();
    private final Target halfA = new Target();
    private final Target halfB = new Target();
    private final Target quarterA = new Target();
    private final Target quarterB = new Target();
    private int width;
    private int height;
    private boolean fresh;

    public TrailBuffer() {
        program = ShaderProgram.load("screen");
        emptyVao = glGenVertexArrays();
    }

    private void allocate(int w, int h) {
        width = w;
        height = h;
        main.allocate(w, h);
        halfA.allocate(w / 2, h / 2);
        halfB.allocate(w / 2, h / 2);
        quarterA.allocate(w / 4, h / 4);
        quarterB.allocate(w / 4, h / 4);
        fresh = true;
    }

    /**
     * Binds the off-screen image (framebuffer size w x h) and prepares it for a new frame:
     * cleared, or faded when trails are on.
     */
    public void begin(int w, int h, RenderSettings settings) {
        if (w != width || h != height || main.texture == 0) {
            allocate(w, h);
        }
        main.bind();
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
        fullScreen();
        glDisable(GL_BLEND);
    }

    /** Copies the image to the default framebuffer (the window), with the halo if it is switched on. */
    public void present(int w, int h, RenderSettings settings) {
        program.use();
        if (!settings.bloom || settings.bloomStrength <= 0) {
            glBindFramebuffer(GL_FRAMEBUFFER, 0);
            glViewport(0, 0, w, h);
            program.set("uMode", 1);
            bindUnit(0, main, "uImage");
            fullScreen();
            return;
        }
        // bright parts at half resolution, blurred
        halfA.bind();
        program.set("uMode", 2);
        bindUnit(0, main, "uImage");
        fullScreen();
        blur(halfA, halfB);
        // quarter resolution for a wider halo
        quarterA.bind();
        program.set("uMode", 1);
        bindUnit(0, halfA, "uImage");
        fullScreen();
        blur(quarterA, quarterB);
        // picture plus halo
        glBindFramebuffer(GL_FRAMEBUFFER, 0);
        glViewport(0, 0, w, h);
        program.set("uMode", 4);
        program.set("uStrength", settings.bloomStrength);
        bindUnit(0, main, "uImage");
        bindUnit(1, halfA, "uHalo1");
        bindUnit(2, quarterA, "uHalo2");
        fullScreen();
        glActiveTexture(GL_TEXTURE0);
    }

    /** Blurs an image horizontally into the scratch target, then vertically back. */
    private void blur(Target image, Target scratch) {
        program.set("uMode", 3);
        scratch.bind();
        bindUnit(0, image, "uImage");
        program.set("uDirection", 1f / image.width, 0f);
        fullScreen();
        image.bind();
        bindUnit(0, scratch, "uImage");
        program.set("uDirection", 0f, 1f / image.height);
        fullScreen();
    }

    private void bindUnit(int unit, Target target, String uniform) {
        glActiveTexture(GL_TEXTURE0 + unit);
        glBindTexture(GL_TEXTURE_2D, target.texture);
        program.set(uniform, unit);
    }

    private void fullScreen() {
        glBindVertexArray(emptyVao);
        glDrawArrays(GL_TRIANGLES, 0, 3);
        glBindVertexArray(0);
    }

    /** Forgets the trail image (the next frame starts from a cleared image). */
    public void clear() {
        fresh = true;
    }

    @Override
    public void close() {
        main.release();
        halfA.release();
        halfB.release();
        quarterA.release();
        quarterB.release();
        glDeleteVertexArrays(emptyVao);
        program.close();
    }
}
