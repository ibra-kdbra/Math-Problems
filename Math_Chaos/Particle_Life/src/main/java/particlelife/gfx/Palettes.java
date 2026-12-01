package particlelife.gfx;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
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
        for (String file : Assets.index(INDEX)) {
            list.add(ColourRamp.parse(baseName(file), Assets.text("palettes/" + file)));
        }
        return list;
    }

    /** Every *.map file in a directory, sorted by name. */
    public static List<ColourRamp> fromDirectory(Path dir) {
        List<ColourRamp> list = new ArrayList<>();
        try (Stream<Path> files = Files.list(dir)) {
            List<Path> maps = files
                    .filter(p -> p.getFileName().toString().toLowerCase(Locale.ROOT).endsWith(".map"))
                    .sorted()
                    .toList();
            for (Path p : maps) {
                String name = baseName(p.getFileName().toString());
                list.add(ColourRamp.parse(name, Files.readString(p, StandardCharsets.UTF_8)));
            }
        } catch (IOException e) {
            throw new UncheckedIOException("cannot read palettes from " + dir + ": " + e.getMessage(), e);
        }
        return list;
    }

    /** Index of the palette with the given name (ignoring case), or -1. */
    public static int find(List<ColourRamp> palettes, String name) {
        for (int i = 0; i < palettes.size(); i++) {
            if (palettes.get(i).name().equalsIgnoreCase(name)) {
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
