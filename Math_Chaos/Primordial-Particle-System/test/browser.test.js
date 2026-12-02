// Headless browser checks for PPSv1.0.html and PPSv5.2.html. Run from the project directory with: node --test
// Needs the `playwright` package and its Chromium (npm i -g playwright && npx playwright install chromium);
// the test is skipped when Playwright is not installed. Google Fonts requests are blocked, so it runs offline.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let chromium = null;
try {
  ({ chromium } = require('playwright'));
} catch {
  chromium = null;
}
// Playwright without its browser download: skip rather than fail.
if (chromium && !require('node:fs').existsSync(chromium.executablePath())) chromium = null;

const DIR = path.join(__dirname, '..');
const V1 = pathToFileURL(path.join(DIR, 'PPSv1.0.html')).href;
const V5 = pathToFileURL(path.join(DIR, 'PPSv5.2.html')).href;

// Compares every particle's N with an O(n^2) count using the same wrapped metric.
const BRUTE_V1 = `(() => {
  if (!paused) playPause();
  v = 0; step();  // count with v = 0 so the particles do not move afterwards
  let mismatches = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const sx = scope(p[j].x - p[i].x + vw / 2, vw) - vw / 2, sy = scope(p[j].y - p[i].y + vh / 2, vh) - vh / 2;
      if (sx * sx + sy * sy <= r * r) c++;
    }
    if (c !== p[i].N) mismatches++;
  }
  return { mismatches, xCells: Math.floor(vw / r), yCells: Math.floor(vh / r) };
})()`;
const BRUTE_V5 = `(() => {
  if (!paused) playPause();
  countNeighbours();
  let mismatches = 0;
  for (let i = 0; i < number; i++) {
    let c = 0;
    const r2 = species[i % species.length].r2;
    for (let j = 0; j < number; j++) {
      if (i === j) continue;
      const sx = scope(particle[j].x - particle[i].x + cw2, cw) - cw2, sy = scope(particle[j].y - particle[i].y + ch2, ch) - ch2;
      if (sx * sx + sy * sy <= r2) c++;
    }
    if (c !== particle[i].N) mismatches++;
  }
  return { mismatches, xCells: Math.floor(cw / rMax), yCells: Math.floor(ch / rMax) };
})()`;

