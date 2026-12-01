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
}
