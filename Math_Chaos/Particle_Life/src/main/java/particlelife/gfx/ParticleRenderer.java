package particlelife.gfx;

import org.lwjgl.system.MemoryUtil;
import particlelife.sim.Simulation;

import java.nio.FloatBuffer;

import static org.lwjgl.opengl.GL33C.*;

/**
 * Draws the particles as instanced quads. When the world wraps, the periodic copies that
 * intersect the window are drawn too, so structures crossing an edge look continuous.
 */
public final class ParticleRenderer implements AutoCloseable {

    /** Limit on the copies drawn per frame when zoomed far out. */
    private static final int MAX_TILES = 400;

    private final ShaderProgram program;
    private final int vao;
    private final int cornerBuffer;
    private final int instanceBuffer;
    private FloatBuffer staging;

    public ParticleRenderer() {
        program = ShaderProgram.load("particle");
        vao = glGenVertexArrays();
        glBindVertexArray(vao);

        cornerBuffer = glGenBuffers();
        glBindBuffer(GL_ARRAY_BUFFER, cornerBuffer);
        glBufferData(GL_ARRAY_BUFFER, new float[]{-1, -1, 1, -1, -1, 1, 1, 1}, GL_STATIC_DRAW);
        glEnableVertexAttribArray(0);
        glVertexAttribPointer(0, 2, GL_FLOAT, false, 0, 0);

        instanceBuffer = glGenBuffers();
        glBindBuffer(GL_ARRAY_BUFFER, instanceBuffer);
        int stride = Simulation.FLOATS_PER_PARTICLE * Float.BYTES;
        glEnableVertexAttribArray(1);
        glVertexAttribPointer(1, 2, GL_FLOAT, false, stride, 0);
        glVertexAttribDivisor(1, 1);
        glEnableVertexAttribArray(2);
        glVertexAttribPointer(2, 2, GL_FLOAT, false, stride, 2L * Float.BYTES);
        glVertexAttribDivisor(2, 1);
        glEnableVertexAttribArray(3);
        glVertexAttribPointer(3, 1, GL_FLOAT, false, stride, 4L * Float.BYTES);
        glVertexAttribDivisor(3, 1);
        glBindVertexArray(0);

        staging = MemoryUtil.memAllocFloat(Simulation.FLOATS_PER_PARTICLE * 1024);
    }

    /**
     * Draws into the currently bound framebuffer, which is fbWidth x fbHeight device pixels (on a
     * high-density display larger than the camera's window). typeColours holds r, g, b per type.
     */
    public void draw(Simulation sim, Camera camera, RenderSettings settings, float[] typeColours,
                     int fbWidth, int fbHeight) {
        int n = sim.count();
        if (n == 0) {
            return;
        }
        int floats = n * Simulation.FLOATS_PER_PARTICLE;
        if (staging.capacity() < floats) {
            MemoryUtil.memFree(staging);
            staging = MemoryUtil.memAllocFloat(floats + floats / 2);
        }
        staging.clear();
        sim.writeInstances(staging);
        staging.flip();
        glBindBuffer(GL_ARRAY_BUFFER, instanceBuffer);
        glBufferData(GL_ARRAY_BUFFER, staging, GL_STREAM_DRAW);

        float[] palette = new float[3 * Simulation.MAX_TYPES];
        System.arraycopy(typeColours, 0, palette, 0, Math.min(typeColours.length, palette.length));

        float ratio = (float) fbWidth / camera.width(); // device pixels per window pixel
        program.use();
        program.set("uCentre", (float) camera.centreX(), (float) camera.centreY());
        program.set("uScale", (float) (camera.scale() * ratio));
        program.set("uWindow", fbWidth, fbHeight);
        program.set("uRadius", settings.radius);
        program.set("uMinPixels", Math.max(1.0f, ratio));
        program.set("uSpeedScale", (float) (sim.params().interactionRadius() * 10));
        program.set("uStyle", settings.style.ordinal());
        program.set("uOpacity", settings.opacity);
        program.setVec3Array("uPalette", palette);

        glEnable(GL_BLEND);
        if (settings.style == RenderSettings.Style.GLOW) {
            glBlendFunc(GL_ONE, GL_ONE);
        } else {
            glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
        }
        glBindVertexArray(vao);

        double size = sim.params().worldSize();
        if (sim.params().wrap()) {
            // every copy of the world that overlaps the window (plus a particle radius)
            double margin = 14 * settings.radius + 2 / camera.scale(); // room for comet tails
            int x0 = settings.tiles ? (int) Math.floor((camera.left() - margin) / size) : 0;
            int x1 = settings.tiles ? (int) Math.floor((camera.right() + margin) / size) : 0;
            int y0 = settings.tiles ? (int) Math.floor((camera.top() - margin) / size) : 0;
            int y1 = settings.tiles ? (int) Math.floor((camera.bottom() + margin) / size) : 0;
            int drawn = 0;
            for (int ty = y0; ty <= y1; ty++) {
                for (int tx = x0; tx <= x1 && drawn < MAX_TILES; tx++, drawn++) {
                    program.set("uTile", (float) (tx * size), (float) (ty * size));
                    glDrawArraysInstanced(GL_TRIANGLE_STRIP, 0, 4, n);
                }
            }
        } else {
            program.set("uTile", 0f, 0f);
            glDrawArraysInstanced(GL_TRIANGLE_STRIP, 0, 4, n);
        }
        glBindVertexArray(0);
        glDisable(GL_BLEND);
    }

    @Override
    public void close() {
        glDeleteBuffers(cornerBuffer);
        glDeleteBuffers(instanceBuffer);
        glDeleteVertexArrays(vao);
        program.close();
        MemoryUtil.memFree(staging);
    }
}
