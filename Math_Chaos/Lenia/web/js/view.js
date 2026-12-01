// The world view: draws a rows x cols image of the torus on a canvas with smooth zoom, panning
// (the world wraps, so it is drawn tiled) and a sharp backing store on high-density screens.
//
// The view is described by a centre (cell coordinates) and a zoom factor (1 = the world fits the
// canvas). Both ease towards their targets a little each frame, so changes are smooth.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.LeniaView = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MIN_ZOOM = 0.5;
    const MAX_ZOOM = 16;
    const MAX_BACKING = 2400; // longest canvas side in device pixels

    function clamp(v, lo, hi) {
        return Math.min(hi, Math.max(lo, v));
    }

    // Shortest signed distance from a to b on a circle of the given period.
    function wrapDelta(d, period) {
        return ((((d + period / 2) % period) + period) % period) - period / 2;
    }

    class WorldView {
        constructor(canvas) {
            this.canvas = canvas;
            this.ctx = canvas.getContext('2d');
            this.rows = 1;
            this.cols = 1;
            this.image = null;
            this.zoom = 1;
            this.targetZoom = 1;
            this.cx = 0;
            this.cy = 0;
            this.targetCx = 0;
            this.targetCy = 0;
            this.smooth = true;
            this.tile = true;
            this.width = 1; // canvas size in CSS pixels
            this.height = 1;
            this.dpr = 1;
        }

        setWorld(rows, cols) {
            if (rows !== this.rows || cols !== this.cols) {
                this.rows = rows;
                this.cols = cols;
                this.reset(true);
            }
        }

        reset(immediately = false) {
            this.targetZoom = 1;
            this.targetCx = this.cols / 2;
            this.targetCy = this.rows / 2;
            if (immediately) this.finish();
        }

        finish() {
            this.zoom = this.targetZoom;
            this.cx = this.targetCx;
            this.cy = this.targetCy;
        }

        // Match the backing store to the displayed size and the device pixel ratio.
        resize() {
            const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
            const cssW = Math.max(1, this.canvas.clientWidth);
            const cssH = Math.max(1, this.canvas.clientHeight);
            const k = Math.min(dpr, MAX_BACKING / Math.max(cssW, cssH));
            const w = Math.round(cssW * k);
            const h = Math.round(cssH * k);
            if (this.canvas.width !== w || this.canvas.height !== h) {
                this.canvas.width = w;
                this.canvas.height = h;
            }
            this.width = cssW;
            this.height = cssH;
            this.dpr = k;
        }

        // CSS pixels per cell at the current zoom.
        get cell() {
            return (Math.min(this.width, this.height) / Math.max(this.rows, this.cols)) * this.zoom;
        }

        // Ease towards the targets; true while still moving.
        animate(dt = 1 / 60) {
            const k = 1 - Math.exp(-dt * 14);
            const moving = Math.abs(this.targetZoom - this.zoom) > 1e-3 * this.zoom
                || Math.abs(wrapDelta(this.targetCx - this.cx, this.cols)) > 0.01
                || Math.abs(wrapDelta(this.targetCy - this.cy, this.rows)) > 0.01;
            if (!moving) {
                this.finish();
                return false;
            }
            this.zoom *= (this.targetZoom / this.zoom) ** k;
            this.cx += wrapDelta(this.targetCx - this.cx, this.cols) * k;
            this.cy += wrapDelta(this.targetCy - this.cy, this.rows) * k;
            return true;
        }

        zoomAt(factor, screenX, screenY) {
            const next = clamp(this.targetZoom * factor, MIN_ZOOM, MAX_ZOOM);
            if (screenX === undefined) {
                this.targetZoom = next;
                return;
            }
            // Keep the cell under the pointer where it is.
            const before = this.cellAtScreen(screenX, screenY, this.targetZoom, this.targetCx, this.targetCy);
            this.targetZoom = next;
            const after = this.cellAtScreen(screenX, screenY, this.targetZoom, this.targetCx, this.targetCy);
            this.targetCx += before.x - after.x;
            this.targetCy += before.y - after.y;
        }

        panBy(dxCss, dyCss) {
            const cell = (Math.min(this.width, this.height) / Math.max(this.rows, this.cols)) * this.targetZoom;
            this.targetCx -= dxCss / cell;
            this.targetCy -= dyCss / cell;
            this.cx = this.targetCx;
            this.cy = this.targetCy;
        }

        centreOn(row, col, immediately = false) {
            this.targetCy = row + 0.5;
            this.targetCx = col + 0.5;
            if (immediately) this.finish();
        }

        // Cell coordinates (floats, not wrapped) under a point of the canvas in CSS pixels.
        cellAtScreen(sx, sy, zoom = this.zoom, cx = this.cx, cy = this.cy) {
            const cell = (Math.min(this.width, this.height) / Math.max(this.rows, this.cols)) * zoom;
            return { x: cx + (sx - this.width / 2) / cell, y: cy + (sy - this.height / 2) / cell };
        }

        // The wrapped integer cell under a point.
        cellIndexAt(sx, sy) {
            const p = this.cellAtScreen(sx, sy);
            const wrap = (v, n) => ((Math.floor(v) % n) + n) % n;
            return { x: wrap(p.x, this.cols), y: wrap(p.y, this.rows) };
        }

        // Draw the image (a canvas or ImageBitmap of cols x rows pixels) and run `overlay(ctx, toScreen)`.
        draw(image, overlay) {
            this.resize();
            const { ctx, width, height, dpr } = this;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.fillStyle = '#000';
            ctx.fillRect(0, 0, width, height);
            ctx.imageSmoothingEnabled = this.smooth;
            ctx.imageSmoothingQuality = 'high';
            const cell = this.cell;
            const ox = width / 2 - this.cx * cell;
            const oy = height / 2 - this.cy * cell;
            const w = this.cols * cell;
            const h = this.rows * cell;
            if (this.tile) {
                const i0 = Math.floor(-ox / w);
                const i1 = Math.floor((width - ox) / w);
                const j0 = Math.floor(-oy / h);
                const j1 = Math.floor((height - oy) / h);
                for (let j = j0; j <= j1; j++) {
                    for (let i = i0; i <= i1; i++) {
                        ctx.globalAlpha = i === 0 && j === 0 ? 1 : 0.55;
                        ctx.drawImage(image, ox + i * w, oy + j * h, w, h);
                    }
                }
                ctx.globalAlpha = 1;
            } else {
                ctx.drawImage(image, ox, oy, w, h);
            }
            // The world's own border, so its edge is visible when tiled.
            ctx.strokeStyle = 'rgba(255,255,255,0.25)';
            ctx.lineWidth = 1;
            ctx.strokeRect(ox + 0.5, oy + 0.5, w, h);
            if (overlay) overlay(ctx, (x, y) => [ox + x * cell, oy + y * cell], cell);
        }
    }

    return { WorldView, MIN_ZOOM, MAX_ZOOM, clamp, wrapDelta };
});
