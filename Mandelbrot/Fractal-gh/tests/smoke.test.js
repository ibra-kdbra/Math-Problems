// Browser smoke test: serves the app under /Fractal-gh/ and drives it in headless Chromium with
// Playwright. Skipped when the playwright package (with a Chromium build) is not installed.
'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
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
const skip = !playwright && 'playwright is not installed';

const fractalState = (page) => page.evaluate(() => {
  const f = window.mandelbrot.viewer.fractal;
  return { cords: { ...f.cords }, width: f.viewWidth, centre: f.centre, max: f.maxEscapeTime, smooth: f.smooth, palette: f.paletteName };
});

// Runs `action` and waits until the draw it causes has finished.
async function andDraw(page, action) {
  const before = await page.evaluate(() => window.mandelbrot.viewer.drawnAt);
  await action();
  await page.waitForFunction((t) => {
    const v = window.mandelbrot.viewer;
    return !v.drawing && v.drawnAt > t;
  }, before, { timeout: 60000 });
}

// Real touch input (pointer events with pointerType touch) through the DevTools protocol.
function touchDriver(cdp) {
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id })),
  });
  return {
    start: (points) => send('touchStart', points),
    move: (points) => send('touchMove', points),
    end: () => send('touchEnd', []),
    async tap(points) {
      await send('touchStart', points);
      await send('touchEnd', []);
    },
  };
}

function watch(page) {
  const log = { failed: [], messages: [], errors: [] };
  page.on('response', (response) => { if (response.status() >= 400) log.failed.push(response.url()); });
  // Chromium warns about repeated getImageData calls: the tests read the canvas several times
  page.on('console', (message) => {
    if (!message.text().includes('willReadFrequently')) log.messages.push(`${message.type()}: ${message.text()}`);
  });
  page.on('pageerror', (error) => log.errors.push(String(error)));
  return log;
}

