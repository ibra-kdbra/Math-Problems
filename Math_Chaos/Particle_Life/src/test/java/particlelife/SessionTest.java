package particlelife;

import org.junit.jupiter.api.Test;
import particlelife.gfx.Palettes;
import particlelife.sim.RuleMatrix;
import particlelife.sim.RulePreset;
import particlelife.sim.RuleText;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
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
}
