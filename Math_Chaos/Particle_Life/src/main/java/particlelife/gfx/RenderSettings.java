package particlelife.gfx;

import particlelife.sim.Named;
import particlelife.sim.Names;

/** How particles are drawn; changed from the control panel and the keyboard. */
public final class RenderSettings {

    /** Draw styles; the index is the uStyle value of the particle shader. */
    public enum Style implements Named {
        /** Antialiased disc. */
        DISC("disc", "default", "repeat"),
        /** Soft additive glow. */
        GLOW("glow"),
        /** Ring with a dark centre. */
        RING("ring"),
        /** Fast particles turn white. */
        SPEED("speed"),
        /** Slow particles fade towards the background, fast ones are bright. */
        SPEED_FADE("speed-fade"),
        /** Every particle white, whatever its type. */
        WHITE("white"),
        /** Hard-edged disc without antialiasing. */
        FLAT("flat", "old"),
        /** A disc with a tail along its velocity. */
        COMET("comet");

        private final String label;
        private final String[] aliases;

        Style(String label, String... aliases) {
            this.label = label;
            this.aliases = aliases;
        }

        @Override
        public String label() {
            return label;
        }

        @Override
        public String[] aliases() {
            return aliases.clone();
        }

        public static Style byLabel(String name) {
            return Names.find(values(), name, "style");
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
    /** Draw the periodic copies of the world around it when the world wraps. */
    public boolean tiles = true;
    /** Add a soft halo around bright areas. */
    public boolean bloom = false;
    /** Strength of the halo, in [0, 2]. */
    public float bloomStrength = 0.8f;
    /** Opacity of the particles. */
    public float opacity = 1f;
    /** Background colour. */
    public final float[] background = {0.02f, 0.02f, 0.035f};
}
