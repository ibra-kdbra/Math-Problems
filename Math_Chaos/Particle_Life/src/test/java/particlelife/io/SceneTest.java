package particlelife.io;

import org.junit.jupiter.api.Test;
import particlelife.gfx.RenderSettings;
import particlelife.sim.ForceLaw;
import particlelife.sim.Layout;
import particlelife.sim.RuleMatrix;
import particlelife.sim.RulePreset;
import particlelife.sim.TypeLayout;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SceneTest {

    private static final String FULL = String.join("\n",
            "# everything",
            "particles = 1234",
            "types = 3",
            "seed = -5",
            "preset = chains-2",
            "layout = rainbow ring",
            "type-layout = onion",
            "law = rotator attr",
            "dt = 0.02",
            "steps-per-frame = 2",
            "rmax = 0.05",
            "beta = 0.25",
            "half-life = 0.1",
            "force-scale = 12.5",
            "wrap = off",
            "palette = okabe-ito",
            "style = speed fade",
            "particle-size = 0.004",
            "trails = on",
            "trail-persistence = 0.7",
            "bloom = yes",
            "matrix = 1 0.5 0 ; -0.5 1 0.25 ; 0 0 1",
            "");

    @Test
    void parsesEveryKey() {
        Scene s = Scene.parse(FULL);
        assertEquals(1234, s.particles);
        assertEquals(3, s.types);
        assertEquals(-5L, s.seed);
        assertEquals(RulePreset.CHAINS_2, s.preset);
        assertEquals(Layout.RAINBOW_RING, s.layout);
        assertEquals(TypeLayout.RINGS, s.typeLayout);
        assertEquals(ForceLaw.ROTATOR_ATTRACT, s.law);
        assertEquals(0.02, s.timeStep, 0);
        assertEquals(2, s.stepsPerFrame);
        assertEquals(0.05, s.interactionRadius, 0);
        assertEquals(0.25, s.repulsionRadius, 0);
        assertEquals(0.1, s.frictionHalfLife, 0);
        assertEquals(12.5, s.forceScale, 0);
        assertEquals(false, s.wrap);
        assertEquals("okabe-ito", s.palette);
        assertEquals(RenderSettings.Style.SPEED_FADE, s.style);
        assertEquals(0.004f, s.particleSize, 0);
        assertEquals(true, s.trails);
        assertEquals(0.7f, s.trailPersistence, 0);
        assertEquals(true, s.bloom);
        assertEquals(RuleMatrix.of(new double[]{1, 0.5, 0}, new double[]{-0.5, 1, 0.25}, new double[]{0, 0, 1}), s.matrix);
    }

    @Test
    void formatAndParseRoundTrip() {
        Scene s = Scene.parse(FULL);
        Scene again = Scene.parse(s.format());
        assertEquals(s.format(), again.format());
        assertEquals(s.matrix, again.matrix);
        assertEquals(s.particleSize, again.particleSize, 0);
        assertEquals(s.timeStep, again.timeStep, 0);
    }

    @Test
    void emptyAndCommentOnlyScenesLeaveEverythingOpen() {
        Scene s = Scene.parse("# nothing\n\n   \n");
        assertNull(s.particles);
        assertNull(s.matrix);
        assertNull(s.law);
        assertEquals("# Particle Life scene\n", s.format());
    }

    @Test
    void errorsNameTheLine() {
        for (String[] bad : new String[][]{
                {"particles = 5\ntypes 3\n", "line 2: expected 'key = value'"},
                {"colour = red\n", "line 1: unknown key 'colour'"},
                {"seed = 1\nseed = 2\n", "line 2: 'seed' is given twice (first on line 1)"},
                {"\n\nparticles = lots\n", "line 3: particles needs an integer"},
                {"particles = 9999999\n", "line 1: particles must lie in"},
                {"types = 0\n", "line 1: types must lie in"},
                {"rmax = 0\n", "line 1: rmax must lie in"},
                {"rmax = NaN\n", "line 1: rmax must lie in"},
                {"beta = 1\n", "line 1: beta must lie in"},
                {"dt = 5\n", "line 1: dt must lie in"},
                {"wrap = maybe\n", "line 1: wrap needs on or off"},
                {"law = antigravity\n", "line 1: unknown force law 'antigravity'"},
                {"matrix = 1 2 3\n", "line 1: 3 numbers do not fill a square matrix"},
                {"matrix = 1e999\n", "line 1: entry 1"},
                {"palette = \n", "line 1: palette needs 1 to 64 characters"},
        }) {
            IllegalArgumentException e = assertThrows(IllegalArgumentException.class, () -> Scene.parse(bad[0]));
            assertTrue(e.getMessage().contains(bad[1]), "'" + bad[0].strip() + "' gave: " + e.getMessage());
        }
    }

    @Test
    void keysAreCaseInsensitiveAndBooleansHaveSeveralSpellings() {
        Scene s = Scene.parse("TRAILS = TRUE\nBloom = 0\nwrap = No\n");
        assertEquals(true, s.trails);
        assertEquals(false, s.bloom);
        assertEquals(false, s.wrap);
    }

    @Test
    void overlayPrefersTheOverridingScene() {
        Scene top = Scene.parse("particles = 10\nlaw = swirl\n");
        Scene base = Scene.parse("particles = 99\ntypes = 4\nlaw = planets\nbloom = on\n");
        Scene merged = top.overlay(base);
        assertEquals(10, merged.particles);
        assertEquals(4, merged.types);
        assertEquals(ForceLaw.SWIRL, merged.law);
        assertEquals(true, merged.bloom);
        assertNull(merged.seed);
    }

    @Test
    void packagedScenesAreValidAndDistinct() {
        java.util.List<String> names = BuiltinScenes.names();
        assertTrue(names.size() >= 6, names.toString());
        java.util.Set<String> formats = new java.util.HashSet<>();
        for (String name : names) {
            Scene s = BuiltinScenes.find(name);
            assertTrue(s != null && s.seed != null && s.preset != null, name + " names a seed and a preset");
            assertTrue(formats.add(s.format()), name + " differs from the others");
        }
        assertEquals(BuiltinScenes.find("cells").format(), BuiltinScenes.find("CELLS").format());
        assertNull(BuiltinScenes.find("no such scene"));
        assertFalse(names.contains(""));
    }
}
