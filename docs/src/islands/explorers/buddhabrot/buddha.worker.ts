/**
 * Buddhabrot worker: finds the hints, samples starting points in batches, accumulates the orbit
 * density and posts a finished (equalised) picture every few hundred milliseconds, so the image
 * sharpens while the page stays responsive. It listens between batches, so a restart, a changed
 * sample target, a pause or a change of tone is handled within a few milliseconds.
 */
import { serveWorker } from '../../kit/workerHost';
import { Sampler, VIEW, composeFrame, findHintRows, type Band, type Formula, type FrameSettings } from './buddhabrot';

export interface StartConfig {
  formula: Formula;
  dim: number;
  bands: Band[];
  sampling: 'hints' | 'uniform';
  /** Side of the grid of the hint pass. */
  hintDim: number;
  /** Fuzz added to a hint, in pixels of the hint grid. */
  fuzzCells: number;
  samples: number;
  seed: number;
  settings: FrameSettings;
}

export type WorkerIn =
  | { type: 'start'; config: StartConfig }
  | { type: 'pause'; paused: boolean }
  | { type: 'target'; samples: number }
  | { type: 'render'; settings: FrameSettings }
  | { type: 'stop' };

export interface Progress {
  stage: 'hints' | 'sampling' | 'done' | 'idle';
  tried: number;
  target: number;
  accepted: number;
  hits: number;
  hints: number;
  maxHit: number;
  elapsedMs: number;
  rate: number;
}

export type WorkerOut = { type: 'progress'; progress: Progress } | { type: 'frame'; rgba: Uint8ClampedArray; dim: number; progress: Progress };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let generation = 0;
let paused = false;
let sampler: Sampler | null = null;
let hintCount = 0;
let target = 0;
let settings: FrameSettings = { mode: 'rgb', tone: 'equalise' };
let activeLoop = 0;
let startedAt = 0;
let activeMs = 0;
let stage: Progress['stage'] = 'idle';

function snapshot(): Progress {
  const s = sampler?.stats;
  let maxHit = 0;
  if (sampler) for (const c of sampler.counts) for (let k = 0; k < c.length; k++) if (c[k]! > maxHit) maxHit = c[k]!;
  return {
    stage,
    tried: s?.tried ?? 0,
    target,
    accepted: s?.accepted ?? 0,
    hits: s?.hits ?? 0,
    hints: hintCount,
    maxHit,
    elapsedMs: activeMs,
    rate: activeMs > 0 ? ((s?.tried ?? 0) / activeMs) * 1000 : 0,
  };
}

type Push = (message: WorkerOut, transfer?: Transferable[]) => void;

function postFrame(push: Push) {
  if (!sampler) return;
  const rgba = composeFrame(sampler.counts, sampler.config.dim, settings);
  push({ type: 'frame', rgba, dim: sampler.config.dim, progress: snapshot() }, [rgba.buffer]);
}

async function sampleLoop(my: number, push: Push) {
  if (activeLoop !== 0 || !sampler) return;
  activeLoop = my;
  stage = 'sampling';
  let batch = 200;
  let lastFrame = performance.now();
  let last = performance.now();
  try {
    while (my === generation && sampler.stats.tried < target) {
      if (paused) {
        await sleep(60);
        last = performance.now();
        continue;
      }
      const t0 = performance.now();
      sampler.run(Math.min(batch, target - sampler.stats.tried));
      const t1 = performance.now();
      activeMs += t1 - last;
      last = t1;
      // Batches of about 25 ms keep the worker answering messages.
      const took = Math.max(t1 - t0, 0.2);
      batch = Math.max(20, Math.min(200000, Math.round(batch * (25 / took))));
      if (t1 - lastFrame > 350) {
        lastFrame = t1;
        postFrame(push);
      }
      await sleep(0);
      last = performance.now();
    }
    if (my === generation && sampler.stats.tried >= target) {
      stage = 'done';
      postFrame(push);
    }
  } finally {
    if (activeLoop === my) activeLoop = 0;
  }
}

async function start(config: StartConfig, push: Push) {
  const my = ++generation;
  activeLoop = 0;
  sampler = null;
  settings = config.settings;
  target = config.samples;
  paused = false;
  activeMs = 0;
  startedAt = performance.now();
  stage = 'hints';
  hintCount = 0;
  push({ type: 'progress', progress: snapshot() });

  let hints = new Float64Array(0);
  if (config.sampling === 'hints') {
    // The hint pass of the C++ program at a coarser grid: starting points that escape inside the widest band.
    const depth = Math.max(...config.bands.map((b) => b.max));
    const min = Math.min(...config.bands.map((b) => b.min));
    const found: number[] = [];
    const rowsPerChunk = 8;
    for (let r0 = 0; r0 < config.hintDim; r0 += rowsPerChunk) {
      if (my !== generation) return;
      const part = findHintRows(config.formula, config.hintDim, min, depth, r0, Math.min(config.hintDim, r0 + rowsPerChunk));
      for (let k = 0; k < part.length; k++) found.push(part[k]!);
      hintCount = found.length / 2;
      activeMs = performance.now() - startedAt;
      push({ type: 'progress', progress: snapshot() });
      await sleep(0);
    }
    hints = Float64Array.from(found);
  }
  if (my !== generation) return;
  const spacing = VIEW.xRange / config.hintDim;
  sampler = new Sampler({
    formula: config.formula,
    dim: config.dim,
    bands: config.bands,
    sampling: config.sampling,
    hints,
    fuzz: config.fuzzCells * spacing,
    seed: config.seed,
  });
  hintCount = hints.length / 2;
  postFrame(push);
  await sampleLoop(my, push);
}

serveWorker<WorkerIn, WorkerOut>(async (message, push) => {
  switch (message.type) {
    case 'start':
      await start(message.config, push as Push);
      return;
    case 'pause':
      paused = message.paused;
      return;
    case 'target':
      target = message.samples;
      if (sampler && activeLoop === 0 && sampler.stats.tried < target) void sampleLoop(generation, push as Push);
      return;
    case 'render':
      settings = message.settings;
      postFrame(push as Push);
      return;
    case 'stop':
      generation++;
      activeLoop = 0;
      stage = 'idle';
      return;
  }
});
