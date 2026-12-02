package particlelife;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.io.TempDir;
import particlelife.gfx.Palettes;
import particlelife.io.Scene;
import particlelife.sim.CursorShape;
import particlelife.sim.ForceLaw;
import particlelife.sim.Layout;
import particlelife.sim.TypeLayout;
import particlelife.sim.RuleMatrix;
import particlelife.sim.RulePreset;
import particlelife.sim.RuleText;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** The actions behind the panel and the keys, without a window. */
class SessionTest {

    private static Session session(String... args) {
        return new Session(Options.parse(args), null, Palettes.builtIn(), 99);
    }

    @Test
    void pasteAndCopyUseTheTextFormat() {
        try (Session s = session("--particles", "300", "--types", "3")) {
            StringBuilder clipboard = new StringBuilder("0.5 -0.5\n0.25 1");
            s.setClipboard(new Session.Clipboard() {
                @Override
                public String get() {
                    return clipboard.toString();
                }

                @Override
                public void set(String text) {
                    clipboard.setLength(0);
                    clipboard.append(text);
                }
            });
            s.pasteMatrix();
            assertEquals(2, s.sim.typeCount(), "pasting a 2x2 matrix sets two types");
            for (int i = 0; i < s.sim.count(); i++) {
                assertTrue(s.sim.type(i) < 2);
            }
            s.nudgeRule(0, 0, 0.2);
            s.nudgeRule(1, 1, 0.2);
            s.copyMatrix();
            assertEquals("0.700000 -0.500000\n0.250000 1.000000\n", clipboard.toString(), "clamped to 1");

            clipboard.setLength(0);
            clipboard.append("1 2 3");
            s.pasteMatrix();
            assertEquals(2, s.sim.typeCount(), "an invalid paste changes nothing");
            assertTrue(s.message().contains("no square matrix"));
        }
    }

    @Test
    void cyclingWrapsAroundAndApplies() {
        try (Session s = session("--particles", "200", "--preset", "zero")) {
            assertEquals(new RuleMatrix(6), s.sim.rules());
            s.cyclePreset(-1); // zero is the last preset, so -1 goes to cells
            assertEquals(RulePreset.CELLS, s.preset);
            assertNotEquals(new RuleMatrix(6), s.sim.rules());
            s.cyclePreset(2);
            assertEquals(RulePreset.RANDOM, s.preset);
            int palettes = s.palettes.size();
            for (int k = 0; k < palettes; k++) {
                s.cyclePalette(1);
            }
            assertEquals(0, s.render.palette, "a full cycle returns to the first palette");
        }
    }

    @Test
    void matrixFromAFileSetsTheTypeCount() {
        RuleMatrix m = RuleText.parse("1 0 0\n0 1 0\n0 0 1");
        try (Session s = new Session(Options.parse("--particles", "100", "--types", "7"), m, Palettes.builtIn(), 1)) {
            assertEquals(3, s.sim.typeCount());
            assertEquals(m, s.sim.rules());
        }
    }

    @Test
    void singleStepAdvancesExactlyOnce() {
        try (Session s = session("--particles", "100", "--steps-per-frame", "4")) {
            s.advance();
            assertEquals(4, s.sim.steps());
            s.stepOnce();
            s.advance();
            s.advance();
            assertEquals(5, s.sim.steps());
            assertTrue(s.paused);
        }
    }

    @Test
    void automaticTimeStepFollowsTheFrameTimeWithinLimits() {
        try (Session s = session("--particles", "100", "--dt", "0.02", "--steps-per-frame", "2")) {
            assertEquals(0.02, s.params.timeStep(), 0);
            s.setAutoTimeStep(true);
            s.advance(0.02);
            assertEquals(0.01, s.params.timeStep(), 1e-15, "frame time divided by the steps per frame");
            s.advance(1.0);
            assertEquals(Session.AUTO_DT_MAX, s.params.timeStep(), 0);
            s.advance(1e-6);
            assertEquals(Session.AUTO_DT_MIN, s.params.timeStep(), 0);
            assertEquals(0.02, s.manualTimeStep(), 0);
            s.setAutoTimeStep(false);
            assertEquals(0.02, s.params.timeStep(), 0, "the fixed step comes back");
            s.advance(0.5);
            assertEquals(0.02, s.params.timeStep(), 0, "a fixed step ignores the frame time");
        }
    }

    @Test
    void automaticTimeStepCanStartFromTheCommandLine() {
        try (Session s = session("--particles", "50", "--auto-dt")) {
            assertTrue(s.autoTimeStep());
            double before = s.sim.time();
            s.advance(1.0 / 60);
            assertEquals(1.0 / 60, s.sim.time() - before, 1e-12, "one step of the frame time");
        }
    }

    @Test
    void optionsReachTheSessionAndTheRenderSettings() {
        try (Session s = session("--particles", "64", "--rmax", "0.06", "--beta", "0.4", "--half-life", "0.1",
                "--force-scale", "7", "--no-wrap", "--style", "comet", "--bloom", "--trails", "--particle-size", "0.003",
                "--trail-persistence", "0.8", "--palette", "okabe-ito", "--advanced", "--type-layout", "balanced",
                "--layout", "rainbow-ring", "--types", "4")) {
            assertEquals(0.06, s.params.interactionRadius(), 0);
            assertEquals(0.4, s.params.repulsionRadius(), 0);
            assertEquals(0.1, s.params.frictionHalfLife(), 0);
            assertEquals(7, s.params.forceScale(), 0);
            assertFalse(s.params.wrap());
            assertEquals(particlelife.gfx.RenderSettings.Style.COMET, s.render.style);
            assertTrue(s.render.bloom && s.render.trails);
            assertEquals(0.003f, s.render.radius, 0);
            assertEquals(0.8f, s.render.trailPersistence, 0);
            assertEquals("okabe-ito", s.palette().name());
            assertTrue(s.advanced);
            assertEquals(TypeLayout.BALANCED, s.typeLayout);
            assertEquals(Layout.RAINBOW_RING, s.layout);
            assertEquals(4, s.sim.typeCount());
        }
    }

