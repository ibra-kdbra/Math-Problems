/**
 * Worker-side counterpart of useWorker: answers requests and lets the handler push intermediate
 * results. Import it only inside a worker file.
 */
import type { Envelope } from './hooks/useWorker';

declare const self: {
  onmessage: ((event: MessageEvent<Envelope<unknown>>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};

export function serveWorker<In, Out>(
  handler: (message: In, push: (partial: Out, transfer?: Transferable[]) => void) => Out | void | Promise<Out | void>,
): void {
  self.onmessage = async (event) => {
    const { id, payload } = event.data;
    const push = (partial: Out, transfer: Transferable[] = []) => self.postMessage({ payload: partial } satisfies Envelope<Out>, transfer);
    try {
      const result = await handler(payload as In, push);
      if (id !== undefined) self.postMessage({ id, payload: result, done: true } satisfies Envelope<Out | void>);
    } catch (error) {
      if (id !== undefined) self.postMessage({ id, error: error instanceof Error ? error.message : String(error), done: true } satisfies Envelope<Out>);
    }
  };
}
