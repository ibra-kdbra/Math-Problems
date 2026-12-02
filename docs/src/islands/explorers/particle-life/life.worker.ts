/** Runs the particle life simulation off the main thread; see useWorker and serveWorker in the kit. */
import { serveWorker } from '../../kit/workerHost';
import { Life, type Brush, type Config, type Params } from './life';

export type LifeIn =
  | { op: 'config'; config: Config; matrix: Float32Array; params: Params }
  | { op: 'params'; params: Params }
  | { op: 'matrix'; matrix: Float32Array }
  | { op: 'step'; steps: number; brush: Brush | null; buffer?: Float32Array };

export interface LifeOut {
  /** x, y, vx, vy, type of every particle, 5 floats each. */
  data: Float32Array;
  count: number;
  /** Milliseconds the steps took, per step. */
  stepMs: number;
  time: number;
  steps: number;
  grid: number;
  meanSpeed: number;
}

const life = new Life();

serveWorker<LifeIn, LifeOut>((msg) => {
  switch (msg.op) {
    case 'config':
      life.params = { ...msg.params };
      life.configure(msg.config, msg.matrix);
      return;
    case 'params':
      life.params = { ...msg.params };
      return;
    case 'matrix':
      life.setMatrix(msg.matrix);
      return;
    case 'step': {
      const t0 = performance.now();
      for (let i = 0; i < msg.steps; i++) life.step(msg.brush);
      const stepMs = (performance.now() - t0) / Math.max(1, msg.steps);
      const need = 5 * life.count;
      const data = msg.buffer && msg.buffer.length >= need ? msg.buffer : new Float32Array(need);
      life.pack(data);
      return { data, count: life.count, stepMs, time: life.time, steps: life.steps, grid: life.grid, meanSpeed: life.meanSpeed() };
    }
  }
});
