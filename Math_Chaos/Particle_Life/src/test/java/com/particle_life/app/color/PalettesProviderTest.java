package com.particle_life.app.color;

import com.particle_life.app.selection.InfoWrapper;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.*;

class PalettesProviderTest {

    @Test
    void loadsBuiltInAndFilePalettes() {
        List<InfoWrapper<Palette>> palettes = new PalettesProvider().create();
        List<String> names = palettes.stream().map(p -> p.name).collect(Collectors.toList());

        assertEquals(List.of(
                "Digital Rainbow",
                "RainbowSmooth12.map",
                "RainbowSunset.map",
                "YUVtoRGBCurves002.MAP",
                "YUVtoRGBCurves003.MAP"
        ), names);

        // the palettes read from the .map files (0-255 per channel) give colours in [0, 1];
        // the built-in "Digital Rainbow" uses cosines and relies on OpenGL clamping
        for (InfoWrapper<Palette> palette : palettes.subList(1, palettes.size())) {
            for (int type = 0; type < 6; type++) {
                Color c = palette.object.getColor(type, 6);
                assertNotNull(c, palette.name);
                for (float channel : new float[]{c.r, c.g, c.b, c.a}) {
                    assertTrue(channel >= 0 && channel <= 1, palette.name + ": channel " + channel);
                }
            }
        }
    }
}
