/**
 * Open Graph images (issue #382): one 1200x630 PNG per docs page, concept and domain, plus a
 * default, drawn as SVG and rasterised with sharp at build time (no external service).
 */
import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import sharp from 'sharp';
import { SITE_NAME } from '../../config';
import { downsample } from '../../lib/charts';
import { lorenzTrajectory } from '../../lib/dynamics';
import { getKnowledge } from '../../lib/knowledge';

type Card = {
  title: string;
  eyebrow: string;
  hue: number;
  subtitle?: string;
};

// Dark-theme values of the categorical palette in src/styles/tokens.css.
/** The dark-theme base of each domain colour (--domain-N in tokens.css), in domain order. */
const HUES = ['#68a5ff', '#ff8950', '#47cf79', '#fcb60d', '#fb78b0', '#05cbc6', '#a491ff', '#fd736d', '#47c6ff', '#dc7ee2', '#b2d546'];

export const getStaticPaths = (async () => {
  const k = await getKnowledge();
  const docs = await getCollection('docs', (e) => e.id !== 'index');
  const paths: { params: { slug: string }; props: Card }[] = [
    { params: { slug: 'default' }, props: { title: 'Mathematics you can run', eyebrow: 'Open-source computational mathematics', hue: 1, subtitle: `${k.projects.length} projects · ${k.concepts.length} concepts · ${k.domains.length} domains` } },
  ];
  for (const entry of docs) {
    const project = k.projectByDoc.get(entry.id);
    const domain = project ? k.domainById.get(project.domain) : undefined;
    paths.push({
      params: { slug: entry.id },
      props: { title: entry.data.title, eyebrow: domain?.name ?? 'Guide', hue: domain?.hue ?? 1, subtitle: project?.languages.join(' · ') },
    });
  }
  for (const c of k.concepts) {
    const domain = k.domainById.get(c.domain)!;
    paths.push({ params: { slug: `concepts/${c.id}` }, props: { title: c.name, eyebrow: `Concept · ${domain.name}`, hue: domain.hue, subtitle: `Used by ${c.usedBy.length} ${c.usedBy.length === 1 ? 'project' : 'projects'}` } });
  }
  for (const d of k.domains) {
    paths.push({ params: { slug: `domains/${d.id}` }, props: { title: d.name, eyebrow: 'Domain', hue: d.hue, subtitle: `${d.projects.length} projects · ${d.concepts.length} concepts` } });
  }
  return paths;
}) satisfies GetStaticPaths;

let attractor: string | undefined;
function attractorPath(): string {
  if (attractor) return attractor;
  const pts = downsample(lorenzTrajectory([0.1, 0, 0], 7000, 0.008).slice(600), 1800);
  const d = pts.map(([x, , z], i) => `${i ? 'L' : 'M'}${(860 + x * 12).toFixed(1)} ${(560 - z * 9.5).toFixed(1)}`).join('');
  attractor = d;
  return d;
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function wrap(text: string, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if ((line + ' ' + word).trim().length > max && line) {
      lines.push(line);
      line = word;
    } else line = (line + ' ' + word).trim();
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

export const GET: APIRoute = async ({ props }) => {
  const { title, eyebrow, hue, subtitle } = props as Card;
  const color = HUES[(hue - 1) % HUES.length]!;
  const lines = wrap(title, title.length > 40 ? 22 : 18);
  const size = lines.length > 2 ? 64 : 76;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#0f1013"/>
  <path d="${attractorPath()}" fill="none" stroke="${color}" stroke-opacity="0.55" stroke-width="1.4"/>
  <rect x="0" y="0" width="14" height="630" fill="${color}"/>
  <text x="80" y="120" font-family="Inter, DejaVu Sans, sans-serif" font-size="28" font-weight="600" fill="#afb1b5" letter-spacing="2">${escape(eyebrow.toUpperCase())}</text>
  ${lines
    .map((l, i) => `<text x="80" y="${215 + i * (size + 12)}" font-family="Source Serif 4, DejaVu Serif, serif" font-size="${size}" font-weight="700" fill="#f3f5f9">${escape(l)}</text>`)
    .join('')}
  ${subtitle ? `<text x="80" y="${215 + lines.length * (size + 12) + 20}" font-family="Inter, DejaVu Sans, sans-serif" font-size="28" fill="#afb1b5">${escape(subtitle)}</text>` : ''}
  <rect x="80" y="520" width="44" height="44" rx="11" fill="#f2f3f5"/>
  <text x="140" y="552" font-family="Source Serif 4, DejaVu Serif, serif" font-size="32" font-weight="700" fill="#f3f5f9">${escape(SITE_NAME)}</text>
</svg>`;
  const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: true, quality: 90 }).toBuffer();
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
