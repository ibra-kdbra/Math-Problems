import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Typed Web Worker helper. Messages travel in a small envelope so that a worker can both push
 * results (`post` / `onMessage`) and answer requests (`request`, resolved by id). In the worker
 * file use `serveWorker` from '../kit/workerHost' (or speak the envelope by hand):
 *
 *   // sim.worker.ts
 *   serveWorker<In, Out>((msg, reply) => { reply(partial); return final; });
 *
 *   // explorer
 *   const worker = useWorker<In, Out>(() => new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' }), onResult);
 *
 * The factory must contain the `new Worker(new URL(..., import.meta.url))` expression literally so
 * that the bundler can find and build the worker file.
 */
export interface WorkerHandle<In, Out> {
  /** Fire and forget. */
  post: (message: In, transfer?: Transferable[]) => void;
  /** Send and wait for the worker's return value (rejects when the worker throws). */
  request: <R = Out>(message: In, transfer?: Transferable[]) => Promise<R>;
  /** True once the worker exists (after the first client render). */
  ready: boolean;
}

export interface Envelope<T> {
  id?: number;
  payload?: T;
  error?: string;
  /** True for the final answer to a request; false/absent for pushed messages. */
  done?: boolean;
}

export function useWorker<In, Out>(create: () => Worker, onMessage?: (message: Out) => void): WorkerHandle<In, Out> {
  const workerRef = useRef<Worker | null>(null);
  const pending = useRef(new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>());
  const nextId = useRef(1);
  const handler = useRef(onMessage);
  handler.current = onMessage;
  const createRef = useRef(create);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const worker = createRef.current();
    workerRef.current = worker;
    const waiting = pending.current;
    worker.onmessage = (event: MessageEvent<Envelope<Out>>) => {
      const { id, payload, error, done } = event.data;
      if (id !== undefined && done) {
        const entry = waiting.get(id);
        waiting.delete(id);
        if (error) entry?.reject(new Error(error));
        else entry?.resolve(payload as never);
      } else if (payload !== undefined) {
        handler.current?.(payload);
      }
    };
    worker.onerror = (event) => {
      for (const entry of waiting.values()) entry.reject(new Error(event.message || 'worker error'));
      waiting.clear();
    };
    setReady(true);
    return () => {
      worker.terminate();
      workerRef.current = null;
      for (const entry of waiting.values()) entry.reject(new Error('worker terminated'));
      waiting.clear();
      setReady(false);
    };
  }, []);

  const post = useCallback((message: In, transfer: Transferable[] = []) => {
    workerRef.current?.postMessage({ payload: message } satisfies Envelope<In>, transfer);
  }, []);

  const request = useCallback(<R,>(message: In, transfer: Transferable[] = []) => {
    const worker = workerRef.current;
    if (!worker) return Promise.reject(new Error('worker not ready'));
    const id = nextId.current++;
    return new Promise<R>((resolve, reject) => {
      pending.current.set(id, { resolve: resolve as (v: never) => void, reject });
      worker.postMessage({ id, payload: message } satisfies Envelope<In>, transfer);
    });
  }, []);

  return { post, request, ready };
}
