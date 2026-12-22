/**
 * The two slow jobs of the explorer: the rate at which starts part, and the flip map, row by row with coarse rows
 * first. A new map stops the one that is being computed.
 */
import { serveWorker } from '../../kit/workerHost';
import { lyapunov, mapOrder, mapRow, type State, type System } from './pendulum';

/** Asks for the rate of a start (the answer to the request), or for a map (pushed as `MapRows`). */
export type Job = { type: 'rate'; system: System; start: State } | { type: 'map'; job: number; system: System };
export interface MapRows {
  job: number;
  rows: number[];
  /** Seconds of those rows, one after another. */
  seconds: Float32Array;
}

let current = 0;

serveWorker<Job, MapRows | number>(async (message, push) => {
  if (message.type === 'rate') return lyapunov(message.system, message.start);
  const { job, system } = message;
  current = job;
  const order = mapOrder();
  for (let next = 0; next < order.length; ) {
    const rows: number[] = [];
    const found: Float32Array[] = [];
    // About 60 ms of work, then a pause in which a new request can arrive.
    for (const end = performance.now() + 60; next < order.length && performance.now() < end; next++) {
      rows.push(order[next]!);
      found.push(mapRow(system, order[next]!));
    }
    const width = found[0]!.length;
    const seconds = new Float32Array(rows.length * width);
    found.forEach((row, i) => seconds.set(row, i * width));
    push({ job, rows, seconds }, [seconds.buffer]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (current !== job) break;
  }
  return undefined;
});
