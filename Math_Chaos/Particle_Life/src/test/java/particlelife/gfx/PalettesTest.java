package particlelife.gfx;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.io.UncheckedIOException;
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
        assertEquals(List.of("hue wheel", "perceptual", "neon", "ember", "lagoon", "candy", "meadow",
                        "rainbow-smooth-12", "rainbow-sunset", "yuv-to-rgb-curves-002", "yuv-to-rgb-curves-003", "okabe-ito"),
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

    @Test
    void alternativePaletteNamesAreFound() {
        List<ColourRamp> all = Palettes.builtIn();
        assertEquals(all.stream().map(ColourRamp::name).toList().indexOf("rainbow-smooth-12"),
                Palettes.find(all, "RainbowSmooth12"));
        assertEquals(all.stream().map(ColourRamp::name).toList().indexOf("rainbow-smooth-12"),
                Palettes.find(all, "RainbowSmooth12.map"));
        assertEquals(all.stream().map(ColourRamp::name).toList().indexOf("rainbow-sunset"),
                Palettes.find(all, "RainbowSunset"));
        assertEquals(all.stream().map(ColourRamp::name).toList().indexOf("yuv-to-rgb-curves-002"),
                Palettes.find(all, "YUVtoRGBCurves002.MAP"));
        assertEquals(all.stream().map(ColourRamp::name).toList().indexOf("yuv-to-rgb-curves-003"),
                Palettes.find(all, "YUVtoRGBCurves003"));
        assertEquals(1, Palettes.find(all, "Perceptual"));
        assertEquals(-1, Palettes.find(all, "no such palette"));
    }

    @Test
    void perceptualRampHasEqualLightnessForEveryHue() {
        ColourRamp ramp = ColourRamp.perceptual(36);
        assertEquals(36, ramp.stopCount());
        float[] rgb = ramp.colours(36);
        double min = 1;
        double max = 0;
        for (int i = 0; i < 36; i++) {
            // relative luminance of the (gamma-encoded) colour, a rough lightness measure
            double l = 0.2126 * lin(rgb[3 * i]) + 0.7152 * lin(rgb[3 * i + 1]) + 0.0722 * lin(rgb[3 * i + 2]);
            min = Math.min(min, l);
            max = Math.max(max, l);
        }
        float[] hsv = ColourRamp.hueWheel(36).colours(36);
        double hmin = 1;
        double hmax = 0;
        for (int i = 0; i < 36; i++) {
            double l = 0.2126 * lin(hsv[3 * i]) + 0.7152 * lin(hsv[3 * i + 1]) + 0.0722 * lin(hsv[3 * i + 2]);
            hmin = Math.min(hmin, l);
            hmax = Math.max(hmax, l);
        }
        assertTrue(max / min < hmax / hmin, "the perceptual ramp varies less in luminance than the HSV hue wheel");
    }

    private static double lin(double c) {
        return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    }

    @Test
    void oklchConversionKnownValues() {
        float[] out = new float[3];
        ColourRamp.oklchToRgb(1, 0, 0, out, 0);
        assertArrayEquals(new float[]{1, 1, 1}, out, 1e-3f, "lightness 1, no chroma is white");
        ColourRamp.oklchToRgb(0, 0, 0, out, 0);
        assertArrayEquals(new float[]{0, 0, 0}, out, 1e-6f);
        ColourRamp.oklchToRgb(0.5, 0, 1, out, 0);
        assertEquals(out[0], out[1], 1e-4f, "grey");
        assertEquals(out[1], out[2], 1e-4f, "grey");
        assertEquals(0.3886f, out[0], 1e-3f, "L = 0.5 is 0.125 in linear light, 0.3886 gamma-encoded");
    }

    @Test
    void packagedMapsAreWellFormed() {
        for (String file : Assets.index(Palettes.INDEX)) {
            ColourRamp ramp = ColourRamp.parse(file, Assets.text("palettes/" + file));
            assertTrue(ramp.stopCount() >= 5, file + " has " + ramp.stopCount() + " colours");
        }
        assertEquals(12, ColourRamp.parse("x", Assets.text("palettes/rainbow-smooth-12.map")).stopCount());
        assertEquals(7, ColourRamp.parse("x", Assets.text("palettes/okabe-ito.map")).stopCount(), "seven colours, no black");
    }

    @Test
    void directoryLoadingIsBounded(@TempDir Path dir) throws IOException {
        Files.writeString(dir.resolve("big.map"), "1 2 3\n".repeat((int) (Palettes.MAX_FILE_BYTES / 6 + 10)));
        UncheckedIOException e = assertThrows(UncheckedIOException.class, () -> Palettes.fromDirectory(dir));
        assertTrue(e.getMessage().contains("big.map") && e.getMessage().contains("too large"), e.getMessage());
    }

    @Test
    void aBrokenPaletteFileNamesTheFile(@TempDir Path dir) throws IOException {
        Files.writeString(dir.resolve("empty.map"), "# nothing here\n");
        IllegalArgumentException e = assertThrows(IllegalArgumentException.class, () -> Palettes.fromDirectory(dir));
        assertTrue(e.getMessage().contains("empty.map") && e.getMessage().contains("no colours"), e.getMessage());
        Files.writeString(dir.resolve("empty.map"), "1 2 3\n");
        Files.write(dir.resolve("binary.map"), new byte[]{(byte) 0xff, (byte) 0xfe, 0, 1});
        UncheckedIOException u = assertThrows(UncheckedIOException.class, () -> Palettes.fromDirectory(dir));
        assertTrue(u.getMessage().contains("binary.map"), u.getMessage());
    }

    @Test
    void notADirectoryIsAnError(@TempDir Path dir) throws IOException {
        Path file = Files.writeString(dir.resolve("f.map"), "1 2 3\n");
        assertThrows(IllegalArgumentException.class, () -> Palettes.fromDirectory(file));
        assertThrows(IllegalArgumentException.class, () -> Palettes.fromDirectory(dir.resolve("missing")));
    }

    @Test
    void tooManyColoursAreRejected() {
        String text = "1 2 3\n".repeat(ColourRamp.MAX_COLOURS + 1);
        assertThrows(IllegalArgumentException.class, () -> ColourRamp.parse("huge", text));
        assertEquals(ColourRamp.MAX_COLOURS,
                ColourRamp.parse("max", "1 2 3\n".repeat(ColourRamp.MAX_COLOURS)).stopCount());
    }
}
