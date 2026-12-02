package particlelife.io;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SafeFilesTest {

    @Test
    void readsUtf8TextAndDropsAByteOrderMark(@TempDir Path dir) throws IOException {
        Path f = dir.resolve("a.txt");
        Files.write(f, "﻿grün 1.5\n".getBytes(StandardCharsets.UTF_8));
        assertEquals("grün 1.5\n", SafeFiles.readText(f, 100));
    }

    @Test
    void refusesMissingFilesDirectoriesAndLargeFiles(@TempDir Path dir) throws IOException {
        IOException missing = assertThrows(IOException.class, () -> SafeFiles.readText(dir.resolve("nope"), 100));
        assertTrue(missing.getMessage().contains("does not exist"), missing.getMessage());
        IOException directory = assertThrows(IOException.class, () -> SafeFiles.readText(dir, 100));
        assertTrue(directory.getMessage().contains("not a regular file"), directory.getMessage());
        Path big = dir.resolve("big.txt");
        Files.write(big, new byte[101]);
        IOException large = assertThrows(IOException.class, () -> SafeFiles.readText(big, 100));
        assertTrue(large.getMessage().contains("too large") && large.getMessage().contains("101"), large.getMessage());
        Files.write(big, "x".repeat(100).getBytes(StandardCharsets.UTF_8));
        assertEquals(100, SafeFiles.readText(big, 100).length(), "the limit itself is allowed");
    }

    @Test
    void refusesBinaryData(@TempDir Path dir) throws IOException {
        Path invalid = dir.resolve("invalid.txt");
        Files.write(invalid, new byte[]{'a', (byte) 0xc3, 0x28});
        IOException e = assertThrows(IOException.class, () -> SafeFiles.readText(invalid, 100));
        assertTrue(e.getMessage().contains("not valid UTF-8"), e.getMessage());
        Path nul = dir.resolve("nul.txt");
        Files.write(nul, new byte[]{'a', 0, 'b'});
        e = assertThrows(IOException.class, () -> SafeFiles.readText(nul, 100));
        assertTrue(e.getMessage().contains("not a text file"), e.getMessage());
    }

    @Test
    void writesAtomicallyAndReplaces(@TempDir Path dir) throws IOException {
        Path f = dir.resolve("sub").resolve("out.txt");
        SafeFiles.writeText(f, "first");
        SafeFiles.writeText(f, "second");
        assertEquals("second", Files.readString(f));
        try (var files = Files.list(f.getParent())) {
            assertEquals(1, files.count(), "no temporary file is left behind");
        }
    }

    @Test
    void unusedFindsAFreeName(@TempDir Path dir) throws IOException {
        assertEquals(dir.resolve("shot.png"), SafeFiles.unused(dir, "shot", ".png"));
        Files.writeString(dir.resolve("shot.png"), "x");
        assertEquals(dir.resolve("shot-2.png"), SafeFiles.unused(dir, "shot", ".png"));
        Files.writeString(dir.resolve("shot-2.png"), "x");
        assertEquals(dir.resolve("shot-3.png"), SafeFiles.unused(dir, "shot", ".png"));
        assertFalse(Files.exists(SafeFiles.unused(dir, "shot", ".png")));
    }
}
