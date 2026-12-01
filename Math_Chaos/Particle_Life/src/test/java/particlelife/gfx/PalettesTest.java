package particlelife.gfx;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PalettesTest {

    @Test
    void loadsTheHueWheelAndThePackagedFiles() {
        List<ColourRamp> palettes = Palettes.builtIn();
        assertEquals(List.of("hue wheel", "neon", "ember", "lagoon", "candy", "meadow"),
                palettes.stream().map(ColourRamp::name).toList());
        for (ColourRamp palette : palettes) {
            for (int n : new int[]{1, 2, 6, 32}) {
                float[] rgb = palette.colours(n);
                assertEquals(3 * n, rgb.length);
                for (float c : rgb) {
                    assertTrue(c >= 0 && c <= 1, palette.name() + ": component " + c);
                }
            }
        }
    }

    @Test
    void readsMapLinesHexLinesAndSkipsTheRest() {
        ColourRamp p = ColourRamp.parse("test", String.join("\n",
                "# a comment line",
                "255 0 0   red, with a trailing comment",
                "",
                "#00ff00",
                "0 0 255",
                "300 0 0",       // out of range: skipped
                "12 34"));       // too short: skipped
        assertEquals(3, p.stopCount());
        float[] out = new float[3];
        p.sample(0, out, 0);
        assertArrayEquals(new float[]{1, 0, 0}, out, 1e-6f);
        p.sample(0.5, out, 0);
        assertArrayEquals(new float[]{0, 1, 0}, out, 1e-6f);
        p.sample(0.75, out, 0);
        assertArrayEquals(new float[]{0, 0.5f, 0.5f}, out, 1e-6f, "linear between stops");
        p.sample(2, out, 0);
        assertArrayEquals(new float[]{0, 0, 1}, out, 1e-6f, "t is clamped");
        assertThrows(IllegalArgumentException.class, () -> ColourRamp.parse("empty", "# nothing\n"));
    }

    @Test
    void typesSampleTheCentresOfEqualParts() {
        ColourRamp grey = new ColourRamp("grey", new float[]{0, 0, 0, 1, 1, 1});
        float[] rgb = grey.colours(4); // t = 1/8, 3/8, 5/8, 7/8
        assertArrayEquals(new float[]{0.125f, 0.125f, 0.125f, 0.375f, 0.375f, 0.375f,
                0.625f, 0.625f, 0.625f, 0.875f, 0.875f, 0.875f}, rgb, 1e-6f);
    }

    @Test
    void hueWheelHasFullyDistinctPrimaries() {
        ColourRamp wheel = ColourRamp.hueWheel(6);
        float[] out = new float[3];
        ColourRamp.hsvToRgb(0, 1, 1, out, 0);
        assertArrayEquals(new float[]{1, 0, 0}, out, 1e-6f);
        ColourRamp.hsvToRgb(1.0 / 3, 1, 1, out, 0);
        assertArrayEquals(new float[]{0, 1, 0}, out, 1e-6f);
        ColourRamp.hsvToRgb(2.0 / 3, 1, 1, out, 0);
        assertArrayEquals(new float[]{0, 0, 1}, out, 1e-6f);
        assertEquals(6, wheel.stopCount());
    }

    @Test
    void loadsMapFilesFromADirectory(@TempDir Path dir) throws IOException {
        Files.writeString(dir.resolve("b.map"), "0 0 0\n255 255 255\n");
        Files.writeString(dir.resolve("a.MAP"), "#336699\n");
        Files.writeString(dir.resolve("notes.txt"), "1 2 3\n");
        List<ColourRamp> found = Palettes.fromDirectory(dir);
        assertEquals(List.of("a", "b"), found.stream().map(ColourRamp::name).toList());
        assertEquals(1, Palettes.find(found, "B"));
        assertEquals(-1, Palettes.find(found, "notes"));
    }
}