test('the app loads under a sub-path, draws in workers, and answers mouse, keyboard and touch', { skip, timeout: 240000 }, async () => {
  const server = await serve(ROOT, PREFIX);
  const base = `http://127.0.0.1:${server.address().port}${PREFIX}`;
  const browser = await playwright.chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 800, height: 600 }, hasTouch: true, acceptDownloads: true });
    const page = await context.newPage();
    const log = watch(page);
    const touch = touchDriver(await context.newCDPSession(page));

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
    assert.equal(await page.evaluate(() => window.Fractal === window.mandelbrot.Fractal), true, 'global alias');

    // launch: the canvas fills the window and most pixels are coloured, workers did the work
    await andDraw(page, () => page.click('#launch-fractal'));
    const stats = await page.evaluate(() => {
      const canvas = document.getElementById('fractal-canvas');
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let coloured = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] || data[i + 1] || data[i + 2]) coloured += 1;
      return { coloured, pixels: data.length / 4, busy: !document.getElementById('drawing').hidden, mode: window.mandelbrot.viewer.renderer.mode };
    });
    assert.ok(stats.pixels > 0 && stats.coloured > stats.pixels / 4, `${stats.coloured} of ${stats.pixels} pixels drawn`);
    assert.equal(stats.busy, false);
    assert.match(stats.mode, /workers/);
    const fullWidth = (await fractalState(page)).width;
    const box = await page.$eval('#fractal-canvas', (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    const at = (fx, fy) => ({ x: box.x + box.w * fx, y: box.y + box.h * fy });

    // the picture is the same one a single synchronous draw gives (workers, bands and passes agree)
    const same = await page.evaluate(() => {
      const viewer = window.mandelbrot.viewer;
      const canvas = viewer.el.canvas;
      const shown = Array.from(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data);
      const other = document.createElement('canvas');
      other.width = canvas.width;
      other.height = canvas.height;
      const f = new window.mandelbrot.Fractal(other);
      f.update({ cords: viewer.fractal.cords, distortion: true, maxEscapeTime: viewer.fractal.maxEscapeTime });
      f.draw();
      const expected = Array.from(other.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data);
      return shown.length === expected.length && shown.every((v, i) => v === expected[i]);
    });
    assert.equal(same, true, 'progressive picture equals the direct one');

    // a click near the top zooms 5x into the upper half plane (Im(c) > 0)
    let p = at(0.5, 0.1);
    await andDraw(page, () => page.mouse.click(p.x, p.y));
    let state = await fractalState(page);
    assert.ok(state.cords.yCartMin > 0, JSON.stringify(state.cords));
    assert.ok(Math.abs(fullWidth / state.width - 5) < 1e-6);
    assert.match(await page.evaluate(() => location.hash), /^#x=.*&y=.*&w=.*&m=224&s=1&p=cube$/, 'view in the address bar');

    // Alt + click zooms out 5x, Shift + click shows the whole set again, right-click zooms out
    await page.keyboard.down('Alt');
    p = at(0.5, 0.5);
    await andDraw(page, () => page.mouse.click(p.x, p.y));
    await page.keyboard.up('Alt');
    assert.ok(Math.abs((await fractalState(page)).width - fullWidth) < 1e-9);
    p = at(0.3, 0.3);
    await andDraw(page, () => page.mouse.click(p.x, p.y));
    await page.keyboard.down('Shift');
    await andDraw(page, () => page.mouse.click(box.x + 10, box.y + 10));
    await page.keyboard.up('Shift');
    assert.ok(Math.abs((await fractalState(page)).width - fullWidth) < 1e-9);
    p = at(0.5, 0.5);
    await andDraw(page, () => page.mouse.click(p.x, p.y, { button: 'right' })); // zoom out about the point: wider than before
    assert.ok((await fractalState(page)).width > fullWidth * 4.9);
    await andDraw(page, () => page.keyboard.press('0'));

    // dragging moves the view by the distance dragged
    const before = await fractalState(page);
    const dx = 120;
    const dy = 60;
    const from = at(0.5, 0.5);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 3 });
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 3 });
    await andDraw(page, () => page.mouse.up());
    state = await fractalState(page);
    const perPixel = before.width / box.w;
    assert.ok(Math.abs(state.width - before.width) < 1e-9 * before.width, 'a drag does not change the zoom');
    assert.ok(Math.abs(state.centre.x - (before.centre.x - dx * perPixel)) < 2 * perPixel, `x moved from ${before.centre.x} to ${state.centre.x}`);
    assert.ok(Math.abs(state.centre.y - (before.centre.y + dy * perPixel)) < 2 * perPixel, `y moved from ${before.centre.y} to ${state.centre.y}`);

    // Shift + drag zooms to the rubber-band box
    await andDraw(page, () => page.keyboard.press('0'));
    const a = at(0.55, 0.3);
    const b = at(0.65, 0.4);
    const corner = await page.evaluate(([x0, y0, x1, y1]) => {
      const c = window.mandelbrot.viewer.el.canvas.getBoundingClientRect();
      const f = window.mandelbrot.viewer.fractal;
      const k = c.width / window.mandelbrot.viewer.el.canvas.width * 0 + window.mandelbrot.viewer.el.canvas.width / c.width;
      return { xMin: f.pixelToX((x0 - c.left) * k), xMax: f.pixelToX((x1 - c.left) * k), yMax: f.pixelToY((y0 - c.top) * k), yMin: f.pixelToY((y1 - c.top) * k) };
    }, [a.x, a.y, b.x, b.y]);
    await page.keyboard.down('Shift');
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 });
    await page.mouse.move(b.x, b.y, { steps: 3 });
    assert.equal(await page.$eval('#box', (el) => !el.hidden), true, 'the rubber band is shown');
    await andDraw(page, () => page.mouse.up());
    await page.keyboard.up('Shift');
    assert.equal(await page.$eval('#box', (el) => el.hidden), true);
    state = await fractalState(page);
    const boxCentre = [(corner.xMin + corner.xMax) / 2, (corner.yMin + corner.yMax) / 2];
    assert.ok(Math.abs(state.centre.x - boxCentre[0]) < 1e-9 && Math.abs(state.centre.y - boxCentre[1]) < 1e-9, 'centred on the box');
    assert.ok(state.cords.xCartMax - state.cords.xCartMin >= corner.xMax - corner.xMin - 1e-12, 'the box is inside the view');
    assert.ok((state.cords.yCartMax - state.cords.yCartMin) >= corner.yMax - corner.yMin - 1e-12);

    // the wheel zooms about the pointer, which stays on the same point of the plane
    await andDraw(page, () => page.keyboard.press('0'));
    const w = at(0.62, 0.35);
    const pointBefore = await page.evaluate(([x, y]) => {
      const c = window.mandelbrot.viewer.el.canvas.getBoundingClientRect();
      const k = window.mandelbrot.viewer.el.canvas.width / c.width;
      const f = window.mandelbrot.viewer.fractal;
      return [f.pixelToX((x - c.left) * k), f.pixelToY((y - c.top) * k)];
    }, [w.x, w.y]);
    await page.mouse.move(w.x, w.y);
    await andDraw(page, async () => { await page.mouse.wheel(0, -300); });
    state = await fractalState(page);
    assert.ok(state.width < fullWidth * 0.6, 'zoomed in');
    const pointAfter = await page.evaluate(([x, y]) => {
      const c = window.mandelbrot.viewer.el.canvas.getBoundingClientRect();
      const k = window.mandelbrot.viewer.el.canvas.width / c.width;
      const f = window.mandelbrot.viewer.fractal;
      return [f.pixelToX((x - c.left) * k), f.pixelToY((y - c.top) * k)];
    }, [w.x, w.y]);
    assert.ok(Math.abs(pointAfter[0] - pointBefore[0]) < 1e-9 && Math.abs(pointAfter[1] - pointBefore[1]) < 1e-9, 'the point under the pointer stays put');

    // keyboard: zoom, arrows, escape time, smooth, colour scheme
    await andDraw(page, () => page.keyboard.press('0'));
    await andDraw(page, () => page.keyboard.press('+'));
    state = await fractalState(page);
    assert.ok(Math.abs(fullWidth / state.width - 2) < 1e-9, 'plus zooms in 2x');
    const c0 = state.centre;
    await andDraw(page, () => page.keyboard.press('ArrowRight'));
    state = await fractalState(page);
    assert.ok(state.centre.x > c0.x && Math.abs(state.centre.y - c0.y) < 1e-12, 'right arrow moves the view right');
    await andDraw(page, () => page.keyboard.press('-'));
    await andDraw(page, () => page.keyboard.press('E'));
    assert.equal((await fractalState(page)).max, 448);
    await andDraw(page, () => page.keyboard.press('Shift+E'));
    assert.equal((await fractalState(page)).max, 224);
    await andDraw(page, () => page.keyboard.press('s'));
    assert.equal((await fractalState(page)).smooth, false);
    assert.equal(await page.getAttribute('[data-action=smooth]', 'aria-pressed'), 'false');
    await page.keyboard.press('s');
    await page.keyboard.press('c');
    assert.equal((await fractalState(page)).palette, 'classic');
    await page.keyboard.press('Shift+C');
    assert.equal((await fractalState(page)).palette, 'cube');
    await page.waitForFunction(() => !window.mandelbrot.viewer.drawing);

    // touch: 1 finger zooms in, 2 zoom out, 3 show the whole set, a one-finger drag moves, a pinch zooms
    await andDraw(page, () => touch.tap([at(0.6, 0.4)]));
    assert.ok(Math.abs(fullWidth / (await fractalState(page)).width - 5) < 1e-6);
    await andDraw(page, () => touch.tap([at(0.5, 0.5), at(0.55, 0.5)]));
    assert.ok(Math.abs((await fractalState(page)).width - fullWidth) < 1e-9, 'two-finger tap zooms out');
    await andDraw(page, () => touch.tap([at(0.4, 0.4), at(0.5, 0.4), at(0.6, 0.4)]));
    assert.ok(Math.abs((await fractalState(page)).width - fullWidth) < 1e-9, 'three-finger tap: whole set');
    const t0 = await fractalState(page);
    const s0 = at(0.5, 0.5);
    await touch.start([s0]);
    await touch.move([{ x: s0.x + 40, y: s0.y + 10 }]);
    await touch.move([{ x: s0.x + 80, y: s0.y + 20 }]);
    await andDraw(page, () => touch.end());
    const t1 = await fractalState(page);
    assert.ok(Math.abs(t1.centre.x - (t0.centre.x - 80 * (t0.width / box.w))) < 2 * (t0.width / box.w), 'touch drag moves the view');
    const m = at(0.5, 0.5);
    await touch.start([{ x: m.x - 40, y: m.y }, { x: m.x + 40, y: m.y }]);
    await touch.move([{ x: m.x - 80, y: m.y }, { x: m.x + 80, y: m.y }]);
    await touch.move([{ x: m.x - 120, y: m.y }, { x: m.x + 120, y: m.y }]);
    await andDraw(page, () => touch.end());
    // lifting both fingers: the first lift commits the pinch; the view is now 3x closer
    await page.waitForFunction(() => !window.mandelbrot.viewer.drawing);
    const t2 = await fractalState(page);
    assert.ok(Math.abs(t1.width / t2.width - 3) < 0.05, `pinch zoom ${t1.width / t2.width}`);
    await andDraw(page, () => touch.tap([at(0.4, 0.4), at(0.5, 0.4), at(0.6, 0.4)]));

    // the help dialog opens with ?, keeps the focus, closes with Esc; a second Esc leaves
    await page.keyboard.press('?');
    assert.equal(await page.$eval('#help', (el) => !el.hidden), true);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'help-close');
    await page.keyboard.press('Escape');
    assert.equal(await page.$eval('#help', (el) => el.hidden), true);
    assert.equal(await page.evaluate(() => window.mandelbrot.viewer.exploring), true);

    // saving gives a PNG
    const download = page.waitForEvent('download');
    await page.keyboard.press('p');
    const file = await download;
    assert.match(file.suggestedFilename(), /^mandelbrot_.*\.png$/);

    // accessibility: names for the canvas and every button, a live region with the view
    assert.equal(await page.getAttribute('#fractal-canvas', 'role'), 'img');
    assert.match(await page.getAttribute('#fractal-canvas', 'aria-label'), /centred on .*magnified/);
    const unnamed = await page.$$eval('#toolbar button', (buttons) => buttons.filter((b) => !(b.getAttribute('aria-label') || b.textContent).trim()).length);
    assert.equal(unnamed, 0);
    await page.waitForFunction(() => document.getElementById('announce').textContent.includes('Centre'));

    // relaunching with a higher escape time keeps the place
    await andDraw(page, () => touch.tap([at(0.6, 0.4)]));
    const zoomed = await fractalState(page);
    await touch.tap([at(0.2, 0.2), at(0.3, 0.2), at(0.4, 0.2), at(0.5, 0.2)]);
    await page.waitForFunction(() => !window.mandelbrot.viewer.exploring && !document.getElementById('launch-page').hidden);
    assert.equal(await page.evaluate(() => location.hash), '', 'the address is clean on the start page');
    await andDraw(page, () => page.click('button[data-escape-time="448"]'));
    const after = await fractalState(page);
    assert.equal(after.max, 448);
    assert.ok(Math.abs(after.centre.x - zoomed.centre.x) < 1e-9 && Math.abs(after.centre.y - zoomed.centre.y) < 1e-9);

    // a link with a view opens it directly; a broken one is ignored
    const link = new URL(await page.evaluate(() => { document.querySelector('[data-action=link]').click(); return location.href; }));
    await page.waitForFunction(() => location.hash.startsWith('#x='));
    const hash = await page.evaluate(() => location.hash);
    const second = await context.newPage();
    const log2 = watch(second);
    await second.goto(base + hash);
    await second.waitForFunction(() => window.mandelbrot.viewer.exploring && !window.mandelbrot.viewer.drawing && window.mandelbrot.viewer.drawnAt > 0);
    const opened = await fractalState(second);
    assert.equal(opened.max, 448);
    assert.ok(Math.abs(opened.centre.x - after.centre.x) < 1e-12 * 10 && Math.abs(opened.width - after.width) < 1e-9 * after.width, 'the shared link restores the view');
    assert.ok(link.pathname.startsWith(PREFIX));
    for (const bad of ['#x=1&y=2', '#x=evil&y=0&w=1', '#x=0&y=0&w=1e-30']) {
      const third = await context.newPage();
      await third.goto(base + bad);
      assert.equal(await third.evaluate(() => window.mandelbrot.viewer.exploring), false, bad);
      await third.close();
    }
    assert.deepEqual(log2.errors, []);

    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.mandelbrot.viewer.exploring && !document.getElementById('launch-page').hidden);

    assert.deepEqual(log.failed, []);
    assert.deepEqual(log.errors, []);
    assert.deepEqual(log.messages, []);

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

