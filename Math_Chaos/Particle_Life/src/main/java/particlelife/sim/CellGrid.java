package particlelife.sim;

import java.util.Arrays;

/**
 * A uniform grid of square cells at least as wide as the interaction radius, used to find
 * neighbours in O(1) per particle instead of checking all N - 1 others.
 *
 * <p>The particles are bucket-sorted by cell with a stable counting sort: {@link #start} and
 * {@link #end} delimit the members of a cell in {@link #member}, in increasing particle order.
 * Every pair closer than the radius lies in the same cell or in two adjacent cells (of the
 * 3 x 3 block around a cell, taken cyclically when the world wraps), so scanning those cells
 * finds all of them. When the grid has fewer than three cells per side the cyclic block would
 * list a cell twice; the neighbour table then keeps each cell once.
 */
public final class CellGrid {

    /** Upper bound on cells per side, so a tiny radius cannot allocate a huge grid. */
    public static final int MAX_SIDE = 512;

    private int side = -1;
    private boolean wrap;
    private double cellSize;
    private int[] cellStart = new int[0];
    private int[] members = new int[0];
    private int[] cellOf = new int[0];
    private int[] slotOf = new int[0];         // position of each particle in the sorted order
    private int[] slotCell = new int[0];       // cell of the particle at each position of the sorted order
    private double[] sortedX = new double[0];
    private double[] sortedY = new double[0];
    private int[] sortedTag = new int[0];
    private int[] neighbours = new int[0];     // 9 slots per cell
    private byte[] shiftX = new byte[0];       // -1, 0, 1: copy of the neighbour that touches the cell
    private byte[] shiftY = new byte[0];
    private int[] neighbourCount = new int[0];

    /**
     * Sorts the first n particles into cells for the given world size and interaction radius.
     * Their coordinates and an integer tag (the type) are copied in sorted order too, so that a
     * scan over a cell reads memory contiguously.
     */
    public void rebuild(double[] x, double[] y, int[] tag, int n, double worldSize, double radius,
                        boolean wrapping) {
        int newSide = (int) Math.max(1, Math.min(MAX_SIDE, Math.floor(worldSize / radius)));
        if (newSide != side || wrapping != wrap) {
            side = newSide;
            wrap = wrapping;
            buildNeighbourTable();
        }
        cellSize = worldSize / side;
        int cells = side * side;
        if (cellStart.length != cells + 1) {
            cellStart = new int[cells + 1];
        } else {
            Arrays.fill(cellStart, 0);
        }
        if (members.length < n) {
            int cap = Math.max(n, 2 * members.length);
            members = new int[cap];
            cellOf = new int[cap];
            slotOf = new int[cap];
            slotCell = new int[cap];
            sortedX = new double[cap];
            sortedY = new double[cap];
            sortedTag = new int[cap];
        }
        // count, prefix sums, then place (stable: particles stay in increasing order per cell)
        for (int i = 0; i < n; i++) {
            int c = cellIndex(x[i], y[i]);
            cellOf[i] = c;
            cellStart[c + 1]++;
        }
        for (int c = 0; c < cells; c++) {
            cellStart[c + 1] += cellStart[c];
        }
        int[] fill = Arrays.copyOf(cellStart, cells);
        for (int i = 0; i < n; i++) {
            int k = fill[cellOf[i]]++;
            members[k] = i;
            slotOf[i] = k;
            slotCell[k] = cellOf[i];
            sortedX[k] = x[i];
            sortedY[k] = y[i];
            sortedTag[k] = tag[i];
        }
    }

    private void buildNeighbourTable() {
        int cells = side * side;
        neighbours = new int[9 * cells];
        shiftX = new byte[9 * cells];
        shiftY = new byte[9 * cells];
        neighbourCount = new int[cells];
        for (int cy = 0; cy < side; cy++) {
            for (int cx = 0; cx < side; cx++) {
                int cell = cy * side + cx;
                int count = 0;
                for (int dy = -1; dy <= 1; dy++) {
                    for (int dx = -1; dx <= 1; dx++) {
                        int nx = cx + dx;
                        int ny = cy + dy;
                        int sx = 0;
                        int sy = 0;
                        if (wrap) {
                            sx = nx < 0 ? -1 : nx >= side ? 1 : 0;
                            sy = ny < 0 ? -1 : ny >= side ? 1 : 0;
                            nx = Math.floorMod(nx, side);
                            ny = Math.floorMod(ny, side);
                        } else if (nx < 0 || ny < 0 || nx >= side || ny >= side) {
                            continue;
                        }
                        int candidate = ny * side + nx;
                        boolean seen = false;
                        for (int k = 0; k < count; k++) {
                            seen |= neighbours[9 * cell + k] == candidate;
                        }
                        if (!seen) {
                            shiftX[9 * cell + count] = (byte) sx;
                            shiftY[9 * cell + count] = (byte) sy;
                            neighbours[9 * cell + count++] = candidate;
                        }
                    }
                }
                neighbourCount[cell] = count;
            }
        }
    }

    /** The cell containing a point; points on or beyond the edge go to the border cells. */
    public int cellIndex(double px, double py) {
        int cx = Math.min(side - 1, Math.max(0, (int) (px / cellSize)));
        int cy = Math.min(side - 1, Math.max(0, (int) (py / cellSize)));
        return cy * side + cx;
    }

    /** Cells per side. */
    public int side() {
        return side;
    }

    /** Cell of particle i at the last rebuild. */
    public int cellOf(int particle) {
        return cellOf[particle];
    }

    /** Number of distinct cells to scan around a cell (itself included), at most 9. */
    public int neighbourCount(int cell) {
        return neighbourCount[cell];
    }

    /** The k-th cell to scan around a cell. */
    public int neighbour(int cell, int k) {
        return neighbours[9 * cell + k];
    }

    /**
     * On a periodic world with at least 3 cells per side: which periodic copy (-1, 0 or +1 world
     * widths in x) of the k-th neighbour cell touches the cell, so that the coordinates of its
     * members plus shift times the world size are adjacent to the cell without any wrapping of
     * differences. Meaningless when {@link #shifted()} is false.
     */
    public int shiftX(int cell, int k) {
        return shiftX[9 * cell + k];
    }

    /** The same in y. */
    public int shiftY(int cell, int k) {
        return shiftY[9 * cell + k];
    }

    /** Whether {@link #shiftX} and {@link #shiftY} are valid: periodic world, 3 or more cells per side. */
    public boolean shifted() {
        return wrap && side >= 3;
    }

    /** Cell of the particle at position k of the sorted order. */
    public int cellOfSlot(int k) {
        return slotCell[k];
    }

    /** Index into {@link #member} of the first particle in a cell. */
    public int start(int cell) {
        return cellStart[cell];
    }

    /** One past the index of the last particle in a cell. */
    public int end(int cell) {
        return cellStart[cell + 1];
    }

    /** Particle index stored at position k of the sorted order. */
    public int member(int k) {
        return members[k];
    }

    /** Position of particle i in the sorted order. */
    public int slotOf(int particle) {
        return slotOf[particle];
    }

    /** Particle indices in sorted order (shared array, valid until the next rebuild). */
    int[] members() {
        return members;
    }

    /** x coordinates in sorted order (shared array). */
    double[] sortedX() {
        return sortedX;
    }

    /** y coordinates in sorted order (shared array). */
    double[] sortedY() {
        return sortedY;
    }

    /** Tags (types) in sorted order (shared array). */
    int[] sortedTag() {
        return sortedTag;
    }
}
