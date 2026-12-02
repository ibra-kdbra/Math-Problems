package particlelife.gfx;

import org.junit.jupiter.api.Test;

import java.io.FileNotFoundException;
import java.io.UncheckedIOException;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** The shaders and palettes are packaged resources and must be found on the classpath. */
class AssetsTest {

    @Test
    void shadersArePackaged() {
        for (String name : new String[]{"particle.vert", "particle.frag", "screen.vert", "screen.frag"}) {
            String source = Assets.text("shaders/" + name);
            assertTrue(source.startsWith("#version 330 core"), name);
            assertFalse(source.contains("\r"));
        }
        // every draw style has a branch in the fragment shader (the style index is the enum ordinal)
        String frag = Assets.text("shaders/particle.frag");
        for (RenderSettings.Style style : RenderSettings.Style.values()) {
            if (style != RenderSettings.Style.DISC) {
                assertTrue(frag.contains("uStyle == " + style.ordinal()), style.label());
            }
        }
        assertTrue(Assets.text("shaders/particle.vert").contains("uStyle == " + RenderSettings.Style.COMET.ordinal()));
        // the palette array of the shader must hold every type
        assertTrue(Assets.text("shaders/particle.vert").contains("uPalette[" + particlelife.sim.Simulation.MAX_TYPES + "]"));
    }

    @Test
    void everyIndexedPaletteExists() {
        for (String file : Assets.index(Palettes.INDEX)) {
            assertTrue(Assets.exists("palettes/" + file), file);
        }
        assertFalse(Assets.index(Palettes.INDEX).isEmpty());
    }

    @Test
    void missingResourceGivesAReadableError() {
        UncheckedIOException e = assertThrows(UncheckedIOException.class,
                () -> Assets.text("shaders/no_such_shader.vert"));
        assertInstanceOf(FileNotFoundException.class, e.getCause());
        assertTrue(e.getMessage().contains("'shaders/no_such_shader.vert' was not found"), e.getMessage());
        assertFalse(Assets.exists("shaders/no_such_shader.vert"));
    }

    @Test
    void everyPackagedSceneExists() {
        for (String file : Assets.index(particlelife.io.BuiltinScenes.INDEX)) {
            assertTrue(Assets.exists("scenes/" + file), file);
        }
    }
}
