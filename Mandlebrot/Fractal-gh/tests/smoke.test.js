// Browser smoke test: serves the app under /Fractal-gh/ and drives it with headless Chromium
// through Playwright. Skipped when the playwright package (with a Chromium build) is missing.
'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { serve } = require('./static-server.js');

let playwright = null;
try {
  playwright = require('playwright');
} catch {
  playwright = null;
}

const ROOT = path.resolve(__dirname, '..');
const PREFIX = '/Fractal-gh/';

test('app loads under a sub-path, draws, zooms the right way up and has no errors', { skip: !playwright && 'playwright is not installed' }, async () => {
  const server = await serve(ROOT, PREFIX);
  const base = `http://127.0.0.1:${server.address().port}${PREFIX}`;
  const browser = await playwright.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    const failed = [];
    const consoleMessages = [];
    const errors = [];
    page.on('response', (response) => { if (response.status() >= 400) failed.push(response.url()); });
    page.on('console', (message) => consoleMessages.push(`${message.type()}: ${message.text()}`));
    page.on('pageerror', (error) => errors.push(String(error)));

    await page.goto(base, { waitUntil: 'load' });
    // every <link> (icons, manifest) and the manifest's icons resolve under the sub-path
    const links = await page.$$eval('link[href]', (els) => els.map((el) => el.href));
    const manifestUrl = await page.$eval('link[rel=manifest]', (el) => el.href);
    const manifest = await (await page.request.get(manifestUrl)).json();
    for (const icon of manifest.icons) links.push(new URL(icon.src, manifestUrl).href);
    for (const href of links) {
      assert.equal((await page.request.get(href)).status(), 200, href);
      assert.ok(href.startsWith(base), `${href} is outside ${base}`);
    }
    assert.equal(await page.$eval('link[rel=icon]', (el) => el.getAttribute('type')), 'image/svg+xml');

    await page.click('#launch-fractal');
    await page.waitForFunction(() => {
      const app = window.mandelbrotFractal.runningApp;
      return app.fractal.canvas.width > 0 && getComputedStyle(app.elements.loadingFractal).display === 'none';
    }, null, { timeout: 30000 });
    const stats = await page.evaluate(() => {
      const canvas = document.getElementById('fractal-canvas');
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let coloured = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] || data[i + 1] || data[i + 2]) coloured += 1;
      return { coloured, pixels: data.length / 4, width: canvas.width, height: canvas.height };
    });
    assert.ok(stats.coloured > stats.pixels / 4, `only ${stats.coloured} of ${stats.pixels} pixels are drawn`);

    // a click near the top of the canvas zooms into the upper half plane (Im(c) > 0)
    const box = await page.$eval('#fractal-canvas', (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    await page.mouse.click(box.x + box.w / 2, box.y + box.h * 0.1);
    await page.waitForFunction(() => window.mandelbrotFractal.runningApp.fractal.cords.yCartMin > 0, null, { timeout: 30000 });
    const cords = await page.evaluate(() => window.mandelbrotFractal.runningApp.fractal.cords);
    assert.ok(cords.yCartMin > 0 && cords.yCartMax > cords.yCartMin, JSON.stringify(cords));

    assert.deepEqual(failed, []);
    assert.deepEqual(errors, []);
    assert.deepEqual(consoleMessages, []);

    // a missing page under the app redirects back to the app, not to the site root
    const lost = await browser.newPage();
    await lost.goto(`${base}no/such/page`);
    await lost.waitForURL(base, { timeout: 10000 });
    assert.equal(lost.url(), base);
  } finally {
    await browser.close();
    server.close();
  }
});
