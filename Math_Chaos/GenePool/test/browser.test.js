// Headless browser smoke test for GenePool/index.html. Run from the Math_Chaos/GenePool directory with: node --test
// Needs the `playwright` package and its Chromium (npm i -g playwright && npx playwright install chromium);
// the test is skipped when they are not installed.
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

const PAGE = pathToFileURL(path.join(__dirname, '..', 'GenePool', 'index.html')).href;

test('GenePool in headless Chromium', { skip: chromium ? false : 'Playwright and its Chromium are not installed' }, async (t) => {
    const browser = await chromium.launch();
    const errors = [];
    async function open(query = '', manual = false) {
        const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
        page.on('requestfailed', (r) => errors.push(`failed to load ${r.url()}`));
        if (manual) {
            // Drop the simulation's own update timer so the test can step it.
            await page.addInitScript(() => {
                const setTimeoutOriginal = window.setTimeout;
                window.setTimeout = function (f, ...rest) {
                    return f === 'genePool.update()' ? 0 : setTimeoutOriginal.call(window, f, ...rest);
                };
            });
        }
        await page.goto(PAGE + query);
        return page;
    }

    try {
        await t.test('runs for 10 s without errors and shows a real frame rate', async () => {
            const page = await open();
            await page.waitForTimeout(5000);
            const steps = await page.evaluate(() => genePool.getTimeStep());
            const fps1 = await page.evaluate(() => genePool.getFrameRate());
            await page.waitForTimeout(5000);
            const fps2 = await page.evaluate(() => genePool.getFrameRate());
            assert.ok((await page.evaluate(() => genePool.getTimeStep())) > steps, 'the simulation advances');
            assert.ok(fps1 > 1 && fps1 < 1000 && fps2 > 1 && fps2 < 1000, `frame rate ${fps1}, ${fps2}`);
            await page.close();
            assert.deepEqual(errors, []);
        });

        await t.test('every visible button can be clicked without errors', async () => {
            const page = await open();
            await page.waitForTimeout(1000);
            const ids = await page.$$eval('button[id]', (bs) => bs.filter((b) => b.offsetParent !== null).map((b) => b.id));
            assert.ok(ids.length > 40, `${ids.length} buttons`);
            for (const id of ids) {
                if (await page.isVisible('#' + id)) await page.click('#' + id, { timeout: 2000 }).catch(() => {});
            }
            await page.waitForTimeout(500);
            await page.close();
            assert.deepEqual(errors, []);
        });

        await t.test('?seed= reproduces a run', async () => {
            async function run(seed) {
                const page = await open('?seed=' + seed, true);
                await page.waitForTimeout(300);
                const state = await page.evaluate(() => {
                    for (let i = 0; i < 300; i++) genePool.update();
                    const data = genePool.getPoolData();
                    for (const key of Object.keys(data)) if (key.startsWith('camera')) delete data[key];  // the camera follows the wall clock
                    return JSON.stringify(data);
                });
                await page.close();
                return state;
            }
            const a = await run('42');
            const b = await run('42');
            const c = await run('43');
            assert.equal(a, b);
            assert.notEqual(a, c);
            assert.deepEqual(errors, []);
        });
    } finally {
        await browser.close();
    }
});
