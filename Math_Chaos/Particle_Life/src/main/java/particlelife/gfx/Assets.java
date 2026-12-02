package particlelife.gfx;

import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Text files packaged with the program (shaders, palettes). They live in src/main/resources and
 * end up inside the application jar, so the program works from any working directory.
 */
public final class Assets {

    private Assets() {
    }

    /** Whether a resource exists, e.g. {@code exists("shaders/particle.vert")}. */
    public static boolean exists(String path) {
        return Assets.class.getClassLoader().getResource(path) != null;
    }

    /**
     * Reads a resource as UTF-8 text with Unix line endings.
     *
     * @throws UncheckedIOException wrapping a {@link FileNotFoundException} that names the path
     *                              when the resource is missing
     */
    public static String text(String path) {
        try (InputStream in = Assets.class.getClassLoader().getResourceAsStream(path)) {
            if (in == null) {
                throw new FileNotFoundException("resource '" + path + "' was not found on the classpath"
                        + " (it should be packaged from src/main/resources)");
            }
            return new String(in.readAllBytes(), StandardCharsets.UTF_8).replace("\r\n", "\n");
        } catch (IOException e) {
            throw new UncheckedIOException(e.getMessage(), e);
        }
    }

    /**
     * The entries of an index file: one name per line, blank lines and lines starting with '#'
     * skipped. Directories inside a jar cannot be listed portably, hence the index.
     */
    public static List<String> index(String path) {
        List<String> names = new ArrayList<>();
        for (String line : text(path).split("\n")) {
            String name = line.strip();
            if (!name.isEmpty() && !name.startsWith("#")) {
                names.add(name);
            }
        }
        return names;
    }
}
