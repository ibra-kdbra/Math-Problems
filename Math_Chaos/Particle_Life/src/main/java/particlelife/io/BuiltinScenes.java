package particlelife.io;

import particlelife.gfx.Assets;
import particlelife.sim.Names;

import java.util.ArrayList;
import java.util.List;

/** The scenes packaged with the program (src/main/resources/scenes), listed in index.txt. */
public final class BuiltinScenes {

    /** Index of the scene files packaged in the jar. */
    public static final String INDEX = "scenes/index.txt";

    private BuiltinScenes() {
    }

    /** Names of the packaged scenes, in menu order. */
    public static List<String> names() {
        List<String> names = new ArrayList<>();
        for (String file : Assets.index(INDEX)) {
            names.add(baseName(file));
        }
        return names;
    }

    /** The packaged scene with that name (case, spaces and dashes do not matter), or null. */
    public static Scene find(String name) {
        String wanted = Names.squash(name);
        for (String file : Assets.index(INDEX)) {
            if (Names.squash(baseName(file)).equals(wanted)) {
                return Scene.parse(Assets.text("scenes/" + file));
            }
        }
        return null;
    }

    private static String baseName(String file) {
        int dot = file.lastIndexOf('.');
        return dot > 0 ? file.substring(0, dot) : file;
    }
}
