// The numerical core of the Mandelbrot renderer: escape times, smooth iteration counts, colour
// tables and the conversion of a block of samples to pixels. It uses no DOM, so the same file runs
// on the page, in a Web Worker (importScripts) and in Node.
(function (global) {
  'use strict';

  const SEGMENTS = 7;
  const LEVELS = 256;
  const MIN_ESCAPE_TIME = 2 * SEGMENTS; // at least two shades per palette segment
  const MAX_ESCAPE_TIME = SEGMENTS * LEVELS;
  const DEFAULT_MAX_ESCAPE_TIME = 224;
  const BLACK_UP_TO = 2; // escape times up to this are drawn black
  const INSIDE_RGB = Object.freeze([0, 25, 0]); // dark green for points that never escape

  const BAILOUT2 = 4; // |z|^2 > 4 ends an integer escape count
  const SMOOTH_BAILOUT2 = 65536; // smooth counts run until |z| > 256 so that log|z| is accurate
  const PERIOD_EPSILON = 1e-15; // an orbit that returns this close to a saved point has settled

  // Palette 'cube': a walk along the edges of the RGB colour cube from black to white that visits
  // every corner. Neighbouring corners differ in one channel (a Gray code), so each of the 7
  // segments ramps one channel from 0 to 255.
  const CUBE_PATH = [
    [0, 0, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1], [1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1],
  ];

  // Palette 'classic': seven cases that each hold two channels at 0 or 255 and ramp the third
  // (white appears at the end of cases 2, 4 and 6). Entries: [R, G, B] with 'r', 'g' or 'b' for
  // the ramped channel.
  const CLASSIC_CASES = [
    [0, 'g', 0], [0, 255, 'b'], ['r', 255, 255], ['r', 0, 255], [255, 'g', 255], [255, 'g', 0], [255, 255, 'b'],
  ];

  // Cyclic palettes: colour stops of one turn (first stop repeated at the end) and the number
  // of escape times in one turn.
  const CYCLIC = {
    fire: { period: 64, stops: [[0, 0, 0], [128, 0, 0], [255, 80, 0], [255, 220, 40], [255, 255, 255], [255, 160, 40], [150, 20, 0], [0, 0, 0]] },
    ice: { period: 64, stops: [[2, 6, 40], [10, 60, 160], [60, 170, 230], [230, 250, 255], [60, 170, 230], [10, 60, 160], [2, 6, 40]] },
    rainbow: { period: 48, stops: [[230, 40, 40], [240, 200, 40], [60, 210, 80], [40, 200, 230], [80, 80, 240], [210, 60, 220], [230, 40, 40]] },
    grey: { period: 32, stops: [[0, 0, 0], [255, 255, 255], [0, 0, 0]] },
  };
  const PALETTE_NAMES = Object.freeze(['cube', 'classic', 'fire', 'ice', 'rainbow', 'grey']);

  function clampEscapeTime(value) {
    const n = Math.floor(Number(value));
    if (!Number.isFinite(n)) return DEFAULT_MAX_ESCAPE_TIME;
    const clamped = Math.min(MAX_ESCAPE_TIME, Math.max(MIN_ESCAPE_TIME, n));
    return clamped - (clamped % SEGMENTS); // equal segments need a multiple of 7
  }

  function gradient(stops, t) {
    const scaled = t * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(scaled));
    const f = scaled - i;
    return stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * f));
  }

  // Colours for escape times 0..max as a flat [r, g, b, r, g, b, ...] table; entry max is the
  // colour of the interior.
  function buildPalette(max, name) {
    const table = new Uint8Array(3 * (max + 1));
    const span = max / SEGMENTS;
    for (let n = BLACK_UP_TO + 1; n < max; n++) {
      if (name === 'classic') {
        const segment = Math.min(SEGMENTS - 1, Math.floor(n / span));
        const level = Math.min(255, Math.floor((LEVELS * (n % span)) / span));
        CLASSIC_CASES[segment].forEach((value, channel) => {
          table[3 * n + channel] = typeof value === 'number' ? value : level;
        });
      } else if (CYCLIC[name]) {
        const { period, stops } = CYCLIC[name];
        table.set(gradient(stops, (n % period) / period), 3 * n);
      } else { // 'cube', also the answer to an unknown name
        const segment = Math.floor(n / span);
        const level = Math.floor((LEVELS * (n % span)) / span); // 0..255 along the segment
        const from = CUBE_PATH[segment];
        const to = CUBE_PATH[segment + 1];
        for (let channel = 0; channel < 3; channel++) {
          table[3 * n + channel] = from[channel] === to[channel] ? 255 * from[channel]
            : (to[channel] ? level : 255 - level);
        }
      }
    }
    table.set(INSIDE_RGB, 3 * max);
    return table;
  }

  // Points of the main cardioid and of the disc |c + 1| <= 1/4 never escape; testing for them
  // first saves the full iteration count on a large share of most views.
  function inCardioidOrDisc(x, y) {
    const shifted = x - 0.25;
    const q = shifted * shifted + y * y;
    if (q * (q + shifted) <= 0.25 * y * y) return true;
    return (x + 1) * (x + 1) + y * y <= 0.0625;
  }

  // Escape time of c = x + iy: the first n with |z_n| > 2 for z_0 = 0 and z_{n+1} = z_n^2 + c,
  // or `max` if there is none. With `smooth`, the iteration runs to |z| > 256 and the result is
  // the continuous value n - log2(ln|z_n|), clamped to [1, max - 1] for escaping points.
  // Points that stay in the set return exactly `max`. An orbit that comes back to a point it
  // visited at a power-of-two step (Brent's cycle test) is periodic, hence inside.
  function sample(cx, cy, max, smooth) {
    if (inCardioidOrDisc(cx, cy)) return max;
    const limit = smooth ? SMOOTH_BAILOUT2 : BAILOUT2;
    let x = 0;
    let y = 0;
    let x2 = 0;
    let y2 = 0;
    let savedX = 0;
    let savedY = 0;
    let nextSave = 4;
    for (let n = 1; n <= max; n++) {
      y = 2 * x * y + cy;
      x = x2 - y2 + cx;
      x2 = x * x;
      y2 = y * y;
      const r2 = x2 + y2;
      if (r2 > limit) {
        if (!smooth) return n;
        const nu = n - Math.log2(0.5 * Math.log(r2));
        return nu < 1 ? 1 : (nu > max - 1 ? max - 1 : nu);
      }
      if (Math.abs(x - savedX) < PERIOD_EPSILON && Math.abs(y - savedY) < PERIOD_EPSILON) return max;
      if (n === nextSave) {
        savedX = x;
        savedY = y;
        nextSave *= 2;
      }
    }
    return max;
  }

  // The samples of a rectangle of cells. A view is {xMin, yMax, dx, dy, width, height, max, smooth}
  // (dx, dy: plane size of one pixel, y grows upwards). The image is cut into square cells of
  // `step` x `step` pixels; each cell is sampled at its centre, so step 1 samples pixel centres.
  // Writes (cellRow1 - cellRow0) * cellColumns values to `out` (a new Float32Array if omitted).
  function cellColumns(view, step) {
    return Math.ceil(view.width / step);
  }

  function cellRows(view, step) {
    return Math.ceil(view.height / step);
  }

  function renderCells(view, step, cellRow0, cellRow1, out) {
    const columns = cellColumns(view, step);
    const values = out || new Float32Array(columns * (cellRow1 - cellRow0));
    const max = view.max;
    const smooth = Boolean(view.smooth);
    let k = 0;
    for (let row = cellRow0; row < cellRow1; row++) {
      const y = view.yMax - (row * step + step / 2) * view.dy;
      for (let column = 0; column < columns; column++) {
        values[k++] = sample(view.xMin + (column * step + step / 2) * view.dx, y, max, smooth);
      }
    }
    return values;
  }

  // Colour of one sample: a table lookup, interpolated between neighbouring entries when smooth.
  function colourOf(palette, max, smooth, value, out) {
    if (value >= max) {
      out[0] = palette[3 * max];
      out[1] = palette[3 * max + 1];
      out[2] = palette[3 * max + 2];
      return;
    }
    if (!smooth) {
      const i = 3 * value;
      out[0] = palette[i];
      out[1] = palette[i + 1];
      out[2] = palette[i + 2];
      return;
    }
    const base = Math.floor(value);
    const f = value - base;
    const i = 3 * base;
    const j = base + 1 >= max ? i : i + 3; // never blend into the interior colour
    out[0] = palette[i] + (palette[j] - palette[i]) * f;
    out[1] = palette[i + 1] + (palette[j + 1] - palette[i + 1]) * f;
    out[2] = palette[i + 2] + (palette[j + 2] - palette[i + 2]) * f;
  }

  // Paints the cells of rows cellRow0.. (values as returned by renderCells) into RGBA pixels of an
  // image `view.width` wide. Returns the pixel rows [first, last) that were written.
  function paintCells(rgba, view, palette, step, cellRow0, values) {
    const columns = cellColumns(view, step);
    const rows = values.length / columns;
    const { width, height, max } = view;
    const smooth = Boolean(view.smooth);
    const rgb = [0, 0, 0];
    const firstRow = cellRow0 * step;
    const lastRow = Math.min(height, (cellRow0 + rows) * step);
    for (let row = 0; row < rows; row++) {
      const top = (cellRow0 + row) * step;
      const bottom = Math.min(height, top + step);
      for (let column = 0; column < columns; column++) {
        colourOf(palette, max, smooth, values[row * columns + column], rgb);
        const left = column * step;
        const right = Math.min(width, left + step);
        for (let py = top; py < bottom; py++) {
          let i = 4 * (py * width + left);
          for (let px = left; px < right; px++, i += 4) {
            rgba[i] = rgb[0];
            rgba[i + 1] = rgb[1];
            rgba[i + 2] = rgb[2];
            rgba[i + 3] = 255;
          }
        }
      }
    }
    return [firstRow, lastRow];
  }

  global.mandelbrot = global.mandelbrot || {};
  global.mandelbrot.engine = Object.freeze({
    SEGMENTS,
    MIN_ESCAPE_TIME,
    MAX_ESCAPE_TIME,
    DEFAULT_MAX_ESCAPE_TIME,
    BLACK_UP_TO,
    INSIDE_RGB,
    PALETTE_NAMES,
    clampEscapeTime,
    buildPalette,
    inCardioidOrDisc,
    sample,
    cellColumns,
    cellRows,
    renderCells,
    colourOf,
    paintCells,
  });
})(typeof self !== 'undefined' ? self : globalThis);
