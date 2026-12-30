/**
 * The L-systems explorer: its mathematics against values printed by the C++ project it mirrors and against what is
 * known exactly (no browser), then the explorer on its page: the gallery, own rules, turning, and share links.
 */
import { expect, test, type Page } from '@playwright/test';
import { GALLERY, type SystemId } from '../src/islands/explorers/l-systems/gallery';
import * as ls from '../src/islands/explorers/l-systems/lsystem';
import { HOME, PALETTES, paths, shapes, svgFile } from '../src/islands/explorers/l-systems/scene';
import { field, hud, MAIN, open, openSection, pixels, readout, setSlider, workbenchTests } from './workbench';

const CASE = {
  id: 'l-systems',
  path: '/math-chaos/l-systems/',
  title: 'L-systems explorer',
  summary: 'grow plants and curves',
  picture: /A plant with branches and leaves/,
};
const system = (id: SystemId) => ls.parseSystem(GALLERY.find((e) => e.id === id)!.text);

test.describe('l-systems: the mathematics', () => {
  test('all fourteen systems give the drawings and growth of the C++ program', () => {
    // With seed 7: lines, parts, symbols, extent, reach, sums over the tips of all parts, then growth, scale, degree and dimension.
    const printed: Record<SystemId, (number | null)[]> = {
      snowflake: [768, 768, 1792, 123.7295438, 40.5, 31104, -17957.90277, 0, 4, 3, null, 1.26186],
      arrowhead: [729, 729, 1457, 84.09964328, 32, 23360, 13468.42708, 0, 3, 2, null, 1.58496],
      dragon: [4096, 4096, 8191, 113.9912277, 47.5, -104896, 52416, 0, 2, 1.41421, null, 2],
      'c-curve': [4096, 4096, 20476, 148.1890684, 63, 131104, 131040, 0, 2, 1.41421, null, 2],
      gosper: [2401, 2401, 5601, 78.3070878, 28.5, -19188.5, -65172.74176, 0, 7, 2.64575, null, 2],
      hilbert: [1023, 1023, 3411, 43.84062043, 15.5, 15872, 15872, 0, 4, 2, null, 2],
      cube: [511, 511, 2191, 12.12435565, 4.949747468, -1792, 1792, 1792, 8, 2, null, 3],
      penrose: [1780, 1780, 17420, 30.60974112, 10.54737845, 0, 0, 0, 2.618033989, 1.61803, null, 2],
      weed: [1330, 2059, 4607, 148.4100381, 38.0055271, -18818.94133, 193976.3418, 0, 3, 2, null, 1.58496],
      bush: [4096, 4096, 12286, 66.07898591, 17.6196477, -22410.88346, 134345.8117, 0, 8, 2, null, 3],
      wild: [460, 579, 1051, 143.33297, 27.93000314, -1499.813776, 47319.59319, 0, 2.428571429, null, null, null],
      tree: [143, 809, 4764, 8.802225698, 2.836073597, 54.45715321, 3370.346416, -277.2705362, 2.6, null, null, null],
      spruce: [1937, 5842, 19538, 19.63809116, 5.559368132, 0, 32938.50394, 0, 1, 1, 3, null],
      lupin: [602, 837, 1443, 27.18090406, 5.975757252, 2.006584916, 11080.00081, -46.09297859, 1, 1, 2, null],
    };
    expect(GALLERY.map((e) => e.id)).toEqual(Object.keys(printed));
    for (const { id } of GALLERY) {
      const s = system(id);
      const d = ls.draw(s, s.steps, 7);
      const g = new ls.Growth(s);
      const sum = [0, 1, 2].map((k) => d.parts.reduce((t, p) => t + p.to[k]! + 0.5 * p.side[k]!, 0));
      [d.lines, d.parts.length, d.symbols, d.extent, d.reach, ...sum, g.rate, g.scale, g.degree, g.dimension].forEach((v, i) => {
        const wanted = printed[id][i]!;
        if (wanted === null) expect(v, `${id} ${i}`).toBeNull();
        else expect(Math.abs(v! - wanted), `${id} ${i}: ${v}, printed ${wanted}`).toBeLessThan(i >= 8 ? 6e-6 : 1e-6 + 2e-9 * Math.abs(wanted));
      });
    }
  });

  test('chance decides as in the C++ program, and one more step keeps the older part', () => {
    expect(ls.wordText(ls.wordAfter(system('wild'), 2, 1))).toBe('FF[!+F[!-@(6)]F@(6)][!-F[!+@(6)]F@(6)]FFF[!-@(6)]F@(6)');
    expect(ls.wordText(ls.wordAfter(system('wild'), 2, 2))).toBe('FF[!+F[!-@(6)]F@(6)][!-F[!-@(6)]F@(6)]FFF[!-@(6)]F@(6)');
    const trees = [1, 2, 3].map((seed) => ls.draw(system('tree'), 6, seed));
    expect(trees.map((d) => [d.lines, d.parts.length])).toEqual([[282, 1623], [185, 1121], [111, 630]]);
    expect(trees[0]!.extent).toBeCloseTo(9.330174958, 8);
    const coin = ls.parseSystem('axiom = X\nX:3 = aX\nX:1 = bX');
    const [older, newer] = [39, 40].map((n) => ls.wordText(ls.wordAfter(coin, n, 5)));
    expect(newer!.slice(0, 39)).toBe(older!.slice(0, 39));
    expect(older).toMatch(/a.*b|b.*a/);
  });

  test('ends come once, after the last step; thinner and shorter lines', () => {
    expect(ls.wordText(ls.wordAfter(ls.parseSystem('axiom = AB\nA = AA\nend B = FA\nend A = f\nF = FF'), 2))).toBe('ffffFA');
    const { parts } = ls.draw(ls.parseSystem('axiom = F!F*F!(0.5)F*(0.5)F'), 0);
    parts.forEach((p, i) => {
      expect(p.width).toBeCloseTo([1, 0.7, 0.7, 0.35, 0.35][i]!, 12);
      expect(p.to[1] - p.from[1]).toBeCloseTo([1, 1, 0.8, 0.8, 0.4][i]!, 12);
    });
  });

  test('growth: exact, and unknown where it cannot be known', () => {
    const grow = (text: string) => new ls.Growth(ls.parseSystem(text));
    const algae = grow('axiom = A\nA = AB\nB = A');
    expect([0, 1, 2, 3, 4, 5].map((n) => algae.count(n))).toEqual([1, 2, 3, 5, 8, 13]);
    expect(grow('axiom = F\nF = FfF\nf = fff').dimension).toBeCloseTo(Math.log(2) / Math.log(3), 9);
    expect(grow('axiom = F\nF = +F-F\nangle = 137').scale).toBeCloseTo(2 * Math.cos((137 * Math.PI) / 360), 9);
    // Ways that lead back to their start have no size, whatever rounding leaves of them.
    expect(grow('axiom = X\nX = XX\nend X = F+F+F\nangle = 120').scale).toBeNull();
    expect(grow('axiom = X\nX = XX\nend X = F(2)|FF|').scale).toBeNull();
    // Another well-known set of rules for Penrose's tiling: its largest eigenvalue is 1.87, but it grows by the golden ratio.
    const often = grow('axiom = [X]++[X]++[X]++[X]++[X]\nW = YF++ZF----XF[-YF----WF]++\nX = +YF--ZF[---WF--XF]+\nY = -WF++XF[+++YF++ZF]-\nZ = --YF++++WF[+ZF++++XF]--XF\nF =\nangle = 36');
    expect(often.scale).toBeCloseTo((1 + Math.sqrt(5)) / 2, 6);
    for (const { id } of GALLERY) {
      const s = system(id);
      const most = ls.mostSteps(s, new ls.Growth(s));
      expect(most, id).toBeGreaterThanOrEqual(s.steps);
      expect(ls.draw(s, most, 3).parts.length, id).toBeLessThan(90_000);
    }
  });

  test('mistakes in the rules are named, and endless rules stop', () => {
    const mistake = (text: string) => {
      try {
        ls.parseSystem(text);
      } catch (e) {
        return (e as Error).message;
      }
      return null;
    };
    expect(mistake('axiom = F[F')).toBe('a [ without its ]');
    expect(mistake('axiom = F]')).toBe('a ] without its [');
    expect(mistake('axiom = F?')).toBe('unknown sign: ?');
    expect(mistake('axiom = F+(3')).toBe('a ( without its )');
    expect(mistake('axiom = F+(x)')).toBe('the number behind + is not a number: x');
    expect(mistake('F = FF')).toMatch(/needs an axiom/);
    expect(mistake('axiom = F\nFF = F')).toBe('unknown entry: FF = F');
    expect(mistake('axiom = F\nF')).toBe('a line needs a =: F');
    expect(mistake('axiom = F\nF:0 = F')).toMatch(/above 0/);
    expect(mistake('axiom = F\nsteps = 41')).toBe('steps goes from 0 to 40');
    expect(mistake('axiom = F # fine\n\n# also fine')).toBeNull();
    expect(ls.expand(ls.parseSystem('axiom = A\nA = AA'), 40, 1, () => true)).toBe(false);
  });

  test('every picture fits its stage from all sides, and becomes an SVG file', () => {
    const palette = { ...PALETTES.dark, paper: [15, 16, 19] as const };
    for (const { id } of GALLERY) {
      const s = system(id);
      const d = ls.draw(s, s.steps, 1);
      for (const yaw of [0.5, 2]) {
        const all = shapes(s, d, { ...HOME, yaw }, 400, 300, palette);
        expect(all).toHaveLength(d.parts.length);
        const xs = all.flatMap((p) => p.at.filter((_, i) => i % 2 === 0));
        const ys = all.flatMap((p) => p.at.filter((_, i) => i % 2 === 1));
        const [left, right, top, bottom] = [xs, ys].flatMap((v) => [v.reduce((a, b) => Math.min(a, b)), v.reduce((a, b) => Math.max(a, b))]) as [number, number, number, number];
        expect(Math.min(left, top, 400 - right, 300 - bottom), id).toBeGreaterThan(-3);
        expect(Math.max((right - left) / 400, (bottom - top) / 300), id).toBeGreaterThan(0.6);
        if (!d.flat) for (let i = 1; i < all.length; i++) expect(all[i]!.depth).toBeGreaterThanOrEqual(all[i - 1]!.depth);
      }
    }
    const hilbert = shapes(system('hilbert'), ls.draw(system('hilbert'), 5), HOME, 400, 300, palette);
    const drawn = paths(hilbert);
    expect(drawn.length).toBeLessThanOrEqual(97);
    expect(drawn.reduce((n, p) => n + p.d.split('L').length - 1, 0)).toBe(1023);
    // Lines that do not touch stay apart.
    const gap = ls.parseSystem('axiom = FFfF\nlook = plant');
    expect(paths(shapes(gap, ls.draw(gap, 0), HOME, 400, 300, palette)).map((p) => p.d.replace(/[^ML]/g, ''))).toEqual(['MLLML']);
    const file = svgFile(hilbert, 400, 300, palette.paper);
    expect(file.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"')).toBe(true);
    expect(file.match(/<path /g)).toHaveLength(drawn.length);
  });
});

test.describe('l-systems: the explorer', () => {
  workbenchTests(CASE);
  const chip = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
  const rules = (page: Page) => page.getByRole('textbox', { name: /^In every step/ });
  /** The settings in the link that the share button gives. */
  const shared = async (page: Page) => {
    await page.locator('[data-share-button]').first().click();
    const link = await page.getByRole('dialog', { name: 'Share this view' }).locator('[data-share-link]').inputValue();
    return new URL(link).search;
  };

  test('the gallery: steps, lines, growth and dimension', async ({ page }) => {
    await open(page, CASE);
    await expect(chip(page, 'Tree')).toHaveAttribute('aria-pressed', 'true');
    await expect(hud(page, 'Lines')).toContainText('282');
    await expect(page.getByText('Plant 1. The program draws the same one')).toBeVisible();
    await chip(page, 'Snowflake').click();
    await expect(hud(page, 'Steps')).toContainText('4');
    await expect(hud(page, 'Lines')).toContainText('768');
    await openSection(page, 'Values');
    await expect(readout(page, 'Lines, every step')).toHaveText('× 4');
    await expect(readout(page, 'Size, every step')).toHaveText('× 3');
    await expect(readout(page, 'Dimension')).toHaveText('1.2619');
    await setSlider(page, 'Steps', '2');
    await expect(hud(page, 'Lines')).toContainText('48');
    await setSlider(page, 'Angle', '90');
    await expect(readout(page, 'Size, every step')).toHaveText('× 2');
    await expect(readout(page, 'Dimension')).toHaveText('2.0000');
    await expect(chip(page, 'Another plant')).toHaveCount(0);
    await chip(page, 'Spruce').click();
    await expect(readout(page, 'Lines grow like')).toHaveText('n^3');
    await expect(page.getByRole('switch', { name: 'Turn slowly' })).toBeVisible();
  });

  test('the turtle draws, and stops when a curve is finished', async ({ page }) => {
    await open(page, CASE);
    await chip(page, 'Hilbert').click();
    await page.waitForTimeout(700);
    const early = await pixels(page);
    await page.waitForTimeout(1500);
    const later = await pixels(page);
    expect(later.ink).toBeGreaterThan(early.ink);
    await expect(page.getByRole('button', { name: /Play/ }).first()).toBeVisible({ timeout: 15_000 });
    const complete = await pixels(page);
    expect(complete.ink).toBeGreaterThan(later.ink);
    await page.waitForTimeout(300);
    expect((await pixels(page)).hash).toBe(complete.hash);
    await page.getByRole('button', { name: /Restart the drawing/ }).click();
    await expect.poll(async () => (await pixels(page)).ink).toBeLessThan(complete.ink / 2);
  });

  test('own rules: a mistake is named, the last good picture stays, and a link carries them', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, CASE);
    await rules(page).fill('axiom = F\nF = F[+F]F[-F');
    await expect(page.getByText('a [ without its ]')).toBeVisible();
    await expect(hud(page, 'Lines')).toContainText('282');
    await rules(page).fill('axiom = F\nF = F[+F]F[-F]F\nangle = 25.5\nsteps = 3\nlook = plant');
    await expect(page.getByText('a [ without its ]')).toHaveCount(0);
    await expect(page.getByText('Your own rules.', { exact: true })).toBeVisible();
    await expect(hud(page, 'Lines')).toContainText('125');
    await expect(field(page, 'Angle')).toHaveValue('25.5');
    const picture = await pixels(page);
    const query = await shared(page);
    expect(query).toContain('axiom');
    await open(page, CASE, query);
    await expect(rules(page)).toHaveValue(/F = F\[\+F\]F\[-F\]F/);
    await expect(hud(page, 'Lines')).toContainText('125');
    expect((await pixels(page)).hash).toBe(picture.hash);
    await rules(page).fill(`axiom = ${'F+'.repeat(200)}`);
    await expect(page.getByText('They are too long for a link.')).toBeVisible();
    expect(await shared(page)).not.toContain('axiom');
  });

  test('turning, moving and zooming; the view and the plant travel in the link', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, CASE);
    const start = await pixels(page);
    const box = (await page.locator(MAIN).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 120, y + 20, { steps: 4 });
    await page.mouse.up();
    const turned = await pixels(page);
    expect(turned.hash).not.toBe(start.hash);
    await page.mouse.wheel(0, 400);
    await expect.poll(async () => (await pixels(page)).ink).toBeLessThan(turned.ink);
    await chip(page, 'Another plant').click();
    await expect(hud(page, 'Lines')).toContainText('185');
    await expect(page.getByText('Plant 2. The program draws the same one')).toBeVisible();
    const small = await pixels(page);
    const query = await shared(page);
    await open(page, CASE, query);
    await expect(hud(page, 'Lines')).toContainText('185');
    const again = await pixels(page);
    expect(Math.abs(again.ink - small.ink)).toBeLessThan(0.02 * small.ink);
    expect(await shared(page)).toBe(query);
    await page.keyboard.press('Escape');
    await page.locator(MAIN).focus();
    await page.keyboard.press('0');
    await expect.poll(async () => (await pixels(page)).ink).toBeGreaterThan(small.ink);
    // More steps than the system on the page at first can take.
    await chip(page, 'Dragon').click();
    await setSlider(page, 'Steps', '16');
    await open(page, CASE, await shared(page));
    await expect(chip(page, 'Dragon')).toHaveAttribute('aria-pressed', 'true');
    await expect(hud(page, 'Lines')).toContainText('65,536');
  });

  test('the keyboard: systems, steps, angle; and the picture as an SVG file', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, CASE);
    await page.locator(MAIN).focus();
    await page.keyboard.press('.');
    await expect(hud(page, 'Steps')).toContainText('7');
    await page.keyboard.press(',');
    await page.keyboard.press(',');
    await expect(hud(page, 'Steps')).toContainText('5');
    await page.keyboard.press(']');
    await expect(field(page, 'Angle')).toHaveValue('33.0');
    await page.keyboard.press('r');
    await expect(page.getByText('Plant 2.')).toBeVisible();
    await page.keyboard.press('n');
    await expect(chip(page, 'Spruce')).toHaveAttribute('aria-pressed', 'true');
    for (let i = 0; i < 3; i++) await page.keyboard.press('p');
    await expect(chip(page, 'Bush')).toHaveAttribute('aria-pressed', 'true');
    await openSection(page, 'Picture');
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save as SVG' }).click()]);
    expect(file.suggestedFilename()).toBe('bush.svg');
    const text = await new Response((await file.createReadStream()) as unknown as ReadableStream).text();
    expect(text.startsWith('<svg xmlns=')).toBe(true);
    expect(text.trimEnd().endsWith('</svg>')).toBe(true);
    await openSection(page, 'The word');
    await expect(page.getByRole('region', { name: 'The word after 4 steps' })).toContainText(/^F+/);
  });
});
