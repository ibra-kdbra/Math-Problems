package particlelife.gfx;

import particlelife.io.SafeFiles;
import particlelife.sim.Names;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.stream.Stream;

/** Finds the available palettes: one computed in code, the packaged files, and user files. */
public final class Palettes {

    /** Index of the palette files packaged in the jar. */
    public static final String INDEX = "palettes/index.txt";

    private Palettes() {
    }

    /** The built-in hue wheel followed by the packaged palette files, in index order. */
    public static List<ColourRamp> builtIn() {
        List<ColourRamp> list = new ArrayList<>();
        list.add(ColourRamp.hueWheel(36));
        list.add(ColourRamp.perceptual(36));
        for (String file : Assets.index(INDEX)) {
            list.add(ColourRamp.parse(baseName(file), Assets.text("palettes/" + file)));
        }
        return list;
    }

    /** Most palette files read from one directory. */
    public static final int MAX_FILES = 256;
    /** Largest palette file, in bytes. */
    public static final long MAX_FILE_BYTES = 256 * 1024;

    /**
     * Every *.map file in a directory, sorted by name. At most {@value #MAX_FILES} files of at most
     * {@value #MAX_FILE_BYTES} bytes are read; a file that is too large, not text or not a palette
     * stops the loading with a message naming it.
     */
    public static List<ColourRamp> fromDirectory(Path dir) {
        List<ColourRamp> list = new ArrayList<>();
        if (!Files.isDirectory(dir)) {
            throw new IllegalArgumentException(dir + " is not a directory");
        }
        try (Stream<Path> files = Files.list(dir)) {
            List<Path> maps = files
                    .filter(p -> p.getFileName().toString().toLowerCase(Locale.ROOT).endsWith(".map"))
                    .sorted()
                    .toList();
            if (maps.size() > MAX_FILES) {
                throw new IllegalArgumentException(dir + " holds " + maps.size() + " palette files, at most "
                        + MAX_FILES + " are read");
            }
            for (Path p : maps) {
                String name = baseName(p.getFileName().toString());
                try {
                    list.add(ColourRamp.parse(name, SafeFiles.readText(p, MAX_FILE_BYTES)));
                } catch (IllegalArgumentException e) {
                    throw new IllegalArgumentException(p + ": " + e.getMessage(), e);
                }
            }
        } catch (IOException e) {
            throw new UncheckedIOException("cannot read palettes from " + dir + ": " + e.getMessage(), e);
        }
        return list;
    }

    /**
     * Index of the palette with the given name, or -1. Case, spaces, dashes and a trailing ".map"
     * do not matter: "RainbowSmooth12.map", "rainbow smooth 12" and "rainbow-smooth-12" agree.
     */
    public static int find(List<ColourRamp> palettes, String name) {
        String wanted = Names.squash(name.toLowerCase(Locale.ROOT).endsWith(".map")
                ? name.substring(0, name.length() - 4) : name);
        for (int i = 0; i < palettes.size(); i++) {
            if (Names.squash(palettes.get(i).name()).equals(wanted)) {
                return i;
            }
        }
        return -1;
    }

    static String baseName(String file) {
        int dot = file.lastIndexOf('.');
        return dot > 0 ? file.substring(0, dot) : file;
    }
}
