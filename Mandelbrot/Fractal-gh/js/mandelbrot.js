// Mandelbrot set renderer for an HTML canvas.
//
// new Fractal(canvas) prepares a renderer for the canvas; fractal.update(options) changes the
// view, size, colours or escape-time limit and redraws when something changed. The numerical
// work is in js/engine.js. By default a redraw is computed at once on the calling thread; give the
// constructor a `renderer` (js/progressive.js) to draw in the background in several passes.
// The file touches no DOM while it loads, so it can be used on its own page (or in Node with an
// ImageData stand-in).
(function (global) {
  'use strict';

  const engine = global.mandelbrot && global.mandelbrot.engine;
  if (!engine) throw new Error('js/engine.js must be loaded before js/mandelbrot.js');

  const DEFAULT_CORDS = Object.freeze({ xCartMin: -2.1, xCartMax: 0.8, yCartMin: -1.2, yCartMax: 1.2 });
  const ZOOM_FACTOR = 5;
  const MAX_VIEW_WIDTH = 100; // zooming out stops here
  const MAX_CENTRE = 4; // the view's centre stays within this distance of the origin
  const MIN_ULPS_PER_PIXEL = 16; // below this many double-precision steps per pixel the picture is noise
  const MAX_CANVAS_SIDE = 8192;
  const MAX_CANVAS_PIXELS = 36e6;

  function sameCords(a, b) {
    return a.xCartMin === b.xCartMin && a.xCartMax === b.xCartMax &&
      a.yCartMin === b.yCartMin && a.yCartMax === b.yCartMax;
  }

  function copyCords(c) {
    return { xCartMin: +c.xCartMin, xCartMax: +c.xCartMax, yCartMin: +c.yCartMin, yCartMax: +c.yCartMax };
  }

  function finiteCords(c) {
    return c && [c.xCartMin, c.xCartMax, c.yCartMin, c.yCartMax].every((v) => Number.isFinite(Number(v)));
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

  // Scale a rectangle about its centre by `factor`, keeping the centre.
  function scaleCords(c, factor) {
    const cx = (c.xCartMin + c.xCartMax) / 2;
    const cy = (c.yCartMin + c.yCartMax) / 2;
    const hw = ((c.xCartMax - c.xCartMin) / 2) * factor;
    const hh = ((c.yCartMax - c.yCartMin) / 2) * factor;
    return { xCartMin: cx - hw, xCartMax: cx + hw, yCartMin: cy - hh, yCartMax: cy + hh };
  }

  class Fractal {
    // options.renderer: an object with render(fractal) that draws in the background (optional)
    constructor(canvas, options = {}) {
      this.canvas = canvas;
      this.renderer = options.renderer || null;
      this.context = null; // fetched on the first draw
      this.image = null; // ImageData the passes of a draw paint into
      this.values = null; // the samples of the last draw (Float32Array, width * height)
      this.valuesReady = false; // whether `values` holds a finished draw of the current view
      this.distortion = false;
      this.smooth = true;
      this.paletteName = 'cube';
      this.maxEscapeTime = engine.DEFAULT_MAX_ESCAPE_TIME;
      this.palette = engine.buildPalette(this.maxEscapeTime, this.paletteName);
      this.target = copyCords(DEFAULT_CORDS); // the rectangle asked for, before fitting
      this.cords = this.fit(DEFAULT_CORDS); // the rectangle shown
      this.atZoomLimit = false; // the last request asked for more zoom than doubles can show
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

    // Width of the visible part of the plane, and its centre.
    get viewWidth() {
      return this.cords.xCartMax - this.cords.xCartMin;
    }

    get centre() {
      return { x: (this.cords.xCartMin + this.cords.xCartMax) / 2, y: (this.cords.yCartMin + this.cords.yCartMax) / 2 };
    }

    // How many times the view is magnified compared with the one that just fits the default
    // rectangle, whatever the shape of the canvas.
    get magnification() {
      const c = this.cords;
      return Math.max((DEFAULT_CORDS.xCartMax - DEFAULT_CORDS.xCartMin) / (c.xCartMax - c.xCartMin),
        (DEFAULT_CORDS.yCartMax - DEFAULT_CORDS.yCartMin) / (c.yCartMax - c.yCartMin));
    }

    // Integer escape time of the point x + iy: steps of z -> z^2 + c from z = 0 until |z| > 2,
    // capped at maxEscapeTime; reaching the cap means the point is taken to be in the set.
    escapeTime(x, y) {
      return engine.sample(x, y, this.maxEscapeTime, false);
    }

    // The same as a continuous number (see js/engine.js); maxEscapeTime inside the set.
    smoothEscapeTime(x, y) {
      return engine.sample(x, y, this.maxEscapeTime, true);
    }

    colour(escapeTime) {
      const rgb = [0, 0, 0];
      const value = Math.max(0, Math.min(this.maxEscapeTime, Number(escapeTime) || 0));
      engine.colourOf(this.palette, this.maxEscapeTime, this.smooth, value, rgb);
      return rgb.map(Math.round);
    }

    setMaxEscapeTime(value) {
      const max = engine.clampEscapeTime(value);
      if (max === this.maxEscapeTime) return false;
      this.maxEscapeTime = max;
      this.palette = engine.buildPalette(max, this.paletteName);
      return true;
    }

    setPalette(name) {
      const known = engine.PALETTE_NAMES.includes(name) ? name : 'cube';
      if (known === this.paletteName) return false;
      this.paletteName = known;
      this.palette = engine.buildPalette(this.maxEscapeTime, known);
      return true;
    }

    // Keeps a requested rectangle inside what double precision can show.
    limitCords(cords) {
      let c = copyCords(cords);
      this.atZoomLimit = false;
      const w = c.xCartMax - c.xCartMin;
      const h = c.yCartMax - c.yCartMin;
      if (!(w > 0 && h > 0)) return null;
      // the rectangle is left untouched (no rounding) unless one of the limits applies
      let cx = (c.xCartMin + c.xCartMax) / 2;
      let cy = (c.yCartMin + c.yCartMax) / 2;
      const shiftX = Math.max(-MAX_CENTRE, Math.min(MAX_CENTRE, cx)) - cx;
      const shiftY = Math.max(-MAX_CENTRE, Math.min(MAX_CENTRE, cy)) - cy;
      if (shiftX !== 0 || shiftY !== 0) {
        c = { xCartMin: c.xCartMin + shiftX, xCartMax: c.xCartMax + shiftX, yCartMin: c.yCartMin + shiftY, yCartMax: c.yCartMax + shiftY };
        cx += shiftX;
        cy += shiftY;
      }
      const minWidth = MIN_ULPS_PER_PIXEL * Number.EPSILON * Math.max(1, Math.abs(cx), Math.abs(cy)) * this.canvas.width;
      const fitted = this.fit(c);
      const fittedWidth = fitted.xCartMax - fitted.xCartMin;
      if (fittedWidth < minWidth) {
        this.atZoomLimit = true;
        c = scaleCords(c, minWidth / fittedWidth);
      } else if (fittedWidth > MAX_VIEW_WIDTH) {
        c = scaleCords(c, MAX_VIEW_WIDTH / fittedWidth);
      }
      return c;
    }

    setCords(cords) {
      if (!finiteCords(cords)) return false;
      const limited = this.limitCords(cords);
      if (!limited) return false;
      this.target = limited;
      const next = this.fit(limited);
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

      const width = options.pxWidth === undefined ? this.canvas.width : Fractal.clampSide(options.pxWidth, this.canvas.width);
      const height = options.pxHeight === undefined ? this.canvas.height : Fractal.clampSide(options.pxHeight, this.canvas.height);
      if (width !== this.canvas.width || height !== this.canvas.height) {
        if (width * height > MAX_CANVAS_PIXELS) throw new RangeError(`canvas of ${width} x ${height} pixels is too large`);
        this.canvas.width = width;
        this.canvas.height = height;
        this.image = null;
        this.values = null;
        this.valuesReady = false;
        // fit what was asked for, not what was shown, so turning a phone back and forth does
        // not keep widening the view
        this.cords = this.fit(this.target);
        changed = true;
      }

      if (options.defaults) {
        changed = this.setCords(DEFAULT_CORDS) || changed;
        changed = this.setMaxEscapeTime(engine.DEFAULT_MAX_ESCAPE_TIME) || changed;
        this.start = { cords: copyCords(this.cords), maxEscapeTime: this.maxEscapeTime };
      }
      if (options.resetToDefaultCords) changed = this.setCords(DEFAULT_CORDS) || changed;
      if (options.resetCords) changed = this.setCords(this.start.cords) || changed;
      if (options.resetMaxEscapeTime) changed = this.setMaxEscapeTime(this.start.maxEscapeTime) || changed;
      if (options.cords) changed = this.setCords(options.cords) || changed;
      if (options.maxEscapeTime !== undefined) changed = this.setMaxEscapeTime(options.maxEscapeTime) || changed;
      let recolour = false; // a new palette needs no new samples
      if (options.palette !== undefined) recolour = this.setPalette(options.palette);
      if (options.smooth !== undefined && Boolean(options.smooth) !== this.smooth) {
        this.smooth = Boolean(options.smooth);
        changed = true;
      }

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
      if (!changed && recolour) {
        // paint the finished samples again, unless a draw is still running
        if (!(this.renderer && this.renderer.busy) && this.recolour()) return true;
        changed = true;
      }
      if (changed) this.draw();
      return changed;
    }

    // Smallest and largest width of the plane the view may show at the current canvas size.
    zoomLimits() {
      const c = this.centre;
      const minWidth = MIN_ULPS_PER_PIXEL * Number.EPSILON * Math.max(1, Math.abs(c.x), Math.abs(c.y)) * this.canvas.width;
      return { minWidth, maxWidth: MAX_VIEW_WIDTH };
    }

    // What the numerical code needs to compute the picture: see engine.renderCells.
    viewSnapshot() {
      const c = this.cords;
      const width = this.canvas.width;
      const height = this.canvas.height;
      return {
        xMin: c.xCartMin,
        yMax: c.yCartMax,
        dx: (c.xCartMax - c.xCartMin) / width,
        dy: (c.yCartMax - c.yCartMin) / height,
        width,
        height,
        max: this.maxEscapeTime,
        smooth: this.smooth,
      };
    }

    draw() {
      if (this.renderer) this.renderer.render(this);
      else this.drawNow();
    }

    // Computes every pixel (sampled at its centre) on this thread and puts the image on the canvas.
    drawNow() {
      const view = this.viewSnapshot();
      if (!(view.width > 0 && view.height > 0)) return;
      this.beginImage();
      const values = engine.renderCells(view, 1, 0, view.height);
      this.values = values;
      this.paintBand(view, 1, 0, values);
      this.valuesReady = true;
    }

    beginImage() {
      this.valuesReady = false;
      const { width, height } = this.canvas;
      if (!this.image || this.image.width !== width || this.image.height !== height) {
        this.image = new ImageData(width, height);
      }
      if (!this.context) this.context = this.canvas.getContext('2d');
    }

    // Paints cell rows cellRow0.. of a pass with the given step into the image and onto the
    // canvas. Full-resolution passes also keep their samples for recolour().
    paintBand(view, step, cellRow0, values) {
      const [first, last] = engine.paintCells(this.image.data, view, this.palette, step, cellRow0, values);
      if (step === 1) {
        if (!this.values || this.values.length !== view.width * view.height) this.values = new Float32Array(view.width * view.height);
        if (this.values !== values) this.values.set(values, cellRow0 * view.width);
      }
      this.context.putImageData(this.image, 0, 0, 0, first, view.width, last - first);
    }

    // Paints the last finished samples again with the current palette (no recomputation).
    recolour() {
      const view = this.viewSnapshot();
      if (!this.valuesReady || !this.image) return false;
      engine.paintCells(this.image.data, view, this.palette, 1, 0, this.values);
      this.context.putImageData(this.image, 0, 0);
      return true;
    }

    static clampSide(value, fallback) {
      const n = Math.round(Number(value));
      if (!Number.isFinite(n)) return fallback;
      return Math.min(MAX_CANVAS_SIDE, Math.max(1, n));
    }
  }

  Fractal.DEFAULT_CORDS = DEFAULT_CORDS;
  Fractal.DEFAULT_MAX_ESCAPE_TIME = engine.DEFAULT_MAX_ESCAPE_TIME;
  Fractal.MIN_ESCAPE_TIME = engine.MIN_ESCAPE_TIME;
  Fractal.MAX_ESCAPE_TIME = engine.MAX_ESCAPE_TIME;
  Fractal.ZOOM_FACTOR = ZOOM_FACTOR;
  Fractal.PALETTE_NAMES = engine.PALETTE_NAMES;

  global.mandelbrot = global.mandelbrot || {};
  global.mandelbrot.Fractal = Fractal;
  // also available as a plain global, for pages that load the file on its own
  if (typeof global.Fractal === 'undefined') global.Fractal = Fractal;
})(typeof window !== 'undefined' ? window : globalThis);
