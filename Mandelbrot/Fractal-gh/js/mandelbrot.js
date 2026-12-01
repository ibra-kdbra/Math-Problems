// Mandelbrot set renderer for an HTML canvas.
//
// new Fractal(canvas) prepares a renderer for the canvas; fractal.update(options) changes the
// view, size or escape-time limit and redraws when something changed. The file touches no DOM
// while it loads, so it can be used on its own page (or in Node with an ImageData stand-in).
(function (global) {
  'use strict';

  const DEFAULT_CORDS = Object.freeze({ xCartMin: -2.1, xCartMax: 0.8, yCartMin: -1.2, yCartMax: 1.2 });
  const DEFAULT_MAX_ESCAPE_TIME = 224;
  const ZOOM_FACTOR = 5;

  // The palette walks along edges of the RGB colour cube from black to white, visiting every
  // corner once. Successive corners differ in one channel (a Gray code), so each of the seven
  // segments is a ramp of one channel with at most 256 levels: 7 * 256 = 1792 colours at most.
  const CUBE_PATH = [
    [0, 0, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1], [1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1],
  ];
  const SEGMENTS = CUBE_PATH.length - 1;
  const LEVELS = 256;
  const MIN_ESCAPE_TIME = 2 * SEGMENTS; // at least two shades per segment
  const MAX_ESCAPE_TIME = SEGMENTS * LEVELS;
  const INSIDE_RGB = Object.freeze([0, 28, 0]); // dark green for points that never escape

  function clampEscapeTime(value) {
    const n = Math.floor(Number(value));
    if (!Number.isFinite(n)) return DEFAULT_MAX_ESCAPE_TIME;
    const clamped = Math.min(MAX_ESCAPE_TIME, Math.max(MIN_ESCAPE_TIME, n));
    return clamped - (clamped % SEGMENTS); // equal segments need a multiple of 7
  }

  // Colours for escape times 0..max as a flat [r, g, b, r, g, b, ...] table.
  function buildPalette(max) {
    const table = new Uint8Array(3 * (max + 1));
    const span = max / SEGMENTS; // escape times per segment (whole, as max is a multiple of 7)
    for (let n = 1; n < max; n++) {
      const segment = Math.floor(n / span);
      const level = Math.floor((LEVELS * (n % span)) / span); // 0..255 along the segment
      const from = CUBE_PATH[segment];
      const to = CUBE_PATH[segment + 1];
      for (let channel = 0; channel < 3; channel++) {
        const value = from[channel] === to[channel] ? 255 * from[channel]
          : (to[channel] ? level : 255 - level);
        table[3 * n + channel] = value;
      }
    }
    table.set(INSIDE_RGB, 3 * max); // escape time 0 stays black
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

  function sameCords(a, b) {
    return a.xCartMin === b.xCartMin && a.xCartMax === b.xCartMax &&
      a.yCartMin === b.yCartMin && a.yCartMax === b.yCartMax;
  }

  function copyCords(c) {
    return { xCartMin: +c.xCartMin, xCartMax: +c.xCartMax, yCartMin: +c.yCartMin, yCartMax: +c.yCartMax };
  }

  // Widen the shorter side of a rectangle of the plane, about its centre, until its
  // height / width ratio matches the canvas, so the picture is not stretched.
  function fitCords(cords, width, height) {
    const fitted = copyCords(cords);
    if (!(width > 0 && height > 0)) return fitted;
    const w = fitted.xCartMax - fitted.xCartMin;
    const h = fitted.yCartMax - fitted.yCartMin;
    const ratio = height / width;
    if (Math.abs(h - w * ratio) <= 1e-12 * h) return fitted; // already fits (up to rounding)
    if (h < w * ratio) {
      const extra = (w * ratio - h) / 2;
      fitted.yCartMin -= extra;
      fitted.yCartMax += extra;
    } else {
      const extra = (h / ratio - w) / 2;
      fitted.xCartMin -= extra;
      fitted.xCartMax += extra;
    }
    return fitted;
  }

  class Fractal {
    constructor(canvas) {
      this.canvas = canvas;
      this.context = null; // fetched on the first draw
      this.distortion = false;
      this.maxEscapeTime = DEFAULT_MAX_ESCAPE_TIME;
      this.palette = buildPalette(this.maxEscapeTime);
      this.target = copyCords(DEFAULT_CORDS); // the rectangle asked for, before fitting
      this.cords = this.fit(DEFAULT_CORDS); // the rectangle shown
      this.start = { cords: copyCords(this.cords), maxEscapeTime: this.maxEscapeTime };
    }

    fit(cords) {
      return this.distortion ? copyCords(cords) : fitCords(cords, this.canvas.width, this.canvas.height);
    }

    // Plane coordinates of a (fractional) canvas position; y grows upwards.
    pixelToX(px) {
      const c = this.cords;
      return c.xCartMin + (px * (c.xCartMax - c.xCartMin)) / this.canvas.width;
    }

    pixelToY(py) {
      const c = this.cords;
      return c.yCartMax - (py * (c.yCartMax - c.yCartMin)) / this.canvas.height;
    }

    // Steps of z -> z^2 + c from z = 0 until |z| > 2, capped at maxEscapeTime; reaching the cap
    // means the point is taken to be in the set. |z|^2 > 4 avoids a square root.
    escapeTime(x, y) {
      const max = this.maxEscapeTime;
      if (inCardioidOrDisc(x, y)) return max;
      let re = 0;
      let im = 0;
      let re2 = 0;
      let im2 = 0;
      for (let n = 1; n <= max; n++) {
        im = 2 * re * im + y; // Im(z^2 + c)
        re = re2 - im2 + x; // Re(z^2 + c)
        re2 = re * re;
        im2 = im * im;
        if (re2 + im2 > 4) return n;
      }
      return max;
    }

    colour(escapeTime) {
      const i = 3 * Math.max(0, Math.min(this.maxEscapeTime, escapeTime));
      return [this.palette[i], this.palette[i + 1], this.palette[i + 2]];
    }

    setMaxEscapeTime(value) {
      const max = clampEscapeTime(value);
      if (max === this.maxEscapeTime) return false;
      this.maxEscapeTime = max;
      this.palette = buildPalette(max);
      return true;
    }

    setCords(cords) {
      this.target = copyCords(cords);
      const next = this.fit(cords);
      if (sameCords(next, this.cords)) return false;
      this.cords = next;
      return true;
    }

    // Rectangle of the given half sizes around the plane point under canvas position (px, py).
    around(px, py, halfWidth, halfHeight) {
      const x = this.pixelToX(px);
      const y = this.pixelToY(py);
      return { xCartMin: x - halfWidth, xCartMax: x + halfWidth, yCartMin: y - halfHeight, yCartMax: y + halfHeight };
    }

    zoomAt(point, factor) {
      const c = this.cords;
      const halfWidth = (c.xCartMax - c.xCartMin) / (2 * factor);
      const halfHeight = (c.yCartMax - c.yCartMin) / (2 * factor);
      return this.setCords(this.around(point.xPx, point.yPx, halfWidth, halfHeight));
    }

    // Applies the options (all optional) and redraws if anything changed. Returns whether it drew.
    update(options = {}) {
      let changed = false;
      if ('distortion' in options) this.distortion = Boolean(options.distortion);

      const width = options.pxWidth === undefined ? this.canvas.width : Math.max(1, Math.round(options.pxWidth));
      const height = options.pxHeight === undefined ? this.canvas.height : Math.max(1, Math.round(options.pxHeight));
      if (width !== this.canvas.width || height !== this.canvas.height) {
        this.canvas.width = width;
        this.canvas.height = height;
        // fit what was asked for, not what was shown, so turning a phone back and forth does
        // not keep widening the view
        this.cords = this.fit(this.target);
        changed = true;
      }

      if (options.defaults) {
        changed = this.setCords(DEFAULT_CORDS) || changed;
        changed = this.setMaxEscapeTime(DEFAULT_MAX_ESCAPE_TIME) || changed;
        this.start = { cords: copyCords(this.cords), maxEscapeTime: this.maxEscapeTime };
      }
      if (options.resetToDefaultCords) changed = this.setCords(DEFAULT_CORDS) || changed;
      if (options.resetCords) changed = this.setCords(this.start.cords) || changed;
      if (options.resetMaxEscapeTime) changed = this.setMaxEscapeTime(this.start.maxEscapeTime) || changed;
      if (options.cords) changed = this.setCords(options.cords) || changed;
      if (options.maxEscapeTime !== undefined) changed = this.setMaxEscapeTime(options.maxEscapeTime) || changed;

      if (options.zoomInPxPoint) changed = this.zoomAt(options.zoomInPxPoint, ZOOM_FACTOR) || changed;
      if (options.zoomOutPxPoint) changed = this.zoomAt(options.zoomOutPxPoint, 1 / ZOOM_FACTOR) || changed;
      if (options.zoomInPxBox) {
        const box = options.zoomInPxBox;
        changed = this.setCords({
          xCartMin: this.pixelToX(Math.min(box.xPxMin, box.xPxMax)),
          xCartMax: this.pixelToX(Math.max(box.xPxMin, box.xPxMax)),
          yCartMin: this.pixelToY(Math.max(box.yPxMin, box.yPxMax)),
          yCartMax: this.pixelToY(Math.min(box.yPxMin, box.yPxMax)),
        }) || changed;
      }

      if (options.setAsStartingOptions) {
        this.start = { cords: copyCords(this.cords), maxEscapeTime: this.maxEscapeTime };
      }
      if (changed) this.draw();
      return changed;
    }

    // Computes every pixel (sampled at its centre) and puts the image on the canvas.
    draw() {
      const width = this.canvas.width;
      const height = this.canvas.height;
      if (!(width > 0 && height > 0)) return;
      const image = new ImageData(width, height);
      const data = image.data;
      const palette = this.palette;
      const c = this.cords;
      const dx = (c.xCartMax - c.xCartMin) / width;
      const dy = (c.yCartMax - c.yCartMin) / height;
      let i = 0;
      for (let row = 0; row < height; row++) {
        const y = c.yCartMax - (row + 0.5) * dy;
        for (let column = 0; column < width; column++, i += 4) {
          const p = 3 * this.escapeTime(c.xCartMin + (column + 0.5) * dx, y);
          data[i] = palette[p];
          data[i + 1] = palette[p + 1];
          data[i + 2] = palette[p + 2];
          data[i + 3] = 255;
        }
      }
      if (!this.context) this.context = this.canvas.getContext('2d');
      this.context.putImageData(image, 0, 0);
    }
  }

  Fractal.DEFAULT_CORDS = DEFAULT_CORDS;
  Fractal.DEFAULT_MAX_ESCAPE_TIME = DEFAULT_MAX_ESCAPE_TIME;
  Fractal.MIN_ESCAPE_TIME = MIN_ESCAPE_TIME;
  Fractal.MAX_ESCAPE_TIME = MAX_ESCAPE_TIME;
  Fractal.ZOOM_FACTOR = ZOOM_FACTOR;

  global.mandelbrot = global.mandelbrot || {};
  global.mandelbrot.Fractal = Fractal;
})(typeof window !== 'undefined' ? window : globalThis);
