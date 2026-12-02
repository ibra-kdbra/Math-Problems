package particlelife.sim;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class NamesTest {

    @Test
    void squashKeepsLettersAndDigitsOnly() {
        assertEquals("particlelifer2", Names.squash("Particle Life / r^2"));
        assertEquals("rainbowsmooth12", Names.squash("RainbowSmooth12"));
        assertEquals("", Names.squash(" - / "));
    }

    @Test
    void findsLabelsAndAliasesIgnoringCaseAndPunctuation() {
        assertEquals(RulePreset.RANDOM, Names.find(RulePreset.values(), "FULLY RANDOM", "preset"));
        assertEquals(RulePreset.RANDOM, Names.find(RulePreset.values(), "fully-random", "preset"));
        assertEquals(RulePreset.CHAINS_2, Names.find(RulePreset.values(), "chains 2", "preset"));
        assertEquals(RulePreset.CHAINS, Names.find(RulePreset.values(), "Chains", "preset"));
        assertEquals(Layout.COLOUR_WHEEL, Names.find(Layout.values(), "color wheel", "layout"));
        assertEquals(Layout.COLOUR_WHEEL, Names.find(Layout.values(), "colour-wheel", "layout"));
    }

    @Test
    void unknownNamesListTheChoices() {
        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> Names.find(CursorShape.values(), "triangle", "cursor shape"));
        assertTrue(e.getMessage().contains("unknown cursor shape 'triangle'"), e.getMessage());
        assertTrue(e.getMessage().contains("circle, square, infinity"), e.getMessage());
        assertNull(Names.tryFind(CursorShape.values(), "triangle"));
        assertNull(Names.tryFind(CursorShape.values(), ""));
        assertNull(Names.tryFind(CursorShape.values(), null));
    }

    @Test
    void everyLabelAndAliasOfEveryEnumResolvesToItself() {
        check(RulePreset.values());
        check(Layout.values());
        check(TypeLayout.values());
        check(ForceLaw.values());
        check(CursorShape.values());
        check(particlelife.gfx.RenderSettings.Style.values());
        check(particlelife.gui.Tool.values());
    }

    private static <T extends Named> void check(T[] values) {
        for (T v : values) {
            assertEquals(v, Names.find(values, v.label(), "x"), v.label());
            for (String alias : v.aliases()) {
                assertEquals(v, Names.find(values, alias, "x"), alias);
            }
        }
        // no two values share a name
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (T v : values) {
            assertTrue(seen.add(Names.squash(v.label())), "duplicate " + v.label());
            for (String alias : v.aliases()) {
                assertTrue(seen.add(Names.squash(alias)), "duplicate " + alias);
            }
        }
    }
}
