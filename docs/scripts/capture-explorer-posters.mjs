#!/usr/bin/env node
/**
 * Regenerates the posters of the interactive explorers: a real picture of each explorer's stage after it
 * has run for a moment, cropped to 16:10 and written to src/assets/explorers/<id>.webp. The project hero,
 * the project cards and the home gallery all use these, so every project shows the same kind of picture
 * at the same shape. The images are committed, so building the docs never needs a browser.
 *
 *   npm run build && node scripts/capture-explorer-posters.mjs [explorer-id ...]
 *
 * It serves docs/dist itself (no preview server needed) and uses Playwright's Chromium.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { parse } from 'yaml';

const docsDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(docsDir, '..');
const dist = join(docsDir, 'dist');
const outDir = join(docsDir, 'src/assets/explorers');
// Hidden folders (.git, .venv, .astro, local tool folders) are skipped by name, below.
const SKIP = new Set(['node_modules', 'build', 'dist', 'venv']);

/** How long to let an explorer run before the picture, and anything to do first (default: 5 s, nothing). */
const RECIPES = {
  buddhabrot: { wait: 14000 },
  physarum: { wait: 9000 },
  'particle-life': { wait: 8000 },
  'gravity-particles': {
    wait: 5000,
    run: async (page, stage) => {
      const box = await stage.boundingBox();
      for (let i = 0; i < 40; i++) {
        await page.mouse.move(box.x + box.width * (0.35 + 0.3 * Math.cos(i / 6)), box.y + box.height * (0.5 + 0.25 * Math.sin(i / 6)));
        await page.waitForTimeout(60);
      }
    },
  },
  'chaos-equations': { wait: 3200 },
  'chaos-patterns': { wait: 6000 },
  'sorting-visualization': { wait: 2500 },
  'path-planning': { wait: 7000 },
  'lorenz-attractor': { wait: 7000 },
  pyspace: { wait: 6000 },
  'fourier-epicycles': { wait: 7000 },
  // The two pendulums part after about eight seconds.
  'double-pendulum': { wait: 8600 },
  // The fractal has finished growing.
  'newton-fractals': { wait: 7000 },
  'random-walks': { wait: 9000 },
  // The turtle has finished the tree.
  'l-systems': { wait: 8000 },
  // The spiral has wound up.
  'prime-patterns': { wait: 9000 },
};

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.mp4': 'video/mp4', '.webm': 'video/webm' };

function serve(root) {
  const server = createServer((req, res) => {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (path.endsWith(sep) || path.endsWith('/')) path = join(path, 'index.html');
    const file = join(root, path);
    if (!file.startsWith(root + sep) && file !== root) return void res.writeHead(403).end();
    if (!existsSync(file)) return void res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

function manifests(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name) || entry.name.startsWith('.')) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) manifests(path, out);
    else if (entry.name === 'project.yaml') out.push(parse(readFileSync(path, 'utf8')));
  }
  return out;
}

/** Hide everything that floats over the picture: tools, live values, transport, hints. */
const CLEAN = `
  [data-explorer-frame] [role="toolbar"], [data-explorer-frame] [aria-label="Live values"],
  [data-explorer-frame] [data-floating], [data-explorer-frame] [class*="_dock"], [data-explorer-frame] [role="status"]:not(.sr-only) { visibility: hidden !important; }
  * { caret-color: transparent !important; }
`;

if (!existsSync(join(dist, 'index.html'))) {
  console.error('Build the site first: npm run build');
  process.exit(1);
}
const explorers = new Set(readdirSync(join(docsDir, 'src/islands/explorers')).filter((d) => !d.startsWith('_')));
const only = new Set(process.argv.slice(2));
const projects = manifests(repoRoot).filter((p) => explorers.has(p.id) && p.docs && (!only.size || only.has(p.id)));
mkdirSync(outDir, { recursive: true });

const server = await serve(dist);
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH || undefined });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, colorScheme: 'light', reducedMotion: 'no-preference' });
let failed = 0;
for (const project of projects) {
  const recipe = RECIPES[project.id] ?? {};
  const page = await context.newPage();
  try {
    await page.goto(`${base}/${project.docs.replace(/^\/|\/$/g, '')}/`, { waitUntil: 'load' });
    await page.addStyleTag({ content: CLEAN });
    await page.evaluate(() => document.querySelector('#explorer')?.scrollIntoView({ block: 'start' }));
    await page.locator(`[data-explorer="${project.id}"][data-state="ready"]`).waitFor({ timeout: 60000 });
    const stage = page.locator('[data-explorer-frame] [role="group"][data-framed]').first();
    await stage.waitFor();
    if (recipe.run) await recipe.run(page, stage);
    await page.waitForTimeout(recipe.wait ?? 5000);
    await page.mouse.move(0, 0);
    const shot = await stage.screenshot({ animations: 'allow' });
    const img = sharp(shot);
    const { width, height } = await img.metadata();
    // Centre crop to 16:10.
    let w = width;
    let h = Math.round((width * 10) / 16);
    if (h > height) {
      h = height;
      w = Math.round((height * 16) / 10);
    }
    const left = Math.round((width - w) / 2);
    const top = Math.round((height - h) / 2);
    const file = join(outDir, `${project.id}.webp`);
    await sharp(shot).extract({ left, top, width: w, height: h }).resize(1280, 800).webp({ quality: 78, effort: 6 }).toFile(file);
    console.log(`ok   ${project.id} -> ${file.replace(docsDir + sep, '')}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${project.id}: ${String(e).split('\n')[0]}`);
  }
  await page.close();
}
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
