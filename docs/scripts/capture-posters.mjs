#!/usr/bin/env node
/**
 * Regenerates the posters of the live demos: a real screenshot of each browser project running in its
 * embedded mode (`?embed=1`), at the shape of the frame it is shown in on the docs page. The images are
 * written to the path that the manifest's `demo.poster` names (inside the project) and committed, so
 * that building the docs never needs a browser.
 *
 *   node scripts/capture-posters.mjs [project-id ...]     (needs Playwright's Chromium: npx playwright install chromium)
 *
 * Every demo needs a short recipe (how to reach a good-looking state quickly): see RECIPES.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { parse } from 'yaml';

const docsDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(docsDir, '..');
const SKIP = new Set(['.git', 'node_modules', 'build', 'dist', '.venv', 'venv', '.astro']);

/** Per demo: the query/hash to open, and what to do before the picture is taken. */
const RECIPES = {
  'fractal-gh': {
    suffix: '?embed=1#x=-0.74364&y=0.13182&w=0.0001&m=1792&s=1&p=fire',
    run: async (page) => {
      await page.waitForFunction(() => window.mandelbrot?.viewer && !window.mandelbrot.viewer.drawing && window.mandelbrot.viewer.drawnAt > 0, null, { timeout: 90000 });
      await page.waitForTimeout(500);
    },
  },
  'chaos-dotter': {
    suffix: '?embed=1',
    run: async (page) => {
      // Plot a few thousand points at once instead of waiting for the animation.
      await page.evaluate(() => {
        document.querySelector('#nthsidedpolygon').value = '5';
        document.querySelector('#distratio').value = '61.8';
        document.querySelector('#nthsidedpolygon').dispatchEvent(new Event('input'));
        playForSide();
        cancelAnimationFrame(rafId);
        rafId = null;
        for (let i = 0; i < 24000; i++) {
          target = Math.floor(Math.random() * N);
          colorCircle(current[0], current[1], RAD, 'cyan');
          current = ChaosGame.step(current, POINTS[target], distRatio);
        }
        drawVertices();
      });
      await page.waitForTimeout(300);
    },
  },
  genepool: {
    suffix: '?embed=1&seed=poster',
    run: async (page) => {
      await page.waitForFunction(() => window.genepool?.world);
      await page.evaluate(() => window.genepool.advance(1500));
      await page.waitForTimeout(400);
    },
  },
  lenia: {
    suffix: '?embed=1',
    run: async (page) => {
      await page.waitForFunction(() => window.leniaApp?.world && window.leniaApp.frames > 3);
      await page.check('#follow');
      await page.waitForTimeout(2500);
    },
  },
  'primordial-particle-system': {
    suffix: '?embed=1',
    run: async (page) => {
      await page.waitForFunction(() => typeof count === 'number' && count > 10);
      await page.waitForTimeout(9000);
    },
  },
};

function findManifests(dir, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP.has(entry.name)) findManifests(join(dir, entry.name), found);
    } else if (entry.name === 'project.yaml') {
      found.push(join(dir, entry.name));
    }
  }
  return found;
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

function serve(root) {
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const file = join(root, path);
    if (!file.startsWith(root + sep) && file !== root) {
      res.writeHead(403).end();
      return;
    }
    if (!existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

const wanted = new Set(process.argv.slice(2));
const manifests = findManifests(repoRoot)
  .map((file) => ({ file, data: parse(readFileSync(file, 'utf8')) }))
  .filter(({ data }) => data?.demo && (!wanted.size || wanted.has(data.id)));

const browser = await chromium.launch();
try {
  for (const { file, data } of manifests) {
    const recipe = RECIPES[data.id];
    if (!recipe) {
      console.warn(`[posters] ${data.id}: no recipe in capture-posters.mjs, skipped`);
      continue;
    }
    if (!data.demo.poster) {
      console.warn(`[posters] ${data.id}: the manifest names no demo.poster, skipped`);
      continue;
    }
    const projectDir = dirname(file);
    const root = resolve(projectDir, data.demo.root ?? '.');
    const [aw, ah] = data.demo.aspect.split('/').map((n) => Number(n.trim()));
    const width = 1280;
    const height = Math.round((width * ah) / aw);
    const server = await serve(root);
    // The wide poster, and a narrow one for the phone-shaped frame (4:5, below 34rem of width).
    const variants = [
      { suffix: '', width, height, scale: 1 },
      { suffix: '-narrow', width: 400, height: 500, scale: 2 },
    ];
    try {
      for (const v of variants) {
        const page = await browser.newPage({ viewport: { width: v.width, height: v.height }, deviceScaleFactor: v.scale });
        page.on('pageerror', (e) => console.warn(`[posters] ${data.id}: page error: ${e.message}`));
        try {
          await page.goto(`http://127.0.0.1:${server.address().port}/${data.demo.entry}${recipe.suffix}`);
          await recipe.run(page);
          await page.evaluate(() => window.scrollTo(0, 0));
          const png = await page.screenshot();
          const out = join(projectDir, data.demo.poster.replace(/(\.[a-z]+)$/, `${v.suffix}$1`));
          await sharp(png).webp({ quality: 88 }).toFile(out);
          console.log(`[posters] ${data.id}: ${relative(repoRoot, out)} (${v.width} x ${v.height} @${v.scale}x)`);
        } finally {
          await page.close();
        }
      }
    } finally {
      server.close();
    }
  }
} finally {
  await browser.close();
}
