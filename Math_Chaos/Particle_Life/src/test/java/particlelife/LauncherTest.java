package particlelife;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import particlelife.sim.ForceLaw;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class LauncherTest {

    @Test
    void listingNamesEveryKindOfChoice() {
        String text = Launcher.listing(Options.parse());
        for (String word : new String[]{"matrix presets:", "chains-2", "layouts:", "rainbow-spiral", "type layouts:",
                "more-of-first", "force laws:", "rotator-attract", "styles:", "comet", "cursor shapes:", "infinity",
                "palettes:", "okabe-ito", "scenes:", "hunters"}) {
            assertTrue(text.contains(word), word);
        }
    }

    @Test
    void aPackagedSceneIsLaidUnderTheCommandLine() throws IOException {
        Options o = Options.parse("--scene", "hunters", "--particles", "123", "--law", "swirl");
        Launcher.loadScene(o);
        assertEquals(123, o.particles(), "the command line wins");
        assertEquals(ForceLaw.SWIRL, o.law());
        assertEquals(5, o.types(), "the scene fills in what the command line leaves open");
        assertTrue(o.trails());
        assertEquals(11L, o.scene.seed);
    }

    @Test
    void aSceneFileIsReadAndValidated(@TempDir Path dir) throws IOException {
        Path good = dir.resolve("mine.scene");
        Files.writeString(good, "types = 2\nmatrix = 0.5 0 ; 0 0.5\n");
        Options o = Options.parse("--scene", good.toString());
        Launcher.loadScene(o);
        assertEquals(2, o.types());
        assertEquals(2, o.scene.matrix.size());

        Path bad = dir.resolve("bad.scene");
        Files.writeString(bad, "types = 2\nspeed = 3\n");
        Options b = Options.parse("--scene", bad.toString());
        IllegalArgumentException e = assertThrows(IllegalArgumentException.class, () -> Launcher.loadScene(b));
        assertTrue(e.getMessage().contains("bad.scene") && e.getMessage().contains("line 2"), e.getMessage());

        Options missing = Options.parse("--scene", dir.resolve("nothing").toString());
        IOException m = assertThrows(IOException.class, () -> Launcher.loadScene(missing));
        assertTrue(m.getMessage().contains("neither a packaged scene") && m.getMessage().contains("cells"), m.getMessage());
    }

    @Test
    void versionConstantMatchesTheBuildFile() throws IOException {
        String gradle = Files.readString(Path.of("build.gradle"));
        assertTrue(gradle.contains("version = '" + Options.VERSION + "'"), "build.gradle version vs Options.VERSION");
    }
}
