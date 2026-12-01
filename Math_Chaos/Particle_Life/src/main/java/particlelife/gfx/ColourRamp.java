package particlelife.gfx;

import java.util.ArrayList;
import java.util.List;

/**
 * A palette: a list of colour stops spread evenly over [0, 1] with linear interpolation in
 * between. Type i of n gets the colour at t = (i + 1/2) / n, the centre of its n-th of the
 * range, so the types are evenly spaced and a cyclic palette never gives the first and the
 * last type the same colour.
 */
public final class ColourRamp {

    private final String name;
    private final float[] stops; // r, g, b triples in [0, 1]

    /** A ramp from r, g, b triples with components in [0, 1]. */
    public ColourRamp(String name, float[] stops) {
        if (stops.length < 3 || stops.length % 3 != 0) {
            throw new IllegalArgumentException("palette '" + name + "' needs at least one r g b triple");
        }
        for (float c : stops) {
            if (!(c >= 0 && c <= 1)) {
                throw new IllegalArgumentException("palette '" + name + "' has a component outside [0, 1]: " + c);
            }
        }
        this.name = name;
        this.stops = stops.clone();
    }

    /** Evenly spaced hues around the colour wheel (HSV with saturation 0.75, value 1). */
    public static ColourRamp hueWheel(int samples) {
        float[] rgb = new float[3 * samples];
        for (int i = 0; i < samples; i++) {
            hsvToRgb((double) i / samples, 0.75, 1.0, rgb, 3 * i);
        }
        return new ColourRamp("hue wheel", rgb);
    }

    /**
     * Reads a palette file. Each line holds a colour, either as three integers 0..255 ("R G B",
     * the classic .map format; anything after the third number is ignored) or as "#rrggbb".
     * Lines that do not start with a colour are skipped.
     */
    public static ColourRamp parse(String name, String text) {
        List<float[]> colours = new ArrayList<>();
        for (String line : text.split("\\R")) {
            float[] c = parseLine(line.strip());
            if (c != null) {
                colours.add(c);
            }
        }
        if (colours.isEmpty()) {
            throw new IllegalArgumentException("palette '" + name + "' contains no colours");
        }
        float[] stops = new float[3 * colours.size()];
        for (int i = 0; i < colours.size(); i++) {
            System.arraycopy(colours.get(i), 0, stops, 3 * i, 3);
        }
        return new ColourRamp(name, stops);
    }

    private static float[] parseLine(String line) {
        if (line.matches("#[0-9a-fA-F]{6}\\b.*")) {
            int v = Integer.parseInt(line.substring(1, 7), 16);
            return new float[]{(v >> 16 & 255) / 255f, (v >> 8 & 255) / 255f, (v & 255) / 255f};
        }
        String[] parts = line.split("\\s+");
        if (parts.length < 3) {
            return null;
        }
        float[] c = new float[3];
        for (int k = 0; k < 3; k++) {
            if (!parts[k].matches("\\d{1,3}")) {
                return null;
            }
            int v = Integer.parseInt(parts[k]);
            if (v > 255) {
                return null;
            }
            c[k] = v / 255f;
        }
        return c;
    }

    public String name() {
        return name;
    }

    /** Number of colour stops. */
    public int stopCount() {
        return stops.length / 3;
    }

    /** The colour at t in [0, 1] (clamped), linearly interpolated between stops. */
    public void sample(double t, float[] out, int offset) {
        int n = stopCount();
        double pos = Math.max(0, Math.min(1, t)) * (n - 1);
        int a = (int) Math.floor(pos);
        int b = Math.min(n - 1, a + 1);
        float f = (float) (pos - a);
        for (int k = 0; k < 3; k++) {
            out[offset + k] = stops[3 * a + k] * (1 - f) + stops[3 * b + k] * f;
        }
    }

    /** Colours of n types as r, g, b triples. */
    public float[] colours(int n) {
        float[] rgb = new float[3 * n];
        for (int i = 0; i < n; i++) {
            sample((i + 0.5) / n, rgb, 3 * i);
        }
        return rgb;
    }

    /** HSV (all in [0, 1], hue cyclic) to RGB, written to out[offset..offset+2]. */
    static void hsvToRgb(double h, double s, double v, float[] out, int offset) {
        double hh = (h - Math.floor(h)) * 6;
        int sector = (int) hh % 6;
        double f = hh - Math.floor(hh);
        double p = v * (1 - s);
        double q = v * (1 - s * f);
        double t = v * (1 - s * (1 - f));
        double[] rgb = switch (sector) {
            case 0 -> new double[]{v, t, p};
            case 1 -> new double[]{q, v, p};
            case 2 -> new double[]{p, v, t};
            case 3 -> new double[]{p, q, v};
            case 4 -> new double[]{t, p, v};
            default -> new double[]{v, p, q};
        };
        for (int k = 0; k < 3; k++) {
            out[offset + k] = (float) rgb[k];
        }
    }
}
