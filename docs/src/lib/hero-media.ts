/**
 * Picks the image shown in a project page's hero, from what the page already uses: the first
 * image of its MDX (a literal `/imgs/...` path, or an exported list from src/data/albumImages.ts
 * that the page references), else the first image in the page's folder under src/assets/imgs.
 * Build time only. Pages without images get no hero media.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ImageMetadata } from 'astro';
import * as albums from '../data/albumImages';

export type HeroMedia =
  | { kind: 'asset'; asset: ImageMetadata; alt: string }
  | { kind: 'public'; src: string; alt: string };

const assets = import.meta.glob<{ default: ImageMetadata }>('../assets/imgs/**/*.{png,jpg,jpeg,webp,avif}', { eager: true });
const assetByStem = new Map<string, ImageMetadata>();
for (const [path, mod] of Object.entries(assets)) {
  assetByStem.set(path.replace(/^\.\.\/assets/, '').replace(/\.[a-z]+$/i, ''), mod.default);
}

/** Screenshots of phones, help overlays and launchers make poor hero images. */
const POOR = /phone|mobile|help|launch|icon|logo/i;

function candidates(raw: string, slug: string): { src: string; alt?: string }[] {
  const found: { src: string; alt?: string }[] = [];
  for (const m of raw.matchAll(/src:\s*['"](\/imgs\/[^'"]+)['"](?:\s*,\s*alt:\s*['"]([^'"]*)['"])?/g)) {
    found.push({ src: m[1]!, alt: m[2] });
  }
  for (const m of raw.matchAll(/\/imgs\/[A-Za-z0-9_./-]+\.(?:png|jpe?g|webp|gif|avif)/g)) {
    if (!found.some((f) => f.src === m[0])) found.push({ src: m[0] });
  }
  for (const [name, value] of Object.entries(albums)) {
    if (Array.isArray(value) && new RegExp(`\\b${name}\\b`).test(raw)) {
      for (const item of value as { src: string; alt?: string }[]) found.push({ src: item.src, alt: item.alt });
    }
  }
  // The page's folder in src/assets/imgs, named after the page (lorenz-attractor -> lorenz_attractor).
  const folder = `/imgs/${slug.replace(/-/g, '_')}/`;
  for (const stem of [...assetByStem.keys()].sort()) {
    if (stem.startsWith(folder) && !found.some((f) => f.src.replace(/\.[a-z0-9]+$/i, '') === stem)) found.push({ src: `${stem}.webp` });
  }
  return found;
}

/**
 * The poster of a project's live demo, a real screenshot of it running (scripts/prepare-demos.mjs), if it
 * has one. `small` is the 640 px version used on cards.
 */
export function demoPoster(project: { id: string; name: string; demo?: { poster?: string } }, small = false): HeroMedia | null {
  if (!project.demo?.poster) return null;
  const src = `/demos/${project.id}/${small ? 'poster-sm' : 'poster'}.webp`;
  return existsSync(join(process.cwd(), 'public', src)) ? { kind: 'public', src, alt: project.name } : null;
}

const cache = new Map<string, HeroMedia | null>();

export function heroMedia(docId: string, title: string, sourceFile?: string): HeroMedia | null {
  const key = `${docId}|${title}|${sourceFile ?? ''}`;
  if (!cache.has(key)) cache.set(key, pickHeroMedia(docId, title, sourceFile));
  return cache.get(key)!;
}

function pickHeroMedia(docId: string, title: string, sourceFile?: string): HeroMedia | null {
  const slug = docId.split('/').pop()!;
  const file = join(process.cwd(), sourceFile ?? `src/content/docs/${docId}.mdx`);
  const raw = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const list = candidates(raw, slug);
  const ordered = [...list.filter((c) => !POOR.test(c.src)), ...list.filter((c) => POOR.test(c.src))];
  const publicDir = join(process.cwd(), 'public');
  for (const c of ordered) {
    const stem = c.src.replace(/\.[a-z0-9]+$/i, '');
    const alt = c.alt || `${title}`;
    const asset = assetByStem.get(stem);
    if (asset) return { kind: 'asset', asset, alt };
    if (/\.gif$/i.test(c.src) && existsSync(join(publicDir, `${stem}.poster.webp`))) return { kind: 'public', src: `${stem}.poster.webp`, alt };
    if (!/\.gif$/i.test(c.src) && existsSync(join(publicDir, c.src))) return { kind: 'public', src: c.src, alt };
  }
  return null;
}
