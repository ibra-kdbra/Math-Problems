package particlelife.sim;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

/**
 * Splits a loop over 0..n-1 into chunks that run on a fixed set of daemon threads.
 * Each index is handled by exactly one chunk, so as long as the body writes only to slot i
 * the result does not depend on the number of threads.
 */
public final class WorkerPool implements AutoCloseable {

    /** Below this many items the loop runs on the calling thread. */
    private static final int MIN_PARALLEL = 2048;

    /** Body of a loop over a half-open index range. */
    @FunctionalInterface
    public interface RangeBody {
        void run(int from, int to);
    }

    private final int threads;
    private final ExecutorService executor;

    public WorkerPool(int threads) {
        this.threads = Math.max(1, threads);
        if (this.threads == 1) {
            executor = null;
        } else {
            executor = Executors.newFixedThreadPool(this.threads, task -> {
                Thread t = new Thread(task, "physics");
                t.setDaemon(true);
                return t;
            });
        }
    }

    public int threads() {
        return threads;
    }

    /** Runs body over [0, n) and returns when every chunk has finished. */
    public void forRange(int n, RangeBody body) {
        if (executor == null || n < MIN_PARALLEL) {
            body.run(0, n);
            return;
        }
        int chunks = threads * 4;
        List<Future<?>> pending = new ArrayList<>(chunks);
        for (int c = 0; c < chunks; c++) {
            int from = (int) ((long) n * c / chunks);
            int to = (int) ((long) n * (c + 1) / chunks);
            pending.add(executor.submit(() -> body.run(from, to)));
        }
        try {
            for (Future<?> f : pending) {
                f.get();
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("interrupted while waiting for the physics threads", e);
        } catch (ExecutionException e) {
            throw new IllegalStateException("a physics thread failed", e.getCause());
        }
    }

    @Override
    public void close() {
        if (executor != null) {
            executor.shutdownNow();
        }
    }
}
