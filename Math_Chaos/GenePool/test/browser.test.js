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

        await t.test('every button, tab, preset, chart and tracking mode works without errors', async () => {
            const page = await open('?seed=buttons&paused=1');
            await page.evaluate(() => genepool.select(genepool.world.creatures[0].id));
            const tabs = await page.$$eval('[role=tab]', (ts) => ts.map((b) => b.id));
            assert.equal(tabs.length, 5);
            for (const tab of tabs) {
                await page.click('#' + tab);
                const ids = await page.$$eval('.tabpanel:not([hidden]) button[id], .dock button[id]', (bs) => bs.map((b) => b.id));
                for (const id of ids) {
                    if (['load-pool', 'load-genome', 'norender', 'help-open'].includes(id)) continue;   // file choosers, dialogs: below
                    if (id === 'pause' || id === 'new-pool' || await page.isEnabled('#' + id) === false) continue;
                    const download = id.startsWith('save') || id === 'download-csv' ? page.waitForEvent('download') : null;
                    await page.click('#' + id);
                    if (download) await download;
                    await page.evaluate(() => { if (!genepool.selected()) genepool.select(genepool.world.creatures[0].id); });
                }
            }
            await page.click('#tab-btn-pool');
            for (const option of await page.$$eval('#preset option', (os) => os.map((o) => o.value))) {
                await page.selectOption('#preset', option);
                await page.click('#new-pool');
                await page.evaluate(() => genepool.advance(30));
            }
            await page.click('#tab-btn-graph');
            for (const option of await page.$$eval('#chart-kind option', (os) => os.map((o) => o.value))) {
                await page.selectOption('#chart-kind', option);
                await page.evaluate(() => genepool.advance(60));
            }
            await page.click('#tab-btn-pool');
            for (const option of await page.$$eval('#tracking option', (os) => os.map((o) => o.value))) {
                await page.selectOption('#tracking', option);
                await page.evaluate(() => genepool.advance(80));
                await page.waitForTimeout(80);
            }
            await page.selectOption('#trails', 'all');
            await page.check('#show-marks');
            await page.evaluate(() => genepool.advance(40));
            await page.click('#norender');
            await page.evaluate(() => genepool.advance(5));
            assert.match(await page.textContent('#hud'), /rendering off/);
            await page.click('#norender');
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
                await page.click('#tab-btn-pool');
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
                await page.click('#tab-btn-swimbot');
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

        await t.test('damaged and hostile files are refused with a message and change nothing', async () => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'genepool-bad-'));
            try {
                const page = await open('?seed=bad&paused=1');
                await page.evaluate(() => genepool.advance(50));
                const before = await page.evaluate(() => JSON.stringify(genepool.world.toJSON()));
                const good = JSON.parse(before);
                const hostile = {
                    notjson: 'this is { not json',
                    wrongformat: JSON.stringify({ format: 'something', version: 2 }),
                    proto: JSON.stringify({ format: 'genepool-pool', version: 2, __proto__: { polluted: 1 }, constructor: { prototype: { polluted: 1 } } }),
                    hugeCount: JSON.stringify({ ...good, creatures: new Array(6000).fill(good.creatures[0]) }),
                    nan: JSON.stringify({ ...good, time: 'NaN' }),
                    badgenes: JSON.stringify({ ...good, creatures: [{ ...good.creatures[0], genes: 'zz' }] }),
                    hugeParam: JSON.stringify({ ...good, params: { ...good.params, width: 1e12 } }),
                };
                for (const [name, text] of Object.entries(hostile)) {
                    const file = path.join(dir, name + '.json');
                    fs.writeFileSync(file, text);
                    await page.setInputFiles('#pool-file', file);
                    await page.waitForFunction(() => document.getElementById('status').classList.contains('error'));
                    assert.equal(await page.evaluate(() => JSON.stringify(genepool.world.toJSON())), before, `${name}: the pool is unchanged`);
                    await page.evaluate(() => document.getElementById('status').classList.remove('error'));
                }
                assert.equal(await page.evaluate(() => ({}).polluted), undefined);
                const bad = path.join(dir, 'genome.json');
                fs.writeFileSync(bad, JSON.stringify({ format: 'genepool-genome', version: 1, genes: 'abcd' }));
                await page.setInputFiles('#genome-file', bad);
                await page.waitForFunction(() => document.getElementById('status').classList.contains('error'));
                await page.close();
                assert.deepEqual(errors, []);
            } finally {
                fs.rmSync(dir, { recursive: true, force: true });
            }
        });

        await t.test('the genome editor, named swimbots, mouse tools, keys and the help dialog', async () => {
            const page = await open('?seed=tools&paused=1');
            await page.click('#tab-btn-swimbot');
            // named swimbot
            await page.selectOption('#named', 'Wallace');
            await page.click('#add-named');
            const id = await page.evaluate(() => genepool.view.selectedId);
            assert.ok(id > 0);
            assert.equal(await page.evaluate(() => genepool.selected().plan.segments), 7);
            // gene slider changes the living creature: the stroke period gene (index 1)
            await page.$eval('#gene-1', (el) => { el.value = '255'; el.dispatchEvent(new Event('input', { bubbles: true })); });
            const period = await page.evaluate(() => genepool.selected().plan.period);
            assert.ok(Math.abs(period - 80) < 1e-9, `period ${period}`);
            assert.equal(await page.evaluate(() => genepool.selected().id), id);
            // pasting a genome
            const hex = await page.evaluate(() => GenePool.toHex(GenePool.swimbotGenome('Darwin')));
            await page.fill('#genome-hex', hex);
            await page.click('#apply-hex');
            assert.equal(await page.evaluate(() => GenePool.toHex(genepool.selected().genes)), hex);
            await page.fill('#genome-hex', 'xyz');
            await page.click('#apply-hex');
            assert.ok(await page.evaluate(() => document.getElementById('status').classList.contains('error')));
            // mouse tools
            const box = await page.locator('#pool').boundingBox();
            const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
            await page.keyboard.press('4');
            let [x0, y0] = at(0.3, 0.3);
            let [x1, y1] = at(0.6, 0.3);
            const walls = await page.evaluate(() => genepool.world.walls.length);
            await page.mouse.move(x0, y0);
            await page.mouse.down();
            await page.mouse.move(x1, y1, { steps: 5 });
            await page.mouse.up();
            assert.equal(await page.evaluate(() => genepool.world.walls.length), walls + 1);
            await page.keyboard.press('5');
            [x0, y0] = at(0.45, 0.3);
            await page.mouse.click(x0, y0);
            assert.equal(await page.evaluate(() => genepool.world.walls.length), walls);
            await page.keyboard.press('3');
            const food = await page.evaluate(() => genepool.world.food.length);
            [x0, y0] = at(0.5, 0.5);
            await page.mouse.click(x0, y0);
            assert.equal(await page.evaluate(() => genepool.world.food.length), food + 1);
            assert.ok(Math.abs((await page.evaluate(() => genepool.world.energyBalance().error))) < 1e-9);
            await page.keyboard.press('2');
            const n = await page.evaluate(() => genepool.world.creatures.length);
            await page.mouse.click(...at(0.4, 0.6));
            assert.equal(await page.evaluate(() => genepool.world.creatures.length), n + 1);
            await page.keyboard.press('1');
            // keys
            await page.keyboard.press('?');
            assert.ok(await page.evaluate(() => document.getElementById('help').open));
            await page.keyboard.press('Escape');
            assert.ok(!(await page.evaluate(() => document.getElementById('help').open)));
            await page.focus('#pool');
            const speed = await page.evaluate(() => genepool.speedIndex);
            await page.keyboard.press(']');
            assert.equal(await page.evaluate(() => genepool.speedIndex), speed + 1);
            // tab keyboard navigation
            await page.focus('#tab-btn-swimbot');
            await page.keyboard.press('ArrowRight');
            assert.equal(await page.getAttribute('#tab-btn-tweak', 'aria-selected'), 'true');
            // tweak slider and collisions toggle
            await page.$eval('#p-foodRate', (el) => { el.value = '0.5'; el.dispatchEvent(new Event('input', { bubbles: true })); });
            assert.equal(await page.evaluate(() => genepool.world.params.foodRate), 0.5);
            await page.uncheck('#p-collisions');
            assert.equal(await page.evaluate(() => genepool.world.params.collisions), 0);
            await page.click('#tab-btn-pool');
            await page.click('#new-pool');
            assert.equal(await page.evaluate(() => genepool.world.params.foodRate), 0.5, 'tweaks carry over to the next pool');
            await page.close();
            assert.deepEqual(errors, []);
        });

        await t.test('every information page renders', async () => {
            const page = await open('?seed=info&paused=1');
            await page.click('#tab-btn-info');
            const count = await page.$$eval('#info-page option', (o) => o.length);
            assert.ok(count >= 25, `${count} pages`);
            for (let i = 0; i < count; i++) {
                await page.selectOption('#info-page', String(i));
                const text = await page.textContent('#info-body');
                assert.ok(text.length > 150, `page ${i} is short`);
                assert.ok(!text.includes('$'), `page ${i} shows raw formula markup`);
            }
            await page.close();
            assert.deepEqual(errors, []);
        });

        await t.test('the layout fits a 375 px phone and the canvas follows the pixel density', async () => {
            const page = await browser.newPage({ viewport: { width: 375, height: 800 }, deviceScaleFactor: 2 });
            page.on('pageerror', (e) => errors.push(e.message));
            await page.goto(PAGE + '?seed=phone&paused=1');
            await page.waitForFunction(() => window.genepool && window.genepool.world);
            for (const tab of ['pool', 'swimbot', 'tweak', 'graph', 'info']) {
                await page.click('#tab-btn-' + tab);
                if (tab === 'swimbot') await page.evaluate(() => genepool.select(genepool.world.creatures[0].id));
                const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
                assert.ok(overflow <= 0, `${tab}: ${overflow} px of horizontal overflow`);
            }
            const sizes = await page.evaluate(() => {
                const c = document.getElementById('pool');
                return { w: c.width, cw: c.clientWidth };
            });
            assert.equal(sizes.w, sizes.cw * 2);
            await page.close();
            assert.deepEqual(errors, []);
        });
    } finally {
        await browser.close();
    }
});

