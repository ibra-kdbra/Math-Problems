// The page in headless Chromium, offline, from file://. Run with: node --test 'web/test/*.test.js'
// Needs the `playwright` package and its Chromium (npm i -g playwright && npx playwright install chromium);
// skipped when they are not installed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');

let chromium = null;
try {
    ({ chromium } = require('playwright'));
    if (!fs.existsSync(chromium.executablePath())) chromium = null;
} catch {
    chromium = null;
}

const PAGE = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
const skip = chromium ? false : 'Playwright and its Chromium are not installed';

function watch(page) {
    const log = { errors: [], outside: [] };
    page.on('pageerror', (e) => log.errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); });
    page.on('request', (r) => { if (!r.url().startsWith('file:') && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) log.outside.push(r.url()); });
    return log;
}

// Number of pixels of a canvas that differ from its top-left pixel (0 for a blank canvas).
async function inkOf(page, selector) {
    return page.$eval(selector, (c) => {
        const ctx = c.getContext('2d');
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 4; i < d.length; i += 4) if (d[i] !== d[0] || d[i + 1] !== d[1] || d[i + 2] !== d[2] || d[i + 3] !== d[3]) n++;
        return n;
    });
}

test('index.html in headless Chromium', { skip }, async (t) => {
    const browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1300, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    const log = watch(page);
    try {
        await page.goto(PAGE);
        await page.waitForFunction(() => window.leniaApp && window.leniaApp.world.steps > 20);

        await t.test('runs a creature without errors or network requests', async () => {
            const before = await page.evaluate(() => leniaApp.world.steps);
            await page.waitForTimeout(300);
            assert.ok((await page.evaluate(() => leniaApp.world.steps)) > before);
            assert.deepEqual(log.outside, []);
            assert.deepEqual(log.errors, []);
            assert.ok((await inkOf(page, '#world')) > 1000, 'the world canvas shows the creature');
        });

        await t.test('pause and single steps', async () => {
            await page.click('#play');
            const paused = await page.evaluate(() => leniaApp.world.steps);
            await page.waitForTimeout(200);
            assert.equal(await page.evaluate(() => leniaApp.world.steps), paused);
            await page.click('#step');
            await page.keyboard.press('n');
            assert.equal(await page.evaluate(() => leniaApp.world.steps), paused + 2);
            assert.match(await page.textContent('#status'), /paused/);
        });

        await t.test('tabs follow the ARIA pattern and the arrow keys', async () => {
            const tabs = await page.$$eval('[role=tab]', (els) => els.map((e) => e.textContent.trim()));
            assert.deepEqual(tabs, ['Creature', 'Rule', 'Statistics', '3D', 'Beta cube', 'Files', 'About']);
            await page.focus('#tab-creature-b');
            await page.keyboard.press('ArrowRight');
            assert.equal(await page.getAttribute('#tab-rule-b', 'aria-selected'), 'true');
            assert.equal(await page.isVisible('#tab-rule'), true);
            assert.equal(await page.isVisible('#tab-creature'), false);
            await page.keyboard.press('End');
            assert.equal(await page.getAttribute('#tab-about-b', 'aria-selected'), 'true');
            await page.keyboard.press('Home');
            assert.equal(await page.getAttribute('#tab-creature-b', 'aria-selected'), 'true');
            await page.focus('#world');
            await page.keyboard.press('3');
            assert.equal(await page.getAttribute('#tab-stats-b', 'aria-selected'), 'true');
            await page.keyboard.press('1');
        });

        await t.test('the catalogue gallery lists every creature and every one lives for 100 steps', async () => {
            const count = await page.evaluate(() => window.LeniaCreatures.creatures.length);
            assert.equal(await page.$$eval('.thumb', (b) => b.length), count);
            assert.ok(count >= 60, `catalogue has ${count} creatures`);
            await page.selectOption('#scale', '1');
            const report = await page.evaluate(() => {
                const ids = Array.from(document.querySelectorAll('#creature option')).map((o) => o.value);
                return ids.map((id) => {
                    leniaApp.setRunning(false);
                    leniaApp.selectCreature(id);
                    const w = leniaApp.world;
                    const m0 = w.cells.reduce((a, b) => a + b, 0);
                    w.step(100);
                    const m1 = w.cells.reduce((a, b) => a + b, 0);
                    return { id, ratio: m1 / m0, radius: w.rule.radius, kind: leniaApp.entry.kind };
                });
            });
            assert.equal(report.length, count);
            for (const r of report) assert.ok(r.ratio > 0.5 && r.ratio < 2, `${r.id}: mass ratio ${r.ratio}`);
            await page.selectOption('#scale', '2');
            await page.evaluate(() => leniaApp.setRunning(true));
        });

        await t.test('clicking a thumbnail loads that creature and the kind filter narrows the menu', async () => {
            await page.click('.thumb >> nth=3');
            const id = await page.getAttribute('.thumb >> nth=3', 'data-id');
            assert.equal(await page.evaluate(() => leniaApp.entry.id), id);
            assert.equal(await page.getAttribute('.thumb >> nth=3', 'aria-pressed'), 'true');
            await page.selectOption('#kind-filter', 'rotator');
            const kinds = await page.evaluate(() => Array.from(document.querySelectorAll('#creature option')).map((o) => window.LeniaCreatures.creatures.find((c) => c.id === o.value).kind));
            assert.ok(kinds.length > 0 && kinds.every((k) => k === 'rotator'));
            await page.selectOption('#kind-filter', '');
        });

        await t.test('rule controls rebuild the kernel and reject bad input', async () => {
            await page.click('#tab-rule-b');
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
            await page.selectOption('#size', '512');
            assert.equal(await page.evaluate(() => leniaApp.world.rows), 512);
            await page.selectOption('#size', '128');
            assert.match(await page.textContent('#calc').catch(() => '') || await page.$eval('#calc', (e) => e.textContent), /growth/);
            assert.deepEqual(log.errors, []);
        });

        await t.test('the Life rule plays Conway\'s Game of Life', async () => {
            await page.click('#rule-life');
            const rule = await page.evaluate(() => leniaApp.world.rule);
            assert.equal(rule.kernel, 'life');
            assert.equal(rule.radius, 1);
            const ok = await page.evaluate(() => {
                const w = leniaApp.world;
                leniaApp.setRunning(false);
                w.clear();
                const glider = [[0, 1, 0], [0, 0, 1], [1, 1, 1]];
                for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) w.cells[(10 + y) * w.cols + 10 + x] = glider[y][x];
                w.touch();
                w.step(4); // a glider moves one cell down and right every four generations
                return [w.cells[13 * w.cols + 13], w.cells[10 * w.cols + 11], w.cells.reduce((a, b) => a + b, 0)];
            });
            assert.deepEqual(ok, [1, 0, 5]);
            await page.evaluate(() => leniaApp.selectCreature(window.LeniaCreatures.creatures[0].id));
            await page.evaluate(() => leniaApp.setRunning(true));
        });

        await t.test('soup, drawing, rotation, flipping and a turn by any angle', async () => {
            await page.focus('#world');
            await page.keyboard.press('c');
            assert.ok(await page.evaluate(() => leniaApp.world.cells.every((v) => v === 0)));
            await page.keyboard.press('s');
            assert.ok(await page.evaluate(() => leniaApp.world.cells.some((v) => v > 0)));
            assert.match(await page.textContent('#status'), /soup seed 1/);
            await page.keyboard.press('c');
            await page.click('#tab-creature-b');
            await page.selectOption('#tool', 'paint');
            await page.evaluate(() => leniaApp.setRunning(false)); // painted cells would fade while running
            const box = await page.locator('#world').boundingBox();
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await page.mouse.down();
            await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 10);
            await page.mouse.up();
            assert.ok(await page.evaluate(() => leniaApp.world.cells.some((v) => v > 0.2)));
            await page.selectOption('#tool', 'erase');
            await page.selectOption('#tool', 'place');
            await page.evaluate(() => leniaApp.setRunning(true));
            await page.click('#rotate');
            await page.click('#mirror');
            await page.click('#flip');
            await page.fill('#angle', '45');
            await page.dispatchEvent('#angle', 'change');
            assert.equal(await page.evaluate(() => leniaApp.angle), 45);
            await page.fill('#angle', '0');
            await page.dispatchEvent('#angle', 'change');
            await page.focus('#world');
            await page.keyboard.press('Shift+ArrowRight');
            assert.deepEqual(log.errors, []);
        });

        await t.test('zoom with the wheel and the buttons, pan, and fit', async () => {
            const box = await page.locator('#world').boundingBox();
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await page.mouse.wheel(0, -400);
            await page.waitForTimeout(150);
            assert.ok(await page.evaluate(() => leniaApp.view2d.targetZoom) > 1.5);
            const centre = await page.evaluate(() => [leniaApp.view2d.targetCx, leniaApp.view2d.targetCy]);
            await page.mouse.down({ button: 'middle' });
            await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2);
            await page.mouse.up({ button: 'middle' });
            assert.notEqual(await page.evaluate(() => leniaApp.view2d.targetCx), centre[0]);
            await page.click('#zoom-out');
            await page.click('#zoom-fit');
            await page.waitForTimeout(200);
            assert.equal(await page.evaluate(() => leniaApp.view2d.targetZoom), 1);
            await page.focus('#world');
            await page.keyboard.press('z');
            assert.ok(await page.evaluate(() => leniaApp.view2d.targetZoom) > 1.3);
            await page.keyboard.press('0');
        });

        await t.test('statistics: every measure is shown, plotted, and exported as CSV', async () => {
            await page.evaluate(() => { leniaApp.selectCreature(window.LeniaCreatures.creatures[0].id); leniaApp.setRunning(true); });
            await page.waitForFunction(() => leniaApp.recorder.samples.length > 150, null, { timeout: 30000 });
            await page.click('#tab-stats-b');
            const rows = await page.$$eval('#stats tr', (trs) => trs.map((tr) => tr.textContent));
            assert.ok(rows.length >= 19);
            assert.ok(rows.some((r) => r.startsWith('mass density')) && rows.some((r) => r.startsWith('radius of gyration')));
            assert.ok(rows.every((r) => !/NaN|undefined/.test(r)), rows.join('|'));
            assert.ok((await inkOf(page, '#series-slots canvas >> nth=0')) > 100);
            assert.equal(await page.textContent('#kind-estimate'), 'glider');
            const download = page.waitForEvent('download');
            await page.click('#csv');
            const csv = fs.readFileSync(await (await download).path(), 'utf8').split('\n');
            assert.equal(csv[0].split(',').length, 19);
            assert.ok(csv.length > 30);
        });

        await t.test('3D plots: surfaces of all four fields, the trajectory, turning and zooming', async () => {
            await page.click('#tab-plot3d-b');
            for (const field of ['cells', 'potential', 'growth', 'kernel']) {
                await page.selectOption('#p3-field', field);
                assert.ok((await inkOf(page, '#plot3d')) > 2000, `surface of ${field} is drawn`);
            }
            await page.selectOption('#p3-mode', 'path');
            assert.ok((await inkOf(page, '#plot3d')) > 500, 'the trajectory is drawn');
            await page.selectOption('#p3-z', 'area');
            const before = await page.evaluate(() => window.leniaApp.panels.plot3d().azimuth);
            const box = await page.locator('#plot3d').boundingBox();
            await page.mouse.move(box.x + 100, box.y + 100);
            await page.mouse.down();
            await page.mouse.move(box.x + 180, box.y + 120);
            await page.mouse.up();
            assert.notEqual(await page.evaluate(() => window.leniaApp.panels.plot3d().azimuth), before);
            await page.focus('#plot3d');
            await page.keyboard.press('ArrowLeft');
            await page.keyboard.press('+');
            assert.ok((await page.evaluate(() => window.leniaApp.panels.plot3d().zoom)) > 1);
            await page.click('#p3-reset');
            assert.equal(await page.evaluate(() => window.leniaApp.panels.plot3d().zoom), 1);
            await page.selectOption('#p3-mode', 'surface');
            assert.deepEqual(log.errors, []);
        });

        await t.test('beta cube: drawn, sliders change the kernel, clicking a dot loads a creature', async () => {
            await page.click('#tab-beta-b');
            assert.ok((await inkOf(page, '#beta-cube')) > 300);
            await page.selectOption('#rings', '2');
            await page.fill('#b2', '0.5');
            await page.dispatchEvent('#b2', 'input');
            assert.deepEqual(await page.evaluate(() => leniaApp.world.rule.peaks), [1, 0.5]);
            const target = await page.evaluate(() => {
                const c = window.leniaApp.panels.cube();
                const h = c.hit.find((p) => p.id !== window.leniaApp.entry.id);
                const r = document.getElementById('beta-cube').getBoundingClientRect();
                return { id: h.id, x: r.left + h.x, y: r.top + h.y };
            });
            await page.mouse.click(target.x, target.y);
            assert.equal(await page.evaluate(() => leniaApp.entry.id), target.id);
            assert.deepEqual(log.errors, []);
        });

        await t.test('pattern export and import, bad files are refused, my creatures are kept', async () => {
            await page.click('#tab-files-b');
            await page.click('#pattern-export');
            const entry = JSON.parse(await page.inputValue('#pattern-text'));
            assert.ok(entry.rows > 0 && entry.cols > 0 && typeof entry.cells === 'string');
            await page.focus('#world');
            await page.keyboard.press('c');
            await page.click('#tab-files-b');
            await page.click('#pattern-load');
            assert.ok(await page.evaluate(() => leniaApp.world.cells.some((v) => v > 0.2)));
            // Hostile text.
            await page.fill('#pattern-text', JSON.stringify({ ...entry, rows: 99999 }));
            await page.click('#pattern-load');
            assert.match(await page.textContent('#files-note'), /Could not load/);
            await page.fill('#pattern-text', '{"format": "lenia-creatures/1", "creatures": [{"id": "../x"}]}');
            await page.click('#pattern-load');
            assert.match(await page.textContent('#files-note'), /id/);
            // A catalogue file with two creatures goes into the menu.
            const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'lenia-test-'));
            const file = path.join(folder, 'two.json');
            const two = { format: 'lenia-creatures/1', creatures: [{ ...entry, id: 'one', name: 'One' }, { ...entry, id: 'two', name: 'Two' }] };
            fs.writeFileSync(file, JSON.stringify(two));
            await page.setInputFiles('#pattern-file', file);
            await page.waitForFunction(() => /Added 2 creatures/.test(document.getElementById('files-note').textContent));
            assert.ok(await page.$('#creature option[value="two"]'));
            fs.rmSync(folder, { recursive: true });
            // Save to my creatures.
            await page.fill('#save-name', 'My test');
            await page.click('#save-mine');
            assert.ok(await page.$('#creature option[value="mine-my-test"]'));
            const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('lenia.mine.v1')).creatures.length);
            assert.equal(stored, 1);
            await page.click('#clear-mine');
            assert.equal(await page.$('#creature option[value="mine-my-test"]'), null);
            assert.deepEqual(log.errors, []);
            const dl = page.waitForEvent('download');
            await page.click('#pattern-download');
            JSON.parse(fs.readFileSync(await (await dl).path(), 'utf8'));
        });

        await t.test('the link holds the state, and a hostile link changes nothing but the fields it may set', async () => {
            await page.evaluate(() => leniaApp.selectCreature('flicker'));
            await page.selectOption('#palette', 'ice');
            await page.selectOption('#view', 'potential');
            await page.click('#tab-rule-b');
            await page.fill('#peaks', '1');
            await page.dispatchEvent('#peaks', 'change');
            await page.evaluate(() => leniaApp.setRule(Object.assign({}, leniaApp.rule, { mu: 0.17 })));
            const link = await page.evaluate(() => leniaApp.linkText());
            assert.match(link, /#c=flicker/);
            assert.match(link, /mu=0\.17/);
            const other = await context.newPage();
            const log2 = watch(other);
            await other.goto(link);
            await other.waitForFunction(() => window.leniaApp && window.leniaApp.world.steps > 5);
            assert.equal(await other.evaluate(() => leniaApp.entry.id), 'flicker');
            assert.equal(await other.evaluate(() => leniaApp.rule.mu), 0.17);
            assert.equal(await other.evaluate(() => leniaApp.palette), 'ice');
            assert.equal(await other.evaluate(() => leniaApp.view), 'potential');
            assert.deepEqual(log2.errors, []);
            const hostile = await context.newPage();
            const log3 = watch(hostile);
            await hostile.goto(`${PAGE}#c=${encodeURIComponent('"><img src=x onerror=alert(1)>')}&R=-5&pk=1e999&kn=constructor&pal=x&v=<b>&sz=3&pat=!!`);
            await hostile.waitForFunction(() => window.leniaApp && window.leniaApp.world.steps > 5);
            assert.match(await hostile.textContent('#notice'), /ignored/);
            assert.equal(await hostile.$('img'), null);
            assert.deepEqual(log3.errors, []);
            assert.deepEqual(log3.outside, []);
            await other.close();
            await hostile.close();
            await page.evaluate(() => { leniaApp.selectCreature(window.LeniaCreatures.creatures[0].id); leniaApp.setRunning(true); });
            await page.selectOption('#view', 'cells');
            await page.selectOption('#palette', 'ember');
        });

        await t.test('PNG, GIF and video downloads', async () => {
            const png = page.waitForEvent('download');
            await page.click('#png');
            const pngBytes = fs.readFileSync(await (await png).path());
            assert.deepEqual([...pngBytes.subarray(1, 4)], [0x50, 0x4e, 0x47]); // "PNG"
            const gif = page.waitForEvent('download');
            await page.click('#gif');
            await page.waitForTimeout(500);
            await page.click('#gif'); // stop early
            const gifBytes = fs.readFileSync(await (await gif).path());
            assert.equal(gifBytes.subarray(0, 6).toString('latin1'), 'GIF89a');
            assert.equal(gifBytes[gifBytes.length - 1], 0x3b);
            const video = page.waitForEvent('download', { timeout: 15000 });
            await page.click('#video');
            await page.waitForTimeout(900);
            await page.click('#video');
            const webm = fs.readFileSync(await (await video).path());
            assert.deepEqual([...webm.subarray(0, 4)], [0x1a, 0x45, 0xdf, 0xa3]); // EBML header
            assert.deepEqual(log.errors, []);
        });

        await t.test('the help dialog opens with ? and closes with Escape', async () => {
            await page.focus('#world');
            await page.keyboard.press('?');
            assert.equal(await page.evaluate(() => document.getElementById('help').open), true);
            await page.keyboard.press('Escape');
            assert.equal(await page.evaluate(() => document.getElementById('help').open), false);
        });

        await t.test('every control has an accessible name', async () => {
            const unnamed = await page.evaluate(() => {
                const bad = [];
                for (const el of document.querySelectorAll('button, select, input, textarea, canvas')) {
                    if (el.type === 'hidden' || el.closest('[aria-hidden=true]')) continue;
                    const name = el.getAttribute('aria-label') || el.getAttribute('title') || (el.labels && el.labels.length && el.labels[0].textContent.trim())
                        || el.textContent.trim() || el.placeholder;
                    if (!name) bad.push(el.id || el.tagName);
                }
                return bad;
            });
            assert.deepEqual(unnamed, []);
        });
    } finally {
        await browser.close();
    }
});