test('Primordial Particle System pages in headless Chromium', { skip: chromium ? false : 'Playwright and its Chromium are not installed' }, async (t) => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.route(/^https?:/, (route) => route.abort());
  const errors = [];
  async function open(url) {
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`${url}: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(`${url}: ${m.text()}`);
    });
    await page.goto(url);
    await page.waitForTimeout(200);
    return page;
  }

  try {
    await t.test('both pages load and run without errors', async () => {
      for (const url of [V1, V5]) {
        const page = await open(url);
        await page.waitForTimeout(500);
        await page.close();
      }
      const page = await open(V5);
      const thumbs = await page.$$eval('#presets img', (imgs) => imgs.map((i) => i.complete && i.naturalWidth > 0));
      assert.equal(thumbs.length, 18);
      assert.ok(thumbs.every(Boolean), 'every preset thumbnail loads');
      await page.close();
      assert.deepEqual(errors, []);
    });

    await t.test('neighbour counts equal brute force, also with fewer than 3 grid cells per axis', async () => {
      for (const [n, d] of [[600, 8], [100, 100]]) {
        const p1 = await open(`${V1}?0,0,0.1,${n},${d},0.1,1,25,0`);
        const r1 = await p1.evaluate(BRUTE_V1);
        await p1.close();
        assert.equal(r1.mismatches, 0, `v1.0 n=${n} d=${d} (${r1.xCells} x ${r1.yCells} cells)`);
        const p5 = await open(`${V5}?0,0,10,50,${n},${d},0,10,0,30,1,90,1`);
        const r5 = await p5.evaluate(BRUTE_V5);
        await p5.close();
        assert.equal(r5.mismatches, 0, `v5.2 n=${n} d=${d} (${r5.xCells} x ${r5.yCells} cells)`);
      }
      assert.deepEqual(errors, []);
    });

    await t.test('v1.0 and v5.2 move a lone particle identically: turn by alpha, then step along the new heading', async () => {
      const alpha = 17, v = 4;
      const p1 = await open(V1);
      const t1 = await p1.evaluate(([alphaDeg, speed]) => {
        if (!paused) playPause();
        n = 1; a = (alphaDeg / 180) * Math.PI; b = 0; v = speed;
        Object.assign(p[0], { x: 300, y: 300, phi: 0.3, phiSin: Math.sin(0.3), phiCos: Math.cos(0.3) });
        const out = [];
        for (let k = 0; k < 5; k++) { step(); out.push([p[0].x, p[0].y, p[0].phi]); }
        return out;
      }, [alpha, v]);
      await p1.close();
      const p5 = await open(V5);
      const t5 = await p5.evaluate(([alphaDeg, speed]) => {
        if (!paused) playPause();
        number = 1;
        species[0].alphaRadians = (alphaDeg / 180) * Math.PI; species[0].betaRadians = 0; species[0].v = speed;
        species.length = 1;
        Object.assign(particle[0], { x: 300, y: 300, phi: 0.3, phiSin: Math.sin(0.3), phiCos: Math.cos(0.3) });
        const out = [];
        for (let k = 0; k < 5; k++) { countNeighbours(); moveParticles(); out.push([particle[0].x, particle[0].y, particle[0].phi]); }
        return out;
      }, [alpha, v]);
      await p5.close();
      let x = 300, y = 300, phi = 0.3;
      for (let k = 0; k < 5; k++) {
        phi += (alpha / 180) * Math.PI;
        x += v * Math.cos(phi);
        y += v * Math.sin(phi);
        for (const [label, traj] of [['v1.0', t1], ['v5.2', t5]]) {
          assert.ok(Math.abs(traj[k][0] - x) < 1e-9 && Math.abs(traj[k][1] - y) < 1e-9, `${label} step ${k}: ${traj[k]}`);
          assert.ok(Math.abs(traj[k][2] - phi) < 1e-9, `${label} heading step ${k}`);
        }
      }
      assert.deepEqual(errors, []);
    });

    await t.test('v1.0: unknown presets and malformed settings load the default preset', async () => {
      for (const q of ['?99', '?abc', '?1,2', '?0,0,0.1,600', '?0,0,0.1,600,8,0.1,1,15,7']) {
        const page = await open(V1 + q);
        const state = await page.evaluate(() => [Math.round((a / Math.PI) * 180), Math.round((b / Math.PI) * 180), g, n, d]);
        await page.close();
        assert.deepEqual(state, [180, 17, 0.134, 600, 8], q);
      }
      assert.deepEqual(errors, []);
    });

    await t.test('v1.0: the share links reopen the same settings', async () => {
      const page = await open(V1 + '?3');
      await page.evaluate(() => { window.open = (href) => { window.openedUrl = href; }; });
      await page.evaluate(() => link(0));
      const presetUrl = await page.evaluate(() => window.openedUrl);
      assert.equal(presetUrl, V1 + '?3');

      await page.evaluate(() => { change('alpha', '-23.5'); change('number', '700'); });
      await page.evaluate(() => link(0));
      const speciesUrl = await page.evaluate(() => window.openedUrl);
      await page.evaluate(() => link(1));
      const envUrl = await page.evaluate(() => window.openedUrl);
      await page.close();
      assert.equal(speciesUrl, V1 + '?-23.5,-4,0.166');
      assert.equal(envUrl, V1 + '?-23.5,-4,0.166,700,8,0.1,0.4,25,0');

      const reopened = await open(envUrl);
      const state = await reopened.evaluate(() => [Math.round((a / Math.PI) * 1800) / 10, Math.round((b / Math.PI) * 1800) / 10, g, n, d, s, o, f, dist]);
      await reopened.close();
      assert.deepEqual(state, [-23.5, -4, 0.166, 700, 8, 0.1, 0.4, 25, 0]);
      assert.deepEqual(errors, []);
    });

    await t.test('?embed=1 drops the title bar, draws icons without fonts, starts running and pauses on the docs-demo message', async () => {
      const page = await open(V5 + '?embed=1');
      await page.waitForTimeout(500);
      assert.equal(await page.isVisible('#title'), false);
      assert.equal(await page.isVisible('#footer'), false);
      assert.equal(await page.evaluate(() => paused), false, 'the simulation runs at once');
      assert.equal(await page.evaluate(() => demo), 0, 'embed=1 is not read as a setting');
      const icons = await page.$$eval('#mediacontrols button', (buttons) => buttons.map((b) => ({ label: b.getAttribute('aria-label'), svg: !!b.querySelector('svg'), text: b.textContent.trim() })));
      assert.ok(icons.every((i) => i.svg && i.label && i.text === ''), JSON.stringify(icons));
      assert.equal(await page.evaluate(() => document.fonts.check('16px "Material Icons"') && document.querySelectorAll('.material-icons').length > 0), false);
      await page.evaluate(() => window.postMessage({ type: 'docs-demo', visible: false }, '*'));
      assert.equal(await page.evaluate(() => paused), true, 'paused while out of sight');
      await page.evaluate(() => window.postMessage({ type: 'docs-demo', visible: true }, '*'));
      assert.equal(await page.evaluate(() => paused), false, 'continues when back');
      await page.close();
      assert.deepEqual(errors, []);
    });
  } finally {
    await browser.close();
  }
});
