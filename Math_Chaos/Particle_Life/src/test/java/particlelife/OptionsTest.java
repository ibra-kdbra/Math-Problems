package particlelife;

import org.junit.jupiter.api.Test;
import particlelife.sim.ForceLaw;
import particlelife.sim.Layout;
import particlelife.sim.RulePreset;

import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class OptionsTest {

    @Test
    void defaultsWithoutArguments() {
        Options o = Options.parse();
        assertEquals(10_000, o.particles);
        assertEquals(6, o.types);
        assertEquals(RulePreset.RANDOM, o.preset);
        assertEquals(Layout.UNIFORM, o.layout);
        assertEquals(ForceLaw.CLASSIC, o.law);
        assertNull(o.seed);
        assertNull(o.timeStep);
        assertEquals(0, o.frames);
    }

    @Test
    void parsesBothSpellings() {
        Options o = Options.parse("--particles", "2500", "--types=9", "--preset", "predator-prey",
                "--layout=SPIRAL", "--law", "swirl", "--seed", "-42", "--dt", "0.02", "--size", "800x600",
                "--steps-per-frame", "3", "--hide-gui", "--palette", "ember", "--matrix", "m.txt");
        assertEquals(2500, o.particles);
        assertEquals(9, o.types);
        assertEquals(RulePreset.PREDATOR_PREY, o.preset);
        assertEquals(Layout.SPIRAL, o.layout);
        assertEquals(ForceLaw.SWIRL, o.law);
        assertEquals(-42L, o.seed);
        assertEquals(0.02, o.timeStep, 0);
        assertEquals(800, o.width);
        assertEquals(600, o.height);
        assertEquals(3, o.stepsPerFrame);
        assertTrue(o.hideGui);
        assertEquals("ember", o.palette);
        assertEquals(Path.of("m.txt"), o.matrixFile);
    }

    @Test
    void screenshotImpliesAFrameLimit() {
        assertEquals(300, Options.parse("--screenshot", "a.png").frames);
        assertEquals(5, Options.parse("--screenshot", "a.png", "--frames", "5").frames);
    }

    @Test
    void rejectsBadInput() {
        assertThrows(IllegalArgumentException.class, () -> Options.parse("--types", "0"));
        assertThrows(IllegalArgumentException.class, () -> Options.parse("--types", "33"));
        assertThrows(IllegalArgumentException.class, () -> Options.parse("--particles", "many"));
        assertThrows(IllegalArgumentException.class, () -> Options.parse("--preset", "nonsense"));
        assertThrows(IllegalArgumentException.class, () -> Options.parse("--dt", "0"));
        assertThrows(IllegalArgumentException.class, () -> Options.parse("--size", "800"));
        assertThrows(IllegalArgumentException.class, () -> Options.parse("--seed"));
        IllegalArgumentException e = assertThrows(IllegalArgumentException.class, () -> Options.parse("--frobnicate"));
        assertTrue(e.getMessage().contains("unknown option"), e.getMessage());
    }

    @Test
    void usageNamesEveryPreset() {
        for (RulePreset p : RulePreset.values()) {
            assertTrue(Options.USAGE.contains(p.label()), p.label());
        }
    }
}
