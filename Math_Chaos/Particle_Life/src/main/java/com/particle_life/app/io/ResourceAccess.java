package com.particle_life.app.io;

import java.io.BufferedReader;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.FileSystem;
import java.nio.file.FileSystemAlreadyExistsException;
import java.nio.file.FileSystems;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Collections;
import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Reads the files in <code>src/main/resources</code> (shaders, palettes) from the classpath.
 * They are packed into the application JAR by the Gradle build; <code>./gradlew run</code>
 * puts them on the classpath directly.
 */
public class ResourceAccess {

    /**
     * @param path must not start with "/" or "./", e.g. "textures/image.png", "settings.properties", ...
     * @throws FileNotFoundException if there is no such resource on the classpath
     */
    public static InputStream getInputStream(String path) throws FileNotFoundException {
        InputStream inputStream = ClassLoader.getSystemClassLoader().getResourceAsStream(path);
        if (inputStream == null) {
            throw new FileNotFoundException(missingMessage("file", path));
        }
        return inputStream;
    }

    /**
     * @param path must not start with "/" or "./"
     * @return the file's lines joined with "\n"
     * @throws UncheckedIOException if the resource is missing or cannot be read
     */
    public static String readTextFile(String path) {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(getInputStream(path), StandardCharsets.UTF_8))) {
            return reader.lines().collect(Collectors.joining("\n"));
        } catch (IOException e) {
            throw new UncheckedIOException(e.getMessage(), e);
        }
    }

    /**
     * @param directory must not start with "/" or "./", e.g. "textures", "assets/music", ...
     * @return the files directly inside the directory
     * @throws FileNotFoundException if there is no such directory on the classpath
     */
    public static List<Path> listFiles(String directory) throws IOException, URISyntaxException {
        URL url = ClassLoader.getSystemClassLoader().getResource(directory);
        if (url == null) {
            throw new FileNotFoundException(missingMessage("directory", directory));
        }
        URI uri = url.toURI();

        Path path;
        if (uri.getScheme().equals("jar")) {
            path = jarFileSystem(uri).getPath(directory);
        } else {
            path = Paths.get(uri);
        }

        try (Stream<Path> files = Files.walk(path, 1)) {
            return files
                    .skip(1)  // first entry is just the directory
                    .collect(Collectors.toList());
        }
    }

    /**
     * Opens the file system of the JAR that contains <code>uri</code>, or returns the one
     * that is already open (several resource directories are listed from the same JAR).
     */
    private static FileSystem jarFileSystem(URI uri) throws IOException {
        try {
            return FileSystems.newFileSystem(uri, Collections.emptyMap());
        } catch (FileSystemAlreadyExistsException e) {
            return FileSystems.getFileSystem(uri);
        }
    }

    private static String missingMessage(String kind, String path) {
        return ("Resource %s '%s' was not found on the classpath. The shaders and palettes from "
                + "src/main/resources must be packaged with the app: start it with './gradlew run', "
                + "or build it with './gradlew installDist' or './gradlew shadowJar'.").formatted(kind, path);
    }
}
