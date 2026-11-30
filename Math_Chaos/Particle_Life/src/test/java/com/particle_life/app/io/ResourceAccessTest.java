package com.particle_life.app.io;

import org.junit.jupiter.api.Test;

import java.io.FileNotFoundException;
import java.io.UncheckedIOException;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.*;

class ResourceAccessTest {

    @Test
    void listsShaderFiles() throws Exception {
        List<String> names = ResourceAccess.listFiles("shaders").stream()
                .map(p -> p.getFileName().toString())
                .collect(Collectors.toList());
        assertTrue(names.contains("shaders.yaml"), names.toString());
        assertTrue(names.contains("default.vert"), names.toString());
        assertTrue(names.contains("default.geom"), names.toString());
        assertTrue(names.contains("default.frag"), names.toString());
    }

    @Test
    void listsPaletteFiles() throws Exception {
        List<Path> files = ResourceAccess.listFiles("palettes");
        assertEquals(4, files.size(), files.toString());
    }

    @Test
    void readsTextFile() {
        String yaml = ResourceAccess.readTextFile("shaders/shaders.yaml");
        assertTrue(yaml.contains("vertex"), yaml);
        assertFalse(yaml.contains("\r"));
    }

    @Test
    void missingDirectoryGivesReadableError() {
        FileNotFoundException e = assertThrows(FileNotFoundException.class,
                () -> ResourceAccess.listFiles("no_such_directory"));
        assertTrue(e.getMessage().contains("'no_such_directory' was not found on the classpath"), e.getMessage());
    }

    @Test
    void missingFileGivesReadableError() {
        UncheckedIOException e = assertThrows(UncheckedIOException.class,
                () -> ResourceAccess.readTextFile("shaders/no_such_shader.vert"));
        assertTrue(e.getMessage().contains("'shaders/no_such_shader.vert' was not found"), e.getMessage());
    }
}
