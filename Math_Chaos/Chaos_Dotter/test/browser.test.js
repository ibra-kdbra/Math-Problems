// Headless browser checks for index.html. Run from the project directory with: node --test
// Needs the `playwright` package and its Chromium (npm i -g playwright && npx playwright install chromium);
// the test is skipped when Playwright is not installed.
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

const PAGE = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;

// Waits for `frames` animation frames inside the page.
function frames(page, count) {
    return page.evaluate((n) => new Promise((resolve) => {
        let left = n;
        const tick = () => (--left <= 0 ? resolve() : requestAnimationFrame(tick));
        requestAnimationFrame(tick);
    }), count);
}

test('index.html in headless Chromium', { skip: chromium ? false : 'Playwright and its Chromium are not installed' }, async (t) => {
    const browser = await chromium.launch();
    const page = await browser.newPage();
    const external = [];
    const errors = [];
    page.on('request', (r) => { if (!r.url().startsWith('file:')) external.push(r.url()); });
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
    try {
        await page.goto(PAGE);
        await frames(page, 5);

        await t.test('loads with no external requests and no errors', () => {
            assert.deepEqual(external, []);
            assert.deepEqual(errors, []);
        });

        await t.test('GitHub link points at the project folder', async () => {
            const href = await page.getAttribute('header a', 'href');
            assert.equal(href, 'https://github.com/ibra-kdbra/Math-Problems/tree/main/Math_Chaos/Chaos_Dotter');
        });

        await t.test('five restarts still run a single loop', async () => {
            await page.fill('#nthsidedpolygon', '5');
            await page.fill('#distratio', '50');
            for (let i = 0; i < 5; i++) await page.click('#play');
            const before = await page.evaluate(() => pointsPlotted);
            await frames(page, 20);
            const after = await page.evaluate(() => pointsPlotted);
            const perFrame = await page.evaluate(() => STEPS_PER_FRAME);
            // One loop plots STEPS_PER_FRAME points per frame; five loops would plot five times as many.
            assert.ok(after - before <= perFrame * 22, `plotted ${after - before} points in 20 frames`);
            assert.ok(after - before >= perFrame * 10, `plotted ${after - before} points in 20 frames`);
        });

        await t.test('an empty ratio falls back to 61.8 % and the point stays on the canvas', async () => {
            await page.fill('#nthsidedpolygon', '5');
            await page.fill('#distratio', '');
            await page.click('#play');
            await frames(page, 30);
            assert.equal(await page.inputValue('#distratio'), '61.8');
            assert.equal(await page.evaluate(() => distRatio), 0.618);
            assert.match(await page.textContent('#message'), /between 0 and 100/);
            const [x, y] = await page.evaluate(() => current);
            assert.ok(x >= 0 && x <= 800 && y >= 0 && y <= 600, `point escaped to ${x}, ${y}`);
        });

        await t.test('invalid vertex counts are rejected with a message', async () => {
            await page.fill('#distratio', '50');
            await page.fill('#nthsidedpolygon', '4');
            await page.click('#play');
            for (const bad of ['3.5', '-1', '1e6', '']) {
                await page.fill('#nthsidedpolygon', bad);
                await page.click('#play');
                assert.match(await page.textContent('#message'), /whole number from 3 to 50/, bad);
                assert.equal(await page.evaluate(() => N), 4, bad);
            }
        });

        await t.test('after switching from 6 to 3 vertices no point lies outside the new triangle', async () => {
            await page.fill('#distratio', '50');
            await page.fill('#nthsidedpolygon', '6');
            await page.click('#play');
            await frames(page, 10);
            await page.fill('#nthsidedpolygon', '3');
            await page.click('#play');
            await frames(page, 60);
            const outside = await page.evaluate(() => {
                const ctx = document.querySelector('#mycanvas').getContext('2d');
                const { width, height } = ctx.canvas;
                const data = ctx.getImageData(0, 0, width, height).data;
                const v = POINTS;
                const inside = (x, y) => {
                    for (let k = 0; k < 3; k++) {
                        const a = v[k];
                        const b = v[(k + 1) % 3];
                        const cross = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
                        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
                        if (cross / len < -2) return false;
                    }
                    return true;
                };
                const nearVertex = (x, y) => v.some(([vx, vy]) => Math.hypot(x - vx, y - vy) <= 12);
                let count = 0;
                for (let y = 0; y < height; y++) {
                    for (let x = 0; x < width; x++) {
                        const i = 4 * (y * width + x);
                        const lit = data[i] + data[i + 1] + data[i + 2] > 60;
                        if (lit && !inside(x + 0.5, y + 0.5) && !nearVertex(x + 0.5, y + 0.5)) count++;
                    }
                }
                return count;
            });
            assert.equal(outside, 0);
            assert.deepEqual(errors, []);
        });
    } finally {
        await browser.close();
    }
});

test('index.html?embed=1 hides the page chrome, fills the frame and pauses on the docs-demo message', { skip: chromium ? false : 'Playwright and its Chromium are not installed' }, async () => {
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 900, height: 560 } });
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    try {
        await page.goto(`${PAGE}?embed=1`);
        await frames(page, 5);
        assert.equal(await page.isVisible('header'), false);
        assert.equal(await page.isVisible('details'), false);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert.ok(overflow <= 0, `horizontal overflow of ${overflow}px`);
        const box = await page.locator('#mycanvas').boundingBox();
        assert.ok(box.width > 500 && box.height > 400, `canvas is ${box.width} x ${box.height}`);
        // Hidden: no more points; visible again: plotting resumes.
        await page.evaluate(() => window.postMessage({ type: 'docs-demo', visible: false }, '*'));
        await frames(page, 3);
        const paused = await page.evaluate(() => pointsPlotted);
        await frames(page, 10);
        assert.equal(await page.evaluate(() => pointsPlotted), paused);
        await page.evaluate(() => window.postMessage({ type: 'docs-demo', visible: true }, '*'));
        await frames(page, 10);
        assert.ok((await page.evaluate(() => pointsPlotted)) > paused);
        // A phone-width frame stacks the controls under the picture.
        await page.setViewportSize({ width: 340, height: 425 });
        await frames(page, 3);
        assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
        assert.deepEqual(errors, []);
    } finally {
        await browser.close();
    }
});
