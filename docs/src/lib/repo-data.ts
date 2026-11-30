/**
 * Build-time readers for the repository's own data: every `project.yaml` manifest and the concept
 * vocabulary in `knowledge/concepts.yaml`. Used by the content collections in `src/content.config.ts`;
 * nothing here runs in the browser.
 *
 * The docs site is built from `docs/`, so the repository root is its parent directory.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { parse } from 'yaml';

/** Directories never searched for manifests (same list as scripts/validate_manifests.py). */
const SKIP_DIRS = new Set(['.git', 'node_modules', 'build', 'dist', '.venv', 'venv', '.astro']);

export function repoRoot(): string {
  const candidates = [resolve(process.cwd(), '..'), resolve(process.cwd())];
  for (const dir of candidates) {
    if (existsSync(join(dir, 'knowledge', 'concepts.yaml'))) return dir;
  }
  throw new Error(
    'Cannot find knowledge/concepts.yaml. Run the docs build from the docs/ directory of the repository.',
  );
}

export interface ManifestFile {
  /** Directory of the project relative to the repository root, with forward slashes. */
  path: string;
  data: Record<string, unknown>;
}

/** Every project manifest in the repository, sorted by path. */
export function readManifests(root = repoRoot()): ManifestFile[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(join(dir, entry.name));
      } else if (entry.name === 'project.yaml') {
        found.push(join(dir, entry.name));
      }
    }
  };
  walk(root);
  return found.sort().map((file) => {
    const data = parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    const path = relative(root, resolve(file, '..')).split(sep).join('/');
    return { path, data };
  });
}

export interface Vocabulary {
  domains: Array<{ id: string; name: string } & Record<string, unknown>>;
  concepts: Array<{ id: string; name: string; domain: string; summary: string; broader?: string } & Record<string, unknown>>;
}

/** The concept vocabulary (domains and concepts) in file order. */
export function readVocabulary(root = repoRoot()): Vocabulary {
  return parse(readFileSync(join(root, 'knowledge', 'concepts.yaml'), 'utf8')) as Vocabulary;
}
