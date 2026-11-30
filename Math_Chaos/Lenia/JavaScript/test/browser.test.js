// Headless browser smoke test for Lenia.html. Run from the Lenia directory with: node --test JavaScript/test/
// Needs the `playwright` package and its Chromium (npm i -g playwright && npx playwright install chromium);
// the test is skipped when they are not installed. The network is blocked, so the CDN libraries
// (KaTeX, Plotly.js) are unavailable and the page must cope without them.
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

const PAGE = pathToFileURL(path.join(__dirname, '..', 'Lenia.html')).href;

test('Lenia.html in headless Chromium (offline)', { skip: chromium ? false : 'Playwright and its Chromium are not installed' }, async (t) => {
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
        if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
    });
    await page.route(/^https?:/, (route) => route.abort());
    try {
        await page.goto(PAGE);
        await page.waitForTimeout(1500);

        await t.test('loads and runs without errors', async () => {
            const gen = await page.evaluate(() => gen);
            await page.waitForTimeout(500);
            assert.ok((await page.evaluate(() => gen)) > gen, 'the simulation advances');
            assert.equal(await page.evaluate(() => typeof window.Plotly), 'undefined', 'Plotly.js is not loaded up front');
            assert.deepEqual(errors, []);
        });

        await t.test('clicking the selected statistics panel again is harmless', async () => {
            await page.click('#StatBtn');
            for (const id of ['stat3', 'stat3', 'stat5', 'stat5', 'stat3']) await page.click('#' + id);
            assert.equal(await page.evaluate(() => lastStatTR), '3');
            assert.deepEqual(errors, []);
        });

        await t.test('a 3D plot without network explains that Plotly.js could not be loaded', async () => {
            await page.click('#PlotBtn');
            await page.click('#PlotPanel input[value="Field"]');
            await page.waitForFunction(() => /could not be loaded/.test(document.getElementById('PlotDiv').textContent));
            assert.deepEqual(errors, []);
        });
    } finally {
        await browser.close();
    }
});
