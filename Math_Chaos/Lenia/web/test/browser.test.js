// The page in headless Chromium, offline, from file://. Run with: node --test 'web/test/*.test.js'
// Needs the `playwright` package and its Chromium (npm i -g playwright && npx playwright install chromium);
// skipped when they are not installed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let chromium = null;
try {
    ({ chromium } = require('playwright'));
    if (!fs.existsSync(chromium.executablePath())) chromium = null;
} catch {
    chromium = null;
}

const PAGE = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;

test('index.html in headless Chromium', { skip: chromium ? false : 'Playwright and its Chromium are not installed' }, async (t) => {
    const browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1300, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    const errors = [];
    const outside = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('request', (r) => { if (!r.url().startsWith('file:') && !r.url().startsWith('blob:')) outside.push(r.url()); });
    try {
        await page.goto(PAGE);
        await page.waitForFunction(() => window.leniaApp && window.leniaApp.world.steps > 20);

        await t.test('runs a creature without errors or network requests', async () => {
            const before = await page.evaluate(() => leniaApp.world.steps);
            await page.waitForTimeout(300);
            assert.ok((await page.evaluate(() => leniaApp.world.steps)) > before);
            assert.deepEqual(outside, []);
            assert.deepEqual(errors, []);
            const rows = await page.$$eval('#stats tr', (trs) => trs.map((tr) => tr.textContent));
            assert.ok(rows.some((r) => r.startsWith('mass')));
        });

        await t.test('pause and single steps', async () => {
            await page.click('#play');
            const paused = await page.evaluate(() => leniaApp.world.steps);
            await page.waitForTimeout(200);
            assert.equal(await page.evaluate(() => leniaApp.world.steps), paused);
            await page.click('#step');
            await page.keyboard.press('n');
            assert.equal(await page.evaluate(() => leniaApp.world.steps), paused + 2);
        });

        await t.test('every creature in the catalogue loads and lives for 100 steps', async () => {
            const report = await page.evaluate(() => {
                const ids = Array.from(document.querySelectorAll('#creature option')).map((o) => o.value);
                return ids.map((id) => {
                    leniaApp.selectCreature(id);
                    const w = leniaApp.world;
                    const m0 = w.cells.reduce((a, b) => a + b, 0);
                    w.step(100);
                    const m1 = w.cells.reduce((a, b) => a + b, 0);
                    return { id, ratio: m1 / m0, radius: w.rule.radius };
                });
            });
            assert.ok(report.length >= 8);
            for (const r of report) assert.ok(r.ratio > 0.7 && r.ratio < 1.3, `${r.id}: mass ratio ${r.ratio}`);
        });

        await t.test('rule controls rebuild the kernel and reject bad input', async () => {
            await page.fill('#peaks', '0.5, 1');
            await page.dispatchEvent('#peaks', 'change');
            assert.deepEqual(await page.evaluate(() => leniaApp.world.rule.peaks), [0.5, 1]);
            await page.selectOption('#kernel', 'exponential');
            await page.selectOption('#growth', 'gaussian');
            const rule = await page.evaluate(() => leniaApp.world.rule);
            assert.equal(rule.kernel, 'exponential');
            assert.equal(rule.growth, 'gaussian');
            const sum = await page.evaluate(() => leniaApp.world.patch.values.reduce((a, b) => a + b, 0));
            assert.ok(Math.abs(sum - 1) < 1e-12);
            await page.fill('#peaks', '0, 0');
            await page.dispatchEvent('#peaks', 'change');
            assert.match(await page.textContent('#rule-error'), /peaks/);
            for (const view of ['potential', 'growth', 'kernel', 'cells']) await page.selectOption('#view', view);
            await page.selectOption('#size', '256');
            assert.equal(await page.evaluate(() => leniaApp.world.rows), 256);
            assert.deepEqual(errors, []);
        });

        await t.test('soup, drawing, rotation and pattern export / import', async () => {
            await page.focus('#world'); // keys typed into a form control are not shortcuts
            await page.keyboard.press('c');
            assert.ok(await page.evaluate(() => leniaApp.world.cells.every((v) => v === 0)));
            await page.keyboard.press('s');
            assert.ok(await page.evaluate(() => leniaApp.world.cells.some((v) => v > 0)));
            await page.keyboard.press('c');
            assert.ok(await page.evaluate(() => leniaApp.world.cells.every((v) => v === 0)));
            await page.selectOption('#tool', 'paint');
            const box = await page.locator('#world').boundingBox();
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await page.mouse.down();
            await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 10);
            await page.mouse.up();
            assert.ok(await page.evaluate(() => leniaApp.world.cells.some((v) => v > 0.2)));
            await page.selectOption('#creature', { index: 0 });
            await page.click('#rotate');
            await page.click('#mirror');
            await page.click('details:has(#pattern-text) > summary'); // open the closed panel
            await page.click('#pattern-export');
            const entry = JSON.parse(await page.inputValue('#pattern-text'));
            assert.ok(entry.rows > 0 && entry.cols > 0 && typeof entry.cells === 'string');
            await page.focus('#world');
            await page.keyboard.press('c');
            assert.ok(await page.evaluate(() => leniaApp.world.cells.every((v) => v === 0)));
            await page.click('#pattern-load');
            assert.ok(await page.evaluate(() => leniaApp.world.cells.some((v) => v > 0.2)));
            assert.deepEqual(errors, []);
        });

        await t.test('PNG and GIF downloads', async () => {
            const png = page.waitForEvent('download');
            await page.click('#png');
            const pngBytes = fs.readFileSync(await (await png).path());
            assert.deepEqual([...pngBytes.subarray(1, 4)], [0x50, 0x4e, 0x47]); // "PNG"
            const gif = page.waitForEvent('download');
            await page.click('#gif');
            await page.waitForTimeout(400);
            await page.click('#gif'); // stop early
            const gifBytes = fs.readFileSync(await (await gif).path());
            assert.equal(gifBytes.subarray(0, 6).toString('latin1'), 'GIF89a');
            assert.equal(gifBytes[gifBytes.length - 1], 0x3b);
            assert.deepEqual(errors, []);
        });
    } finally {
        await browser.close();
    }
});
