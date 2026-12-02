package particlelife.gfx;

import particlelife.io.SafeFiles;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Records the window as a numbered PNG sequence (frame-000001.png, ...) in a directory. Frames
 * are read on the calling thread and encoded on a background thread; when the encoder falls
 * behind, {@link #capture} waits, so no frame is dropped and memory stays bounded.
 */
public final class Recorder implements AutoCloseable {

    /** Most frames one recording may hold. */
    public static final int MAX_FRAMES = 100_000;

    private final Path dir;
    private final ThreadPoolExecutor encoder;
    private final AtomicReference<IOException> failure = new AtomicReference<>();
    private int frames;

    /** Starts a recording into the directory, which is created if necessary. */
    public Recorder(Path dir) throws IOException {
        Files.createDirectories(dir);
        this.dir = dir;
        this.encoder = new ThreadPoolExecutor(1, 1, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(4),
                task -> {
                    Thread t = new Thread(task, "png-encoder");
                    t.setDaemon(true);
                    return t;
                }, (task, pool) -> {
                    try {
                        pool.getQueue().put(task); // wait for room instead of dropping the frame
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    }
                });
    }

    /** Reads the framebuffer (w x h pixels) and queues it for writing. Returns false when the recording is full or failed. */
    public boolean capture(int w, int h) throws IOException {
        IOException problem = failure.get();
        if (problem != null) {
            throw problem;
        }
        if (frames >= MAX_FRAMES) {
            return false;
        }
        Screenshot.Image image = Screenshot.capture(w, h);
        Path file = dir.resolve(String.format("frame-%06d.png", ++frames));
        encoder.execute(() -> {
            try {
                SafeFiles.writeAtomically(file, Screenshot.encode(image));
            } catch (IOException e) {
                failure.compareAndSet(null, e);
            }
        });
        return true;
    }

    public int frames() {
        return frames;
    }

    public Path directory() {
        return dir;
    }

    /** Waits for the queued frames to be written. */
    @Override
    public void close() throws IOException {
        encoder.shutdown();
        try {
            if (!encoder.awaitTermination(120, TimeUnit.SECONDS)) {
                encoder.shutdownNow();
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        IOException problem = failure.get();
        if (problem != null) {
            throw problem;
        }
    }
}
