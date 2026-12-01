// Browser smoke test: serves the app under /Fractal-gh/ and drives it in headless Chromium with
// Playwright. Skipped when the playwright package (with a Chromium build) is not installed.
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

// Width of the visible part of the plane.
const viewWidth = (page) => page.evaluate(() => {
  const c = window.mandelbrot.viewer.fractal.cords;
  return c.xCartMax - c.xCartMin;
});

// Runs `action` and waits until the draw it causes has finished.
async function andDraw(page, action) {
  const before = await page.evaluate(() => window.mandelbrot.viewer.drawnAt);
  await action();
  await page.waitForFunction((t) => {
    const v = window.mandelbrot.viewer;
    return !v.drawing && v.drawnAt > t;
  }, before, { timeout: 30000 });
}

// A tap with `fingers` fingers on the canvas, as touch events.
const tap = (page, fingers, x, y) => page.evaluate(([n, x0, y0]) => {
  const canvas = document.getElementById('fractal-canvas');
  const touches = Array.from({ length: n }, (_, i) => new Touch({ identifier: i, target: canvas, clientX: x0 + 25 * i, clientY: y0 }));
  const fire = (type, active) => canvas.dispatchEvent(new TouchEvent(type, {
    touches: active, targetTouches: active, changedTouches: touches, bubbles: true, cancelable: true,
  }));
  fire('touchstart', touches);
  fire('touchend', []);
}, [fingers, x, y]);

test('app loads under a sub-path, draws, zooms, handles touch and has no errors', { skip: !playwright && 'playwright is not installed' }, async () => {
  const server = await serve(ROOT, PREFIX);
  const base = `http://127.0.0.1:${server.address().port}${PREFIX}`;
  const browser = await playwright.chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 800, height: 600 }, hasTouch: true });
    const page = await context.newPage();
    const failed = [];
    const consoleMessages = [];
    const errors = [];
    page.on('response', (response) => { if (response.status() >= 400) failed.push(response.url()); });
    page.on('console', (message) => consoleMessages.push(`${message.type()}: ${message.text()}`));
    page.on('pageerror', (error) => errors.push(String(error)));

    await page.goto(base, { waitUntil: 'load' });
    // every <link> (icons, manifest, stylesheet) and the manifest's icons resolve under the sub-path
    const links = await page.$$eval('link[href]', (els) => els.map((el) => el.href));
    const manifestUrl = await page.$eval('link[rel=manifest]', (el) => el.href);
    const manifest = await (await page.request.get(manifestUrl)).json();
    for (const icon of manifest.icons) links.push(new URL(icon.src, manifestUrl).href);
    for (const href of links) {
      assert.equal((await page.request.get(href)).status(), 200, href);
      assert.ok(href.startsWith(base), `${href} is outside ${base}`);
    }
    assert.equal(await page.$eval('link[rel=icon]', (el) => el.getAttribute('type')), 'image/svg+xml');

    // launch: the canvas fills the window and most pixels are coloured
    await andDraw(page, () => page.click('#launch-fractal'));
    const stats = await page.evaluate(() => {
      const canvas = document.getElementById('fractal-canvas');
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let coloured = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] || data[i + 1] || data[i + 2]) coloured += 1;
      return { coloured, pixels: data.length / 4, busy: !document.getElementById('drawing').hidden };
    });
    assert.ok(stats.pixels > 0 && stats.coloured > stats.pixels / 4, `${stats.coloured} of ${stats.pixels} pixels drawn`);
    assert.equal(stats.busy, false);
    const fullWidth = await viewWidth(page);

    // a click near the top zooms 5x into the upper half plane (Im(c) > 0)
    const box = await page.$eval('#fractal-canvas', (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    await andDraw(page, () => page.mouse.click(box.x + box.w / 2, box.y + box.h * 0.1));
    const cords = await page.evaluate(() => window.mandelbrot.viewer.fractal.cords);
    assert.ok(cords.yCartMin > 0 && cords.yCartMax > cords.yCartMin, JSON.stringify(cords));
    assert.ok(Math.abs(fullWidth / (await viewWidth(page)) - 5) < 1e-6);

    // Alt + click zooms out 5x, Shift + click shows the whole set again
    await page.keyboard.down('Alt');
    await andDraw(page, () => page.mouse.click(box.x + box.w / 2, box.y + box.h / 2));
    await page.keyboard.up('Alt');
    assert.ok(Math.abs((await viewWidth(page)) - fullWidth) < 1e-9);
    await andDraw(page, () => page.mouse.click(box.x + box.w * 0.3, box.y + box.h * 0.3));
    await page.keyboard.down('Shift');
    await andDraw(page, () => page.mouse.click(box.x + 10, box.y + 10));
    await page.keyboard.up('Shift');
    assert.ok(Math.abs((await viewWidth(page)) - fullWidth) < 1e-9);

    // touch: 1 finger zooms in, 2 zoom out, 3 show the whole set, 4 go back to the launch page
    await andDraw(page, () => tap(page, 1, box.x + box.w * 0.6, box.y + box.h * 0.4));
    assert.ok(Math.abs(fullWidth / (await viewWidth(page)) - 5) < 1e-6);
    await andDraw(page, () => tap(page, 1, box.x + box.w * 0.5, box.y + box.h * 0.5));
    await andDraw(page, () => tap(page, 2, box.x + 50, box.y + 50));
    assert.ok(Math.abs(fullWidth / (await viewWidth(page)) - 5) < 1e-6);
    await andDraw(page, () => tap(page, 3, box.x + 50, box.y + 50));
    assert.ok(Math.abs((await viewWidth(page)) - fullWidth) < 1e-9);
    await andDraw(page, () => tap(page, 1, box.x + box.w / 2, box.y + box.h * 0.1));
    const zoomed = await page.evaluate(() => ({ ...window.mandelbrot.viewer.fractal.cords }));
    await tap(page, 4, box.x + 50, box.y + 50);
    await page.waitForFunction(() => !window.mandelbrot.viewer.exploring && !document.getElementById('launch-page').hidden);

    // relaunching with a higher escape time keeps the place
    await andDraw(page, () => page.click('button[data-escape-time="448"]'));
    const after = await page.evaluate(() => {
      const f = window.mandelbrot.viewer.fractal;
      return { max: f.maxEscapeTime, cords: { ...f.cords } };
    });
    assert.equal(after.max, 448);
    const centre = (c) => [(c.xCartMin + c.xCartMax) / 2, (c.yCartMin + c.yCartMax) / 2];
    assert.ok(centre(after.cords).every((v, i) => Math.abs(v - centre(zoomed)[i]) < 1e-9), JSON.stringify(after.cords));

    // Esc goes back to the launch page
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.mandelbrot.viewer.exploring && !document.getElementById('launch-page').hidden);

    assert.deepEqual(failed, []);
    assert.deepEqual(errors, []);
    assert.deepEqual(consoleMessages, []);

    // a missing page under the app leads back to the app, not to the site root
    const lost = await context.newPage();
    await lost.goto(`${base}no/such/page`);
    await lost.waitForURL(base, { timeout: 10000 });
    assert.equal(lost.url(), base);
  } finally {
    await browser.close();
    server.close();
  }
});