    @Test
    void anUnknownPaletteListsTheAvailableOnes() {
        IllegalArgumentException e = org.junit.jupiter.api.Assertions.assertThrows(IllegalArgumentException.class,
                () -> session("--palette", "plaid"));
        assertTrue(e.getMessage().contains("plaid") && e.getMessage().contains("okabe-ito"), e.getMessage());
    }

    @Test
    void cyclingShapesTypeLayoutsAndToggles() {
        try (Session s = session("--particles", "200")) {
            assertEquals(CursorShape.CIRCLE, s.cursorShape);
            s.cycleShape(1);
            assertEquals(CursorShape.SQUARE, s.cursorShape);
            s.cycleShape(-2);
            assertEquals(CursorShape.EVERYTHING, s.cursorShape);
            s.cycleTypeLayout(1);
            assertEquals(TypeLayout.BALANCED, s.typeLayout);
            int[] h = s.sim.typeHistogram();
            assertTrue(Math.abs(h[0] - h[5]) <= 1, "balanced types are applied at once");
            assertFalse(s.advanced);
            s.toggleAdvanced();
            assertTrue(s.advanced);
            s.toggleBloom();
            assertTrue(s.render.bloom);
            s.cycleLaw(-1);
            assertEquals(ForceLaw.PLANETS, s.params.law());
            s.cycleLaw(1);
            assertEquals(ForceLaw.CLASSIC, s.params.law());
        }
    }

    @Test
    void aSavedSceneReproducesTheSameSystem(@TempDir Path dir) throws IOException {
        Path file = dir.resolve("run.scene");
        double[] xs;
        RuleMatrix saved;
        try (Session a = session("--particles", "400", "--types", "4", "--preset", "chains-3", "--law", "swirl",
                "--rmax", "0.05", "--style", "ring")) {
            a.nudgeRule(1, 2, 0.2);
            saved = a.sim.rules();
            assertTrue(a.saveScene(file));
            assertTrue(a.message().contains("saved"));
        }
        Scene scene = Scene.parse(Files.readString(file));
        assertEquals(400, scene.particles);
        assertEquals(saved, scene.matrix, "scenes keep the matrix at full precision");
        try (Session b = session("--particles", "10", "--types", "2")) {
            assertTrue(b.loadScene(file.toString()));
            assertEquals(400, b.sim.count());
            assertEquals(4, b.sim.typeCount());
            assertEquals(saved, b.sim.rules());
            assertEquals(ForceLaw.SWIRL, b.params.law());
            assertEquals(0.05, b.params.interactionRadius(), 0);
            assertEquals(particlelife.gfx.RenderSettings.Style.RING, b.render.style);
            assertEquals(99L, b.seed);
            xs = new double[]{b.sim.x(0), b.sim.x(399)};
            // loading twice gives the same particles
            b.sim.step();
            b.loadScene(file.toString());
            assertEquals(xs[0], b.sim.x(0), 0);
            assertEquals(xs[1], b.sim.x(399), 0);
            assertEquals(0, b.sim.steps());
        }
    }

    @Test
    void aPackagedSceneGivesTheSameSystemAsTheCommandLine() throws IOException {
        Options o = Options.parse("--scene", "snakes");
        Launcher.loadScene(o);
        try (Session fromOptions = new Session(o, null, Palettes.builtIn(), o.scene.seed);
             Session loaded = session("--particles", "50")) {
            assertTrue(loaded.loadScene("snakes"));
            assertEquals(fromOptions.sim.count(), loaded.sim.count());
            assertEquals(fromOptions.sim.rules(), loaded.sim.rules());
            for (int i = 0; i < 100; i++) {
                assertEquals(fromOptions.sim.x(i), loaded.sim.x(i), 0);
                assertEquals(fromOptions.sim.type(i), loaded.sim.type(i));
            }
        }
    }

    @Test
    void loadingFailuresAreReportedNotThrown(@TempDir Path dir) throws IOException {
        try (Session s = session("--particles", "50")) {
            assertFalse(s.loadScene("   "));
            assertTrue(s.message().contains("enter the name"));
            assertFalse(s.loadScene(dir.resolve("absent.scene").toString()));
            assertTrue(s.message().contains("cannot load") && s.message().contains("does not exist"), s.message());
            Path bad = dir.resolve("bad.scene");
            Files.writeString(bad, "particles = lots\n");
            assertFalse(s.loadScene(bad.toString()));
            assertTrue(s.message().contains("line 1"), s.message());
            assertEquals(50, s.sim.count(), "a failed load changes nothing");
            Path file = Files.writeString(dir.resolve("plain.txt"), "x");
            assertFalse(s.saveScene(file.resolve("inside.scene")), "a file cannot hold a scene");
            assertTrue(s.message().contains("cannot save"), s.message());
        }
    }

    @Test
    void pastingRejectsHugeEntriesWithAReason() {
        try (Session s = session("--particles", "50", "--types", "2")) {
            s.setClipboard(new Session.Clipboard() {
                @Override
                public String get() {
                    return "0 0\n0 99";
                }

                @Override
                public void set(String text) {
                    // not used
                }
            });
            s.pasteMatrix();
            assertTrue(s.message().contains("cannot paste") && s.message().contains("outside"), s.message());
            assertEquals(2, s.sim.typeCount());
        }
    }
}
