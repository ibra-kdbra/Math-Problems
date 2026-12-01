package particlelife.gui;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashSet;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ShortcutsTest {

    @Test
    void everyRowHasKeysAndADescription() {
        Set<String> keys = new HashSet<>();
        for (Shortcuts.Group group : Shortcuts.ALL) {
            assertFalse(group.title().isBlank());
            assertFalse(group.rows().length == 0);
            for (String[] row : group.rows()) {
                assertTrue(row.length == 2 && !row[0].isBlank() && !row[1].isBlank());
                assertTrue(keys.add(row[0]), "listed twice: " + row[0]);
            }
        }
    }

    @Test
    void theReadmeMentionsEveryListedKey() throws IOException {
        String readme = Files.readString(Path.of("README.md"));
        for (Shortcuts.Group group : Shortcuts.ALL) {
            if (group.title().equals("Mouse")) {
                continue; // described in words
            }
            for (String[] row : group.rows()) {
                for (String key : row[0].split("[,/]")) {
                    String k = key.strip();
                    if (!k.isEmpty() && !k.contains(" ")) {
                        // keys are written in code spans, like `Y` or `ctrl+s`
                        assertTrue(readme.toLowerCase(java.util.Locale.ROOT).contains("`" + k.toLowerCase(java.util.Locale.ROOT) + "`")
                                || (k.length() == 1 && readme.contains("`" + k + "`")), "README does not mention `" + k + "`");
                    }
                }
            }
        }
    }
}
