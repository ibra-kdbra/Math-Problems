package particlelife.io;

import particlelife.gfx.RenderSettings;
import particlelife.sim.ForceLaw;
import particlelife.sim.Layout;
import particlelife.sim.RuleMatrix;
import particlelife.sim.RulePreset;
import particlelife.sim.RuleText;
import particlelife.sim.Simulation;
import particlelife.sim.TypeLayout;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * A saved set-up: the parameters of a run in a small text file, one {@code key = value} per line
 * ({@code #} starts a comment). Every key is optional; a field that is null was not given and
 * leaves the current value alone when the scene is applied. Together with the seed, a scene
 * reproduces a run exactly.
 *
 * <pre>
 * # a cell-forming run
 * particles = 8000
 * types = 5
 * seed = 12
 * preset = cells
 * law = classic
 * rmax = 0.035
 * matrix = 1 0.2 ; -0.3 1
 * </pre>
 *
 * Unknown keys, repeated keys and values outside their range are errors that name the line, so
 * a typo is never silently ignored.
 */
public final class Scene {

    /** Largest scene file accepted, in bytes. */
    public static final long MAX_BYTES = 256 * 1024;

    public Integer particles;
    public Integer types;
    public Long seed;
    public RulePreset preset;
    public Layout layout;
    public TypeLayout typeLayout;
    public ForceLaw law;
    public Double timeStep;
    public Integer stepsPerFrame;
    public Double interactionRadius;
    public Double repulsionRadius;
    public Double frictionHalfLife;
    public Double forceScale;
    public Boolean wrap;
    public String palette;
    public RenderSettings.Style style;
    public Float particleSize;
    public Boolean trails;
    public Float trailPersistence;
    public Boolean bloom;
    public RuleMatrix matrix;

    /** Reads a scene.
     *
     * @throws IllegalArgumentException with the line number and the problem
     */
    public static Scene parse(String text) {
        Scene s = new Scene();
        Map<String, Integer> seen = new LinkedHashMap<>();
        String[] lines = text.split("\\R", -1);
        for (int n = 0; n < lines.length; n++) {
            String line = lines[n].strip();
            if (line.isEmpty() || line.startsWith("#")) {
                continue;
            }
            int eq = line.indexOf('=');
            if (eq <= 0) {
                throw error(n, "expected 'key = value', got '" + shorten(line) + "'");
            }
            String key = line.substring(0, eq).strip().toLowerCase(Locale.ROOT);
            String value = line.substring(eq + 1).strip();
            Integer first = seen.put(key, n + 1);
            if (first != null) {
                throw error(n, "'" + key + "' is given twice (first on line " + first + ")");
            }
            try {
                s.set(key, value);
            } catch (IllegalArgumentException e) {
                throw error(n, e.getMessage());
            }
        }
        return s;
    }

    private static IllegalArgumentException error(int zeroBasedLine, String message) {
        return new IllegalArgumentException("line " + (zeroBasedLine + 1) + ": " + message);
    }

    private static String shorten(String s) {
        return s.length() > 40 ? s.substring(0, 40) + "..." : s;
    }

    /**
     * Sets one field from its text form, e.g. {@code set("rmax", "0.04")}; the keys are those of the
     * file format.
     *
     * @throws IllegalArgumentException when the key is unknown or the value is invalid or out of range
     */
    public void set(String key, String value) {
        switch (key) {
            case "particles" -> particles = integer(key, value, 0, Simulation.MAX_PARTICLES);
            case "types" -> types = integer(key, value, 1, Simulation.MAX_TYPES);
            case "seed" -> seed = longValue(key, value);
            case "preset" -> preset = RulePreset.byLabel(value);
            case "layout" -> layout = Layout.byLabel(value);
            case "type-layout" -> typeLayout = TypeLayout.byLabel(value);
            case "law" -> law = ForceLaw.byLabel(value);
            case "dt" -> timeStep = number(key, value, 1e-4, 1);
            case "steps-per-frame" -> stepsPerFrame = integer(key, value, 1, 10);
            case "rmax" -> interactionRadius = number(key, value, 0.001, 0.5);
            case "beta" -> repulsionRadius = number(key, value, 0.01, 0.99);
            case "half-life" -> frictionHalfLife = number(key, value, 0.001, 10);
            case "force-scale" -> forceScale = number(key, value, 0, 1000);
            case "wrap" -> wrap = bool(key, value);
            case "palette" -> palette = text(key, value, 64);
            case "style" -> style = RenderSettings.Style.byLabel(value);
            case "particle-size" -> particleSize = (float) number(key, value, 0.0001, 0.05);
            case "trails" -> trails = bool(key, value);
            case "trail-persistence" -> trailPersistence = (float) number(key, value, 0, 0.995);
            case "bloom" -> bloom = bool(key, value);
            case "matrix" -> matrix = RuleText.parseStrict(value);
            default -> throw new IllegalArgumentException("unknown key '" + key + "'");
        }
    }

    /** A scene with the fields of this one and, where this one has none, those of the base. */
    public Scene overlay(Scene base) {
        Scene s = new Scene();
        s.particles = particles != null ? particles : base.particles;
        s.types = types != null ? types : base.types;
        s.seed = seed != null ? seed : base.seed;
        s.preset = preset != null ? preset : base.preset;
        s.layout = layout != null ? layout : base.layout;
        s.typeLayout = typeLayout != null ? typeLayout : base.typeLayout;
        s.law = law != null ? law : base.law;
        s.timeStep = timeStep != null ? timeStep : base.timeStep;
        s.stepsPerFrame = stepsPerFrame != null ? stepsPerFrame : base.stepsPerFrame;
        s.interactionRadius = interactionRadius != null ? interactionRadius : base.interactionRadius;
        s.repulsionRadius = repulsionRadius != null ? repulsionRadius : base.repulsionRadius;
        s.frictionHalfLife = frictionHalfLife != null ? frictionHalfLife : base.frictionHalfLife;
        s.forceScale = forceScale != null ? forceScale : base.forceScale;
        s.wrap = wrap != null ? wrap : base.wrap;
        s.palette = palette != null ? palette : base.palette;
        s.style = style != null ? style : base.style;
        s.particleSize = particleSize != null ? particleSize : base.particleSize;
        s.trails = trails != null ? trails : base.trails;
        s.trailPersistence = trailPersistence != null ? trailPersistence : base.trailPersistence;
        s.bloom = bloom != null ? bloom : base.bloom;
        s.matrix = matrix != null ? matrix : base.matrix;
        return s;
    }

    /** The text form of this scene; {@link #parse} reads it back. */
    public String format() {
        StringBuilder sb = new StringBuilder("# Particle Life scene\n");
        put(sb, "particles", particles);
        put(sb, "types", types);
        put(sb, "seed", seed);
        put(sb, "preset", preset == null ? null : preset.label());
        put(sb, "layout", layout == null ? null : layout.label());
        put(sb, "type-layout", typeLayout == null ? null : typeLayout.label());
        put(sb, "law", law == null ? null : law.label());
        put(sb, "dt", timeStep);
        put(sb, "steps-per-frame", stepsPerFrame);
        put(sb, "rmax", interactionRadius);
        put(sb, "beta", repulsionRadius);
        put(sb, "half-life", frictionHalfLife);
        put(sb, "force-scale", forceScale);
        put(sb, "wrap", wrap);
        put(sb, "palette", palette);
        put(sb, "style", style == null ? null : style.label());
        put(sb, "particle-size", particleSize);
        put(sb, "trails", trails);
        put(sb, "trail-persistence", trailPersistence);
        put(sb, "bloom", bloom);
        if (matrix != null) {
            // full precision (shortest text that reads back exactly), rows separated by ';'
            StringBuilder rows = new StringBuilder();
            for (int i = 0; i < matrix.size(); i++) {
                if (i > 0) {
                    rows.append(" ; ");
                }
                for (int j = 0; j < matrix.size(); j++) {
                    rows.append(j > 0 ? " " : "").append(matrix.get(i, j));
                }
            }
            put(sb, "matrix", rows);
        }
        return sb.toString();
    }

    private static void put(StringBuilder sb, String key, Object value) {
        if (value != null) {
            sb.append(key).append(" = ").append(value).append('\n');
        }
    }

    // ------------------------------------------------------------------ value parsing

    private static int integer(String key, String value, int min, int max) {
        long v = longValue(key, value);
        if (v < min || v > max) {
            throw new IllegalArgumentException(key + " must lie in [" + min + ", " + max + "], got " + v);
        }
        return (int) v;
    }

    private static long longValue(String key, String value) {
        try {
            return Long.parseLong(value);
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(key + " needs an integer, got '" + shorten(value) + "'");
        }
    }

    private static double number(String key, String value, double min, double max) {
        double v;
        try {
            v = Double.parseDouble(value);
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(key + " needs a number, got '" + shorten(value) + "'");
        }
        if (!(v >= min && v <= max)) {
            throw new IllegalArgumentException(key + " must lie in [" + min + ", " + max + "], got " + value);
        }
        return v;
    }

    private static boolean bool(String key, String value) {
        return switch (value.toLowerCase(Locale.ROOT)) {
            case "true", "on", "yes", "1" -> true;
            case "false", "off", "no", "0" -> false;
            default -> throw new IllegalArgumentException(key + " needs on or off, got '" + shorten(value) + "'");
        };
    }

    private static String text(String key, String value, int maxLength) {
        if (value.isEmpty() || value.length() > maxLength) {
            throw new IllegalArgumentException(key + " needs 1 to " + maxLength + " characters");
        }
        return value;
    }
}
