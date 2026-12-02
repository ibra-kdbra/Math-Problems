/**
 * One place that turns a site image path (`/imgs/<folder>/<name>.<ext>`) into what the build can do with
 * it, so Album, Figure and the project hero agree:
 *
 * - an **asset** in src/assets/imgs (same sub-path, any raster extension): optimised by Astro's image
 *   pipeline, with its width and height known;
 * - a **clip**: a `.gif` with a same-named `.webm`/`.mp4` in public/ plays as a muted video, with
 *   `<stem>.poster.webp` as its poster;
 * - a **public** file served as it is (its size is read at build time so the page never shifts).
 *
 * Build time only.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ImageMetadata } from 'astro';

const modules = import.meta.glob<{ default: ImageMetadata }>('../assets/imgs/**/*.{png,jpg,jpeg,webp,avif}', { eager: true });

/** Every image in src/assets/imgs by its site stem, e.g. `/imgs/lenia/web`. */
export const assetByStem = new Map<string, ImageMetadata>();
for (const [path, mod] of Object.entries(modules)) {
  assetByStem.set(path.replace(/^\.\.\/assets/, '').replace(/\.[a-z]+$/i, ''), mod.default);
}

export const stemOf = (src: string): string => src.replace(/\.[a-z0-9]+$/i, '');
const publicPath = (src: string): string => join(process.cwd(), 'public', src.replace(/^\//, ''));
export const inPublic = (src: string): boolean => existsSync(publicPath(src));

/** The optimisable asset for a site path, whatever extension the path names. */
export const findAsset = (src: string): ImageMetadata | undefined => assetByStem.get(stemOf(src));

const sizeCache = new Map<string, { width: number; height: number } | null>();

/** Width and height of a file in public/, read once per build (null if it cannot be read). */
export async function publicSize(src: string): Promise<{ width: number; height: number } | null> {
  if (sizeCache.has(src)) return sizeCache.get(src)!;
  let size: { width: number; height: number } | null = null;
  try {
    const sharp = (await import('sharp')).default;
    const meta = await sharp(publicPath(src)).metadata();
    if (meta.width && meta.height) size = { width: meta.width, height: meta.height };
  } catch {
    size = null;
  }
  sizeCache.set(src, size);
  return size;
}

export interface Clip {
  sources: { src: string; type: string }[];
  poster?: string;
  width: number;
  height: number;
}

/** The looping clip that stands in for an animated GIF, if public/ has one. */
export async function clipFor(src: string): Promise<Clip | null> {
  if (!/\.gif$/i.test(src)) return null;
  const stem = stemOf(src);
  const sources = [
    { src: `${stem}.webm`, type: 'video/webm' },
    { src: `${stem}.mp4`, type: 'video/mp4' },
  ].filter((s) => inPublic(s.src));
  if (!sources.length) return null;
  const poster = inPublic(`${stem}.poster.webp`) ? `${stem}.poster.webp` : undefined;
  const size = (poster && (await publicSize(poster))) || { width: 16, height: 9 };
  return { sources, poster, ...size };
}

const posters = import.meta.glob<{ default: ImageMetadata }>('../assets/explorers/*.webp', { eager: true });

/**
 * The poster of an explorer: a real 16:10 picture of its stage (scripts/capture-explorer-posters.mjs).
 * Project heroes, cards and gallery tiles prefer it, so every project shows the same kind of picture.
 */
export const explorerPoster = (id: string): ImageMetadata | undefined => posters[`../assets/explorers/${id}.webp`]?.default;
