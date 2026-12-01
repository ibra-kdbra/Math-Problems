/**
 * Server-side registry of explorers (build time only; never import this from island code). Each
 * folder explorers/<project-id>/index.tsx is discovered automatically; the folder name is the
 * project id used on the project's page. Modules are loaded lazily so that the explorer's code is
 * only imported where a page needs its `meta` and `Fallback`.
 */
import type { ExplorerModule } from './kit/types';

const loaders = import.meta.glob<ExplorerModule>('./explorers/*/index.tsx');
const key = (id: string) => `./explorers/${id}/index.tsx`;

/** True when `explorers/<id>/index.tsx` exists. */
export function hasExplorer(id: string): boolean {
  return key(id) in loaders;
}

export function explorerIds(): string[] {
  return Object.keys(loaders)
    .map((path) => path.split('/')[2]!)
    .sort();
}

/** The explorer module for a project id (its `meta`, default component and `Fallback`). */
export async function loadExplorer(id: string): Promise<ExplorerModule> {
  const load = loaders[key(id)];
  if (!load) throw new Error(`No explorer for '${id}': add src/islands/explorers/${id}/index.tsx`);
  const mod = await load();
  if (!mod.default || !mod.meta?.title || !mod.meta?.summary) {
    throw new Error(`explorers/${id}/index.tsx must export a default component and meta { title, summary }`);
  }
  return mod;
}