test('HiDPI: the canvas backing store follows the device pixel ratio', { skip }, async () => {
    const browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1000, height: 800 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    const log = watch(page);
    try {
        await page.goto(PAGE);
        await page.waitForFunction(() => window.leniaApp && window.leniaApp.world.steps > 5);
        const sizes = await page.$eval('#world', (c) => ({ css: c.clientWidth, backing: c.width }));
        assert.ok(Math.abs(sizes.backing - 2 * sizes.css) <= 2, JSON.stringify(sizes));
        assert.deepEqual(log.errors, []);
    } finally {
        await browser.close();
    }
});

test('phone layout (375 px): nothing overflows horizontally, every tab fits', { skip }, async () => {
    const browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 375, height: 800 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    const log = watch(page);
    try {
        await page.goto(PAGE);
        await page.waitForFunction(() => window.leniaApp && window.leniaApp.world.steps > 5);
        for (const tab of ['creature', 'rule', 'stats', 'plot3d', 'beta', 'files', 'about']) {
            await page.click(`#tab-${tab}-b`);
            const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, view: window.innerWidth }));
            assert.ok(widths.doc <= widths.view, `${tab}: page is ${widths.doc}px wide in a ${widths.view}px window`);
        }
        const canvas = await page.$eval('#world', (c) => c.clientWidth);
        assert.ok(canvas >= 300, `the world is ${canvas}px wide`);
        // A touch on the world places the creature.
        await page.click('#tab-creature-b');
        await page.click('#clear');
        await page.locator('#world').scrollIntoViewIfNeeded();
        const box = await page.locator('#world').boundingBox();
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        assert.ok(await page.evaluate(() => leniaApp.world.cells.some((v) => v > 0.2)));
        assert.deepEqual(log.errors, []);
    } finally {
        await browser.close();
    }
});