test('opened from disk (file://) the app draws on the page thread without errors', { skip, timeout: 120000 }, async () => {
  const browser = await playwright.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
    const log = watch(page);
    await page.goto(pathToFileURL(path.join(ROOT, 'index.html')).href);
    await andDraw(page, () => page.click('#launch-fractal'));
    assert.equal(await page.evaluate(() => window.mandelbrot.viewer.renderer.mode), 'page thread');
    const coloured = await page.evaluate(() => {
      const canvas = document.getElementById('fractal-canvas');
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] || data[i + 1] || data[i + 2]) n += 1;
      return n / (data.length / 4);
    });
    assert.ok(coloured > 0.25, `${coloured}`);
    assert.deepEqual(log.errors, []);
    assert.deepEqual(log.messages, []);
  } finally {
    await browser.close();
  }
});

test('at phone width nothing overflows and the controls stay inside the screen', { skip, timeout: 120000 }, async () => {
  const server = await serve(ROOT, PREFIX);
  const base = `http://127.0.0.1:${server.address().port}${PREFIX}`;
  const browser = await playwright.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 700 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const log = watch(page);
    await page.goto(base);
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok((await overflow()) <= 0, 'launch page');
    await andDraw(page, () => page.click('#launch-fractal'));
    assert.ok((await overflow()) <= 0, 'fractal page');
    const outside = await page.$$eval('#toolbar button, #readout', (els) => els.filter((e) => {
      const r = e.getBoundingClientRect();
      return r.left < -0.5 || r.right > window.innerWidth + 0.5 || r.top < -0.5 || r.bottom > window.innerHeight + 0.5;
    }).length);
    assert.equal(outside, 0);
    const small = await page.$$eval('#toolbar button', (els) => els.filter((e) => e.getBoundingClientRect().height < 40).length);
    assert.equal(small, 0, 'touch targets are at least 40 px high');
    await page.keyboard.press('?');
    const card = await page.$eval('.help-card', (e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth; });
    assert.equal(card, true);
    assert.deepEqual(log.errors, []);
    assert.deepEqual(log.messages, []);
  } finally {
    await browser.close();
    server.close();
  }
});

