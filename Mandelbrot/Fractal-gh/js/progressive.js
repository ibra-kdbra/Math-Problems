// Background rendering for a Fractal: the picture is computed in passes (a coarse one first, then
// full resolution) as bands of rows that a pool of Web Workers share. Bands arrive in any order and
// are painted as they finish. A new render() cancels the one in progress: bands still queued are
// dropped and results that arrive late are ignored. Where workers are not available (file:// pages,
// old browsers) the same bands are computed on the page, one per timer tick, so it stays responsive.
(function (global) {
  'use strict';

  const engine = global.mandelbrot.engine;
  const WORKER_URL = new URL('worker.js', document.currentScript ? document.currentScript.src : global.location.href).href;
  const COARSE_STEP = 8;
  const COARSE_MIN_PIXELS = 120000; // smaller canvases are drawn in one pass
  const ROWS_PER_BAND_TARGET = 6; // bands per worker per pass, for load balancing

  // Cell rows that make up one band: at least 4, and about 1/(workers*6) of the pass.
  function bandRows(cellRows, workers) {
    return Math.max(4, Math.ceil(cellRows / (workers * ROWS_PER_BAND_TARGET)));
  }

  // The jobs of one render, in the order they are handed out.
  function planJobs(view, workers) {
    const steps = view.width * view.height >= COARSE_MIN_PIXELS ? [COARSE_STEP, 1] : [1];
    const jobs = [];
    for (const step of steps) {
      const rows = engine.cellRows(view, step);
      const band = step === 1 ? bandRows(rows, workers) : rows; // the coarse pass is one small job
      for (let row0 = 0; row0 < rows; row0 += band) jobs.push({ step, row0, row1: Math.min(rows, row0 + band) });
    }
    return jobs;
  }

  class Pool {
    constructor(count) {
      this.workers = [];
      this.failed = false;
      this.onresult = null;
      this.onfailure = null;
      try {
        for (let i = 0; i < count; i++) {
          const worker = new Worker(WORKER_URL);
          worker.busy = false;
          worker.onmessage = (event) => {
            worker.busy = false;
            if (this.onresult) this.onresult(event.data, worker);
          };
          worker.onerror = (event) => {
            event.preventDefault();
            this.fail();
          };
          this.workers.push(worker);
        }
      } catch {
        this.fail();
      }
    }

    get size() {
      return this.workers.length;
    }

    idle() {
      return this.workers.find((worker) => !worker.busy) || null;
    }

    fail() {
      if (this.failed) return;
      this.failed = true;
      for (const worker of this.workers) worker.terminate();
      this.workers = [];
      if (this.onfailure) this.onfailure();
    }
  }

  class ProgressiveRenderer {
    // options.workers: number of workers (default: one per hardware thread, 1 to 8);
    // options.inline: true to skip workers altogether
    constructor(options = {}) {
      const hardware = (global.navigator && global.navigator.hardwareConcurrency) || 2;
      this.workerCount = Math.max(1, Math.min(8, options.workers || hardware));
      this.pool = null;
      if (!options.inline && typeof Worker !== 'undefined' && global.location && global.location.protocol !== 'file:') {
        this.pool = new Pool(this.workerCount);
        this.pool.onresult = (data, worker) => this.received(data, worker);
        this.pool.onfailure = () => this.workersFailed();
        if (this.pool.failed) this.pool = null;
      }
      this.fractal = null;
      this.view = null;
      this.generation = 0;
      this.queue = [];
      this.inFlight = new Map(); // job id -> job
      this.nextId = 1;
      this.total = 0;
      this.finished = 0;
      this.startedAt = 0;
      this.timer = 0;
      this.onstart = null; // () => void
      this.onprogress = null; // (fraction) => void
      this.ondone = null; // (milliseconds) => void
    }

    get mode() {
      return this.pool ? `${this.pool.size} workers` : 'page thread';
    }

    get busy() {
      return this.queue.length > 0 || this.inFlight.size > 0;
    }

    render(fractal) {
      this.cancel();
      const view = fractal.viewSnapshot();
      if (!(view.width > 0 && view.height > 0)) return;
      fractal.beginImage();
      this.fractal = fractal;
      this.view = view;
      this.generation += 1;
      this.queue = planJobs(view, this.pool ? this.pool.size : 1).map((job) => Object.assign(job, { generation: this.generation }));
      this.total = this.queue.length;
      this.finished = 0;
      this.startedAt = performance.now();
      if (this.onstart) this.onstart();
      this.pump();
    }

    cancel() {
      this.queue = [];
      this.inFlight.clear();
      clearTimeout(this.timer);
      this.timer = 0;
      this.generation += 1;
    }

    pump() {
      if (this.pool) {
        for (let worker = this.pool.idle(); worker && this.queue.length > 0; worker = this.pool.idle()) {
          // a coarse pass that arrived after finer rows would paint blocks over them: wait for it
          if (this.queue[0].step === 1 && Array.from(this.inFlight.values()).some((j) => j.step > 1)) break;
          const job = this.queue.shift();
          job.id = this.nextId++;
          this.inFlight.set(job.id, job);
          worker.busy = true;
          worker.postMessage({ id: job.id, view: this.view, step: job.step, row0: job.row0, row1: job.row1 });
        }
      } else if (!this.timer && this.queue.length > 0) {
        this.timer = setTimeout(() => {
          this.timer = 0;
          const job = this.queue.shift();
          if (!job) return;
          const values = engine.renderCells(this.view, job.step, job.row0, job.row1);
          this.accept(job, values);
          this.pump();
        }, 0);
      }
    }

    received(data) {
      const job = this.inFlight.get(data.id);
      if (job && job.generation === this.generation) {
        this.inFlight.delete(data.id);
        this.accept(job, data.values);
      }
      this.pump();
    }

    accept(job, values) {
      this.fractal.paintBand(this.view, job.step, job.row0, values);
      this.finished += 1;
      if (this.onprogress) this.onprogress(this.finished / this.total);
      if (this.finished === this.total) {
        this.fractal.valuesReady = true;
        if (this.ondone) this.ondone(performance.now() - this.startedAt);
      }
    }

    // A worker could not be created or crashed: carry on with what is left on the page thread.
    workersFailed() {
      this.pool = null;
      for (const job of this.inFlight.values()) this.queue.unshift(job);
      this.inFlight.clear();
      this.pump();
    }
  }

  global.mandelbrot.ProgressiveRenderer = ProgressiveRenderer;
  global.mandelbrot.planJobs = planJobs;
})(window);
