// Headless-browser check of GenePool/index.html. Run from Math_Chaos/GenePool with: node --test
// Needs the `playwright` package and its Chromium (npm i -g playwright && npx playwright install chromium);
// without them the test is skipped.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let chromium = null;
try {
    ({ chromium } = require('playwright'));
    if (!fs.existsSync(chromium.executablePath())) chromium = null;   // the package without its browser
} catch {
    chromium = null;
}

const PAGE = pathToFileURL(path.join(__dirname, '..', 'GenePool', 'index.html')).href;
const STEPS = 400;

test('GenePool in headless Chromium', { skip: chromium ? false : 'Playwright and its Chromium are not installed' }, async (t) => {
    const browser = await chromium.launch();
    const errors = [];
    async function open(query) {
        const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
        page.on('requestfailed', (r) => errors.push(`failed to load ${r.url()}`));
        await page.goto(PAGE + query);
        await page.waitForFunction(() => window.genepool && window.genepool.world);
        return page;
    }

    try {
        await t.test(`runs ${STEPS} steps without errors and shows the creatures`, async () => {
            const page = await open('?seed=browser&paused=1');
            const state = await page.evaluate((n) => {
                genepool.advance(n);
                return { time: genepool.world.time, creatures: genepool.world.creatures.length, drawn: genepool.renderer.drawn };
            }, STEPS);
            assert.equal(state.time, STEPS);
            assert.ok(state.creatures > 100, `${state.creatures} creatures`);
            assert.ok(state.drawn === state.creatures, `${state.drawn} of ${state.creatures} drawn in the whole-pool view`);
            // Creatures are drawn in saturated colours on blue water: count such pixels on the canvas,
            // leaving out the food colour (#b7e35a).
            const coloured = await page.evaluate(() => {
                const c = document.getElementById('pool');
                const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
                let n = 0;
                for (let i = 0; i < data.length; i += 4) {
                    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
                    const food = Math.abs(r - 183) + Math.abs(g - 227) + Math.abs(b - 90) < 40;
                    if (!food && Math.max(r, g, b) - Math.min(r, g, b) > 90 && (r > 120 || g > 170)) n++;
                }
                return n;
            });
            assert.ok(coloured > 2000, `${coloured} creature-coloured pixels`);
            await page.close();
            assert.deepEqual(errors, []);
        });

        await t.test('runs on its own when not paused', async () => {
            const page = await open('?seed=live');
            await page.waitForTimeout(2500);
            const time = await page.evaluate(() => genepool.world.time);
            assert.ok(time > 20, `${time} steps in 2.5 s`);
            await page.close();
            assert.deepEqual(errors, []);
        });

        await t.test('?seed= repeats a run', async () => {
            async function state(seed) {
                const page = await open(`?seed=${seed}&paused=1`);
                const json = await page.evaluate(() => {
                    genepool.advance(300);
                    return JSON.stringify(genepool.world.toJSON());
                });
                await page.close();
                return json;
            }
            const a = await state('42');
            assert.equal(await state('42'), a);
            assert.notEqual(await state('43'), a);
            assert.deepEqual(errors, []);
        });

        await t.test('every button can be clicked without errors', async () => {
            const page = await open('?seed=buttons&paused=1');
            await page.evaluate(() => genepool.select(genepool.world.creatures[0].id));
            const ids = await page.$$eval('button[id]', (bs) => bs.map((b) => b.id));
            assert.ok(ids.length >= 19, `${ids.length} buttons`);
            for (const id of ids) {
                if (id === 'load-pool' || id === 'load-genome') continue;   // open a file chooser; tested below
                await page.evaluate((i) => { const d = document.getElementById(i).closest('details'); if (d) d.open = true; }, id);
                if (await page.isEnabled('#' + id)) {
                    const download = id.startsWith('save') ? page.waitForEvent('download') : null;
                    await page.click('#' + id);
                    if (download) await download;
                }
            }
            for (const option of await page.$$eval('#preset option', (os) => os.map((o) => o.value))) {
                await page.selectOption('#preset', option);
                await page.click('#new-pool');
                await page.evaluate(() => genepool.advance(20));
            }
            for (const option of await page.$$eval('#chart-kind option', (os) => os.map((o) => o.value))) {
                await page.selectOption('#chart-kind', option);
            }
            await page.selectOption('#tracking', 'fastest');
            await page.keyboard.press('Space');
            await page.waitForTimeout(500);
            await page.close();
            assert.deepEqual(errors, []);
        });

        await t.test('a pool and a genome survive saving to a file and loading it back', async () => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'genepool-'));
            try {
                const page = await open('?seed=files&paused=1');
                await page.evaluate(() => genepool.advance(250));
                const before = await page.evaluate(() => JSON.stringify(genepool.world.toJSON()));
                const [poolDownload] = await Promise.all([page.waitForEvent('download'), page.click('#save-pool')]);
                const poolFile = path.join(dir, 'pool.json');
                await poolDownload.saveAs(poolFile);
                assert.equal(fs.readFileSync(poolFile, 'utf8'), before);

                await page.evaluate(() => genepool.advance(100));   // move on, then go back by loading the file
                await page.setInputFiles('#pool-file', poolFile);
                await page.waitForFunction((t) => genepool.world.time === t, JSON.parse(before).time);
                assert.equal(await page.evaluate(() => JSON.stringify(genepool.world.toJSON())), before);

                const genes = await page.evaluate(() => {
                    const c = genepool.world.creatures[3];
                    genepool.select(c.id);
                    return GenePool.toHex(c.genes);
                });
                const [genomeDownload] = await Promise.all([page.waitForEvent('download'), page.click('#save-genome')]);
                const genomeFile = path.join(dir, 'genome.json');
                await genomeDownload.saveAs(genomeFile);
                const count = await page.evaluate(() => genepool.world.creatures.length);
                await page.setInputFiles('#genome-file', genomeFile);
                await page.waitForFunction((n) => genepool.world.creatures.length === n + 1, count);
                const added = await page.evaluate(() => GenePool.toHex(genepool.world.creatures.at(-1).genes));
                assert.equal(added, genes);
                await page.close();
                assert.deepEqual(errors, []);
            } finally {
                fs.rmSync(dir, { recursive: true, force: true });
            }
        });
    } finally {
        await browser.close();
    }
});
