package particlelife.io;

import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;

/**
 * Reading and writing files that come from, or go to, the outside world: bounded in size,
 * strictly decoded, and written without ever leaving a half-written file behind.
 */
public final class SafeFiles {

    /** Largest text file the program reads (matrices, scenes, palettes): 1 MiB. */
    public static final long MAX_TEXT_BYTES = 1 << 20;

    private SafeFiles() {
    }

    /**
     * Reads a UTF-8 text file of at most {@code maxBytes} bytes. Directories, devices and other
     * special files are refused, as is text that is not valid UTF-8 or contains NUL characters.
     *
     * @throws IOException with a message naming the file and the problem
     */
    public static String readText(Path file, long maxBytes) throws IOException {
        if (!Files.exists(file)) {
            throw new IOException(file + " does not exist");
        }
        if (!Files.isRegularFile(file)) {
            throw new IOException(file + " is not a regular file");
        }
        long size = Files.size(file);
        if (size > maxBytes) {
            throw new IOException(file + " is too large (" + size + " bytes, at most " + maxBytes + ")");
        }
        byte[] data;
        try (InputStream in = Files.newInputStream(file)) {
            data = in.readNBytes((int) maxBytes + 1); // a file that grew since the check is cut off
        }
        if (data.length > maxBytes) {
            throw new IOException(file + " is too large (more than " + maxBytes + " bytes)");
        }
        return decode(file.toString(), data);
    }

    /** Strict UTF-8 decoding without NUL characters; a leading byte order mark is dropped. */
    static String decode(String name, byte[] data) throws IOException {
        String text;
        try {
            text = StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(data)).toString();
        } catch (CharacterCodingException e) {
            throw new IOException(name + " is not valid UTF-8 text");
        }
        if (text.indexOf('\0') >= 0) {
            throw new IOException(name + " is not a text file");
        }
        return text.startsWith("﻿") ? text.substring(1) : text;
    }

    /**
     * Writes bytes to a temporary file next to the target and moves it into place, so a reader
     * (or a crash) never sees a partial file. An existing file is replaced.
     */
    public static void writeAtomically(Path file, byte[] data) throws IOException {
        Path absolute = file.toAbsolutePath();
        Path dir = absolute.getParent();
        if (dir != null) {
            Files.createDirectories(dir);
        }
        Path temp = absolute.resolveSibling(absolute.getFileName() + "." + Long.toHexString(System.nanoTime()) + ".part");
        try {
            Files.write(temp, data, StandardOpenOption.CREATE_NEW);
            try {
                Files.move(temp, absolute, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(temp, absolute, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(temp);
        }
    }

    /** A file name that does not exist yet: the base name, or base-2, base-3, ... before the extension. */
    public static Path unused(Path dir, String base, String extension) {
        Path candidate = dir.resolve(base + extension);
        for (int n = 2; Files.exists(candidate); n++) {
            candidate = dir.resolve(base + "-" + n + extension);
        }
        return candidate;
    }

    /** {@link #writeAtomically(Path, byte[])} for text. */
    public static void writeText(Path file, String text) throws IOException {
        writeAtomically(file, text.getBytes(StandardCharsets.UTF_8));
    }
}
