package particlelife;

import org.junit.jupiter.api.Test;
import particlelife.gfx.RenderSettings;
import particlelife.sim.ForceLaw;
import particlelife.sim.Layout;
import particlelife.sim.RulePreset;
import particlelife.sim.TypeLayout;

import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class OptionsTest {

    @Test
    void defaultsWithoutArguments() {
        Options o = Options.parse();
        assertEquals(10_000, o.particles());
        assertEquals(6, o.types());
        assertEquals(RulePreset.RANDOM, o.preset());
        assertEquals(Layout.UNIFORM, o.layout());
        assertEquals(TypeLayout.RANDOM, o.typeLayout());
        assertEquals(ForceLaw.CLASSIC, o.law());
        assertEquals(RenderSettings.Style.DISC, o.style());
        assertTrue(o.wrap());
        assertFalse(o.trails());
        assertFalse(o.bloom());
        assertFalse(o.autoTimeStep);
        assertTrue(o.vsync);
        assertNull(o.scene.seed);
        assertNull(o.scene.timeStep);
        assertEquals(0, o.frames);
    }

    @Test
    void parsesBothSpellings() {
        Options o = Options.parse("--particles", "2500", "--types=9", "--preset", "predator-prey",
                "--layout=SPIRAL", "--law", "swirl", "--seed", "-42", "--dt", "0.02", "--size", "800x600",
                "--steps-per-frame", "3", "--hide-gui", "--palette", "ember", "--matrix", "m.txt");
        assertEquals(2500, o.particles());
        assertEquals(9, o.types());
        assertEquals(RulePreset.PREDATOR_PREY, o.preset());
        assertEquals(Layout.SPIRAL, o.layout());
        assertEquals(ForceLaw.SWIRL, o.law());
        assertEquals(-42L, o.scene.seed);
        assertEquals(0.02, o.scene.timeStep, 0);
        assertEquals(800, o.width);
        assertEquals(600, o.height);
        assertEquals(3, o.stepsPerFrame());
        assertTrue(o.hideGui);
        assertEquals("ember", o.scene.palette);
        assertEquals(Path.of("m.txt"), o.matrixFile);
    }

    @Test
    void parsesThePhysicsLookAndOutputOptions() {
        Options o = Options.parse("--rmax", "0.05", "--beta=0.4", "--half-life", "0.2", "--force-scale", "10",
                "--style", "comet", "--type-layout", "sectors", "--particle-size", "0.004", "--trails",
                "--trail-persistence", "0.95", "--bloom", "--no-wrap", "--auto-dt", "--advanced", "--fullscreen",
                "--no-vsync", "--ui-scale", "1.5", "--threads", "3", "--record", "out", "--scene", "cells",
                "--palettes", "maps", "--warmup", "7", "--benchmark", "9");
        assertEquals(0.05, o.scene.interactionRadius, 0);
        assertEquals(0.4, o.scene.repulsionRadius, 0);
        assertEquals(0.2, o.scene.frictionHalfLife, 0);
        assertEquals(10, o.scene.forceScale, 0);
        assertEquals(RenderSettings.Style.COMET, o.style());
        assertEquals(TypeLayout.SECTORS, o.typeLayout());
        assertEquals(0.004f, o.scene.particleSize, 0);
        assertTrue(o.trails());
        assertEquals(0.95f, o.scene.trailPersistence, 0);
        assertTrue(o.bloom());
        assertFalse(o.wrap());
        assertTrue(o.autoTimeStep && o.advanced && o.fullscreen && !o.vsync);
        assertEquals(1.5f, o.uiScale, 0);
        assertEquals(3, o.threads);
        assertEquals(Path.of("out"), o.record);
        assertEquals("cells", o.sceneName);
        assertEquals(Path.of("maps"), o.paletteDir);
        assertEquals(7, o.warmupSteps);
        assertEquals(9, o.benchmarkSteps);
    }

    @Test
    void acceptsTheOlderNamesOfLawsPresetsLayoutsAndStyles() {
        Options o = Options.parse("--law", "rotator 90deg", "--preset", "Fully Random", "--layout", "color wheel",
                "--style", "old", "--type-layout", "onion");
        assertEquals(ForceLaw.ROTATOR, o.law());
        assertEquals(RulePreset.RANDOM, o.preset());
        assertEquals(Layout.COLOUR_WHEEL, o.layout());
        assertEquals(RenderSettings.Style.FLAT, o.style());
        assertEquals(TypeLayout.RINGS, o.typeLayout());
    }

    @Test
    void screenshotImpliesAFrameLimit() {
        assertEquals(300, Options.parse("--screenshot", "a.png").frames);
        assertEquals(5, Options.parse("--screenshot", "a.png", "--frames", "5").frames);
    }

    @Test
    void informationOptions() {
        assertTrue(Options.parse("--help").help);
        assertTrue(Options.parse("-h").help);
        assertTrue(Options.parse("--version").version);
        assertTrue(Options.parse("--list").list);
    }

    @Test
    void rejectsBadInput() {
        for (String[] bad : new String[][]{
                {"--types", "0"}, {"--types", "33"}, {"--particles", "many"}, {"--particles", "600000"},
                {"--preset", "nonsense"}, {"--law", "gravity-ish"}, {"--style", "fancy"}, {"--dt", "0"},
                {"--rmax", "0"}, {"--rmax", "NaN"}, {"--beta", "1"}, {"--half-life", "-1"}, {"--force-scale", "1e9"},
                {"--size", "800"}, {"--size", "10x10"}, {"--seed"}, {"--ui-scale", "9"}, {"--threads", "0"},
                {"--steps-per-frame", "11"}, {"--trail-persistence", "1"}, {"--particle-size", "1"}}) {
            assertThrows(IllegalArgumentException.class, () -> Options.parse(bad), String.join(" ", bad));
        }
        IllegalArgumentException e = assertThrows(IllegalArgumentException.class, () -> Options.parse("--frobnicate"));
        assertTrue(e.getMessage().contains("unknown option"), e.getMessage());
    }

    @Test
    void errorsNameTheOptionAndListTheChoices() {
        IllegalArgumentException e = assertThrows(IllegalArgumentException.class, () -> Options.parse("--types", "40"));
        assertTrue(e.getMessage().startsWith("--types"), e.getMessage());
        e = assertThrows(IllegalArgumentException.class, () -> Options.parse("--law", "nope"));
        assertTrue(e.getMessage().contains("--law") && e.getMessage().contains("rotator-attract"), e.getMessage());
    }

    @Test
    void usageNamesEveryChoiceAndOption() {
        for (RulePreset p : RulePreset.values()) {
            assertTrue(Options.USAGE.contains(p.label()), p.label());
        }
        for (ForceLaw l : ForceLaw.values()) {
            assertTrue(Options.USAGE.contains(l.label()), l.label());
        }
        for (Layout l : Layout.values()) {
            assertTrue(Options.USAGE.contains(l.label()), l.label());
        }
        for (TypeLayout l : TypeLayout.values()) {
            assertTrue(Options.USAGE.contains(l.label()), l.label());
        }
        for (RenderSettings.Style s : RenderSettings.Style.values()) {
            assertTrue(Options.USAGE.contains(s.label()), s.label());
        }
        for (String option : new String[]{"--particles", "--types", "--preset", "--matrix", "--layout", "--type-layout",
                "--scene", "--seed", "--law", "--rmax", "--beta", "--half-life", "--force-scale", "--dt", "--auto-dt",
                "--steps-per-frame", "--no-wrap", "--threads", "--style", "--palette", "--palettes", "--particle-size",
                "--trails", "--trail-persistence", "--bloom", "--size", "--ui-scale", "--fullscreen", "--no-vsync",
                "--hide-gui", "--advanced", "--frames", "--screenshot", "--record", "--benchmark", "--warmup",
                "--list", "--version", "--help"}) {
            assertTrue(Options.USAGE.contains(option), option);
        }
    }
}