test('GenePool with ?embed=1 drops the title, keeps running and stops on the docs-demo message', { skip: chromium ? false : 'Playwright and its Chromium are not installed' }, async () => {
    const browser = await chromium.launch();
    const errors = [];
    try {
        const page = await browser.newPage({ viewport: { width: 1000, height: 625 } });
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
        await page.goto(PAGE + '?seed=embed&embed=1');
        await page.waitForFunction(() => window.genepool && window.genepool.world && window.genepool.world.time > 5);
        assert.equal(await page.isVisible('.panel > header'), false);
        assert.equal(await page.isVisible('#pool'), true);
        assert.ok((await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight)) <= 0, 'the frame needs no scrolling at 1000 x 625');
        // The address bar is left alone in a frame.
        assert.ok(!(await page.evaluate(() => location.search)).includes('preset='));
        await page.evaluate(() => window.postMessage({ type: 'docs-demo', visible: false }, '*'));
        await page.waitForTimeout(200);
        const stopped = await page.evaluate(() => window.genepool.world.time);
        await page.waitForTimeout(400);
        assert.equal(await page.evaluate(() => window.genepool.world.time), stopped, 'no steps while hidden');
        await page.evaluate(() => window.postMessage({ type: 'docs-demo', visible: true }, '*'));
        await page.waitForFunction((t) => window.genepool.world.time > t, stopped);
        assert.deepEqual(errors, []);
    } finally {
        await browser.close();
    }
});
