package particlelife.gfx;

/** How particles are drawn; changed from the control panel and the keyboard. */
public final class RenderSettings {

    /** Draw styles; the index is the uStyle value of the particle shader. */
    public enum Style {
        DISC("disc"),
        GLOW("glow"),
        RING("ring"),
        SPEED("speed");

        private final String label;

        Style(String label) {
            this.label = label;
        }

        public String label() {
            return label;
        }
    }

    /** Particle radius in world units. */
    public float radius = 0.0025f;
    public Style style = Style.DISC;
    /** Index into the palette list. */
    public int palette = 0;
    /** Keep a fading image of earlier frames instead of clearing the screen. */
    public boolean trails = false;
    /** Fraction of the trail image kept per frame, in [0, 0.995]. */
    public float trailPersistence = 0.9f;
    /** Outline of the world square. */
    public boolean border = true;
    /** Opacity of the particles. */
    public float opacity = 1f;
    /** Background colour. */
    public final float[] background = {0.02f, 0.02f, 0.035f};
}