test('?embed=1 opens the picture at once, without the start screen, Exit or fullscreen, and survives the docs-demo message', { skip, timeout: 120000 }, async () => {
  const server = await serve(ROOT, PREFIX);
  const base = `http://127.0.0.1:${server.address().port}${PREFIX}`;
  const browser = await playwright.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
    const log = watch(page);
    await page.goto(`${base}?embed=1`);
    await page.waitForFunction(() => { const v = window.mandelbrot.viewer; return !v.drawing && v.drawnAt > 0; }, null, { timeout: 60000 });
    assert.equal(await page.isVisible('#launch-page'), false);
    assert.equal(await page.isVisible('#stage'), true);
    assert.equal(await page.isVisible('[data-action="exit"]'), false);
    assert.equal(await page.isVisible('[data-action="fullscreen"]'), false);
    // Escape does not bring the start screen back.
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#launch-page'), false);
    // Hidden then visible again: the picture is complete afterwards.
    await page.evaluate(() => window.postMessage({ type: 'docs-demo', visible: false }, window.location.origin));
    await page.evaluate(() => window.postMessage({ type: 'docs-demo', visible: true }, window.location.origin));
    await page.waitForFunction(() => !window.mandelbrot.viewer.drawing, null, { timeout: 60000 });
    assert.deepEqual(log.errors, []);
    assert.deepEqual(log.messages, []);
  } finally {
    await browser.close();
    server.close();
  }
});