test('dark colour scheme renders the same page without errors', { skip }, async () => {
    const browser = await chromium.launch();
    const page = await (await browser.newContext({ colorScheme: 'dark', viewport: { width: 1200, height: 800 } })).newPage();
    const log = watch(page);
    try {
        await page.goto(PAGE);
        await page.waitForFunction(() => window.leniaApp && window.leniaApp.world.steps > 5);
        const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        assert.equal(bg, 'rgb(17, 18, 22)');
        assert.deepEqual(log.errors, []);
    } finally {
        await browser.close();
    }
});

test('?embed=1 drops the title, fits a docs frame and stops on the docs-demo message', { skip, timeout: 120000 }, async () => {
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage({ viewport: { width: 1000, height: 625 } });
        const log = watch(page);
        await page.goto(`${PAGE}?embed=1`);
        await page.waitForFunction(() => window.leniaApp && window.leniaApp.world && window.leniaApp.frames > 3);
        assert.equal(await page.isVisible('.masthead h1'), false);
        assert.equal(await page.isVisible('#world'), true);
        const world = await page.locator('#world').boundingBox();
        assert.ok(world.width > 380 && world.y + world.height <= 625, `world is ${world.width} px wide and ends at ${world.y + world.height}`);
        await page.evaluate(() => window.postMessage({ type: 'docs-demo', visible: false }, '*'));
        await page.waitForTimeout(300);
        const frames = await page.evaluate(() => window.leniaApp.frames);
        await page.waitForTimeout(400);
        assert.equal(await page.evaluate(() => window.leniaApp.frames), frames, 'no frames while hidden');
        await page.evaluate(() => window.postMessage({ type: 'docs-demo', visible: true }, '*'));
        await page.waitForFunction((n) => window.leniaApp.frames > n, frames);
        assert.deepEqual(log.errors, []);
        assert.deepEqual(log.outside, []);
    } finally {
        await browser.close();
    }
});
