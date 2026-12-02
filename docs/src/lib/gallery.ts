/**
 * Build-time data for the home page gallery: one card per project with an optimised thumbnail
 * (Astro's image pipeline), the badges that tell whether it has a live demo or an explorer, an
 * optional looping clip, and a small generated picture for projects without any image.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';
import { hasExplorer } from '../islands/registry';
import type { CardImage, GalleryDomain, GalleryProject } from '../islands/home/types';
import { DOMAIN_BLURBS, domainLabel } from './domain-labels';
import { heroMedia } from './hero-media';
import { explorerPoster } from './images';
import { getKnowledge } from './knowledge';

/** Images that live under public/ (screenshots, clip posters): imported so that they get optimised too. */
const publicImages = import.meta.glob<{ default: ImageMetadata }>('../../public/{imgs,demos}/**/*.{png,jpg,jpeg,webp}');

const WIDTHS = [360, 720];
const RATIO = 10 / 16;

async function thumbnail(source: ImageMetadata, alt: string): Promise<CardImage> {
  const variants = await Promise.all(
    WIDTHS.map((width) =>
      getImage({ src: source, width, height: Math.round(width * RATIO), fit: 'cover', position: 'top', format: 'webp', quality: 72 }),
    ),
  );
  return {
    src: variants[0]!.src,
    srcset: variants.map((v, i) => `${v.src} ${WIDTHS[i]}w`).join(', '),
    width: WIDTHS[0]!,
    height: Math.round(WIDTHS[0]! * RATIO),
    alt,
  };
}

async function publicAsset(src: string): Promise<ImageMetadata | null> {
  const load = publicImages[`../../public${src}`];
  return load ? (await load()).default : null;
}

/** First .mp4 in public/imgs/<folder> for the folders a page may use, with its poster image. */
function clipFor(docId: string): { src: string; poster: string | null } | null {
  const parts = docId.split('/');
  const folders = [parts[0]!, parts[parts.length - 1]!].map((p) => p.replace(/-/g, '_'));
  for (const folder of folders) {
    const dir = join(process.cwd(), 'public', 'imgs', folder);
    if (!existsSync(dir)) continue;
    const clips = readdirSync(dir)
      .filter((f) => f.endsWith('.mp4'))
      .sort((a, b) => parseInt(a) - parseInt(b));
    if (clips.length === 0) continue;
    const poster = clips[0]!.replace(/\.mp4$/, '.poster.webp');
    return { src: `/imgs/${folder}/${clips[0]}`, poster: existsSync(join(dir, poster)) ? `/imgs/${folder}/${poster}` : null };
  }
  return null;
}

export async function galleryData(): Promise<{ projects: GalleryProject[]; domains: GalleryDomain[]; keywords: Record<string, string> }> {
  const k = await getKnowledge();
  const projects: GalleryProject[] = [];
  const keywords: Record<string, string> = {};
  for (const p of k.projects) {
    const domain = k.domainById.get(p.domain)!;
    let image: CardImage | null = null;
    let clip: GalleryProject['clip'] = null;
    // One order everywhere (hero, cards, tiles): the explorer's poster, the live demo's poster, the first
    // picture of the page, the poster of its clip.
    const poster = explorerPoster(p.id);
    if (poster) image = await thumbnail(poster, p.name);
    if (!image && p.demo) {
      const asset = (await publicAsset(`/demos/${p.id}/poster-card.webp`)) ?? (await publicAsset(`/demos/${p.id}/poster.webp`));
      if (asset) image = await thumbnail(asset, p.name);
    }
    if (p.docs) {
      const found = clipFor(p.docs);
      if (found) clip = { src: found.src, type: 'video/mp4' };
      if (!image) {
        const media = heroMedia(p.docs, p.name);
        if (media?.kind === 'asset') image = await thumbnail(media.asset, p.name);
        else if (media?.kind === 'public') {
          const asset = await publicAsset(media.src);
          if (asset) image = await thumbnail(asset, p.name);
        }
      }
      if (!image && found?.poster) {
        const asset = await publicAsset(found.poster);
        if (asset) image = await thumbnail(asset, p.name);
      }
    }
    keywords[p.id] = p.concepts.map((c) => k.conceptById.get(c)?.name ?? c).join(' ');
    projects.push({
      id: p.id,
      name: p.name,
      summary: p.summary,
      domain: p.domain,
      domainName: domain.name,
      domainLabel: domainLabel(domain.id, domain.name),
      hue: domain.hue,
      languages: p.languages,
      url: p.url ?? `/graph/?focus=project:${p.id}`,
      demo: Boolean(p.demo),
      explorer: hasExplorer(p.id),
      broken: p.status === 'broken',
      image,
      clip,
    });
  }
  const domains = k.domains
    .filter((d) => d.projects.length > 0)
    .map((d) => ({ id: d.id, name: d.name, label: domainLabel(d.id, d.name), blurb: DOMAIN_BLURBS[d.id] ?? '', hue: d.hue, url: d.url, projects: d.projects.length, concepts: d.concepts.length }));
  // One flat order for the grid: by domain, then by name.
  const order = new Map(domains.map((d, i) => [d.id, i]));
  projects.sort((a, b) => (order.get(a.domain) ?? 99) - (order.get(b.domain) ?? 99) || a.name.localeCompare(b.name));
  return { projects, domains, keywords };
}
