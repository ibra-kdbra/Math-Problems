/**
 * The linear map explorer: its mathematics against known values and against the C++ project it mirrors (no
 * browser), then the explorer on its page: dragging, the keyboard, the presets, power iteration and share links.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import * as lin from '../src/islands/explorers/linear-maps/linear';
import { planeView, toPlane, toScreen } from '../src/islands/explorers/linear-maps/scene';
import { mulberry32 } from '../src/islands/explorers/_dynamics/rng';
import { field, hud, MAIN, open, openSection, pixels, readout, setSlider, workbenchTests } from './workbench';

const CASE = {
  id: 'linear-maps',
  path: '/linear-algebra/linear-maps/',
  title: 'Linear map explorer',
  summary: 'Drag the two basis vectors',
  picture: /slanted grid, the unit circle stretched into an ellipse/,
};

test.describe('linear maps: the mathematics', () => {
  const PHI = (1 + Math.sqrt(5)) / 2;

  test('the four kinds of eigenvalues', () => {
    const symmetric = lin.eigen({ a: 2, b: 1, c: 1, d: 2 });
    expect(symmetric.kind).toBe('real');
    expect(symmetric.values[0]).toBeCloseTo(3, 12);
    expect(symmetric.values[1]).toBeCloseTo(1, 12);
    expect(lin.dot(symmetric.vectors[0]!, symmetric.vectors[1]!)).toBeCloseTo(0, 12);
    const shear = lin.eigen({ a: 1, b: 1, c: 0, d: 1 });
    expect(shear.kind).toBe('defective');
    expect(shear.vectors).toEqual([{ x: 1, y: 0 }]);
    const turn = lin.eigen({ a: 0, b: -1, c: 1, d: 0 });
    expect([turn.kind, turn.values[0], turn.imaginary, turn.vectors.length]).toEqual(['complex', 0, 1, 0]);
    expect(lin.eigen({ a: 5, b: 0, c: 0, d: 5 }).kind).toBe('scalar');
    const fibonacci = lin.eigen({ a: 1, b: 1, c: 1, d: 0 });
    expect(fibonacci.values[0]).toBeCloseTo(PHI, 12);
    expect(fibonacci.values[1]).toBeCloseTo(-1 / PHI, 12);
  });

  test('on 5,000 random maps: eigenvectors, singular values, polar parts and the way from the identity', () => {
    const random = mulberry32(5);
    const entry = () => 6 * random() - 3;
    let worst = 0;
    let flattened = 0;
    for (let n = 0; n < 5000; n++) {
      const m = { a: entry(), b: entry(), c: entry(), d: entry() };
      const e = lin.eigen(m);
      const det = lin.determinant(m);
      const product = e.kind === 'complex' ? e.values[0] ** 2 + e.imaginary ** 2 : e.values[0] * e.values[1];
      worst = Math.max(worst, Math.abs(product - det), Math.abs(e.values[0] + e.values[1] - lin.trace(m)));
      e.vectors.forEach((v, k) => {
        const w = lin.apply(m, v);
        worst = Math.max(worst, Math.hypot(w.x - e.values[k]! * v.x, w.y - e.values[k]! * v.y));
      });
      const [s1, s2] = lin.singularValues(m);
      worst = Math.max(worst, Math.abs(s1 * s2 - Math.abs(det)), Math.abs(s1 * s1 + s2 * s2 - (m.a ** 2 + m.b ** 2 + m.c ** 2 + m.d ** 2)));
      const p = lin.polar(m);
      expect(p === null).toBe(det < 0);
      if (p) {
        const back = lin.multiply(lin.rotation(p.angle), p.stretch);
        worst = Math.max(worst, Math.abs(back.a - m.a), Math.abs(back.b - m.b), Math.abs(back.c - m.c), Math.abs(back.d - m.d), Math.abs(p.stretch.b - p.stretch.c));
        for (let k = 1; k < 8; k++) if (lin.determinant(lin.between(m, k / 8)) <= 0) flattened++;
      }
    }
    expect(worst).toBeLessThan(1e-9);
    expect(flattened).toBe(0);
  });

  test('power iteration closes in by |λ₂/λ₁| each step, and stops when the vector vanishes', () => {
    const m = { a: 2, b: 1, c: 1, d: 2 };
    const steps = lin.powerIteration(m, { x: 1, y: 0.3 }, 12);
    const off = steps.map((s) => Math.abs((s.v.x - s.v.y) / (s.v.x + s.v.y)));
    for (let k = 0; k < 10; k++) expect(off[k + 1]! / off[k]!).toBeCloseTo(1 / 3, 6);
    expect(steps[12]!.rayleigh).toBeCloseTo(3, 9);
    expect(lin.powerIteration({ a: 0, b: 1, c: 0, d: 0 }, { x: 1, y: 0 }, 5)).toHaveLength(1);
    expect(lin.powerIteration(m, { x: 0, y: 0 }, 5)).toEqual([]);
  });

  test('the sentences', () => {
    const say = (a: number, b: number, c: number, d: number) => lin.describe({ a, b, c, d });
    expect(say(1, 0, 0, 1)).toBe('The identity: nothing moves.');
    expect(say(0, 0, 0, 0)).toBe('Sends every point to the origin.');
    expect(say(-1, 0, 0, -1)).toBe('A half turn about the origin.');
    expect(say(0, -1, 1, 0)).toBe('A rotation by 90°.');
    expect(say(0, 1, -1, 0)).toBe('A rotation by −90°.');
    expect(say(0, 1, 1, 0)).toBe('A reflection in the line at 45°.');
    expect(say(0.5, 0.5, 0.5, 0.5)).toBe('An orthogonal projection onto a line.');
    expect(say(1, 1, 0, 0)).toBe('A slanted projection onto a line.');
    expect(say(1, 2, 2, 4)).toBe('Flattens the plane onto a line: it has no inverse.');
    expect(say(1, 1, 0, 1)).toBe('A shear: one line stays put and the rest slides along it.');
    expect(say(2, 1, 1, 2)).toBe('Stretches by 3 and 1 along two perpendicular lines.');
    expect(say(3, 1, 0, 2)).toBe('Stretches by 3 and 2 along two slanted lines.');
    expect(say(1, -2, 1, 0)).toBe('Turns every direction: no line through the origin is kept.');
  });

  test('the presets are those of the C++ project, in the same order', () => {
    const header = readFileSync(join(process.cwd(), '..', 'Linear_Algebra', 'Linear_Maps', 'src', 'linear_map.hpp'), 'utf8');
    const source = readFileSync(join(process.cwd(), 'src', 'islands', 'explorers', 'linear-maps', 'index.tsx'), 'utf8');
    const cpp = [...header.matchAll(/\{"(\w+)", \{([^}]+)\}, "/g)].map((m) => [m[1], m[2]!.split(',').map(Number)]);
    const ts = [...source.matchAll(/\{ id: '(\w+)'.*matrix: \{ a: (\S+), b: (\S+), c: (\S+), d: (\S+) \} \}/g)].map((m) => [m[1], m.slice(2, 6).map(Number)]);
    expect(cpp).toHaveLength(8);
    expect(ts).toEqual(cpp);
  });
});

workbenchTests(CASE);

/** Where a point of the plane is on the page. */
async function at(page: Page, x: number, y: number): Promise<[number, number]> {
  const box = (await page.locator(MAIN).boundingBox())!;
  const p = planeView(box.width, box.height);
  const [sx, sy] = toScreen(p, { x, y });
  expect(toPlane(p, sx, sy).x).toBeCloseTo(x, 9);
  return [box.x + sx, box.y + sy];
}

test.describe('linear maps: the explorer', () => {
  test.use({ viewport: { width: 1280, height: 1800 }, reducedMotion: 'reduce' });

  test('dragging the tips sets the columns, and the values follow', async ({ page }) => {
    await open(page, CASE);
    await expect(hud(page, 'Determinant')).toContainText('3');
    await page.mouse.move(...(await at(page, 2, 1)));
    await page.mouse.down();
    await page.mouse.move(...(await at(page, 1, 0)), { steps: 5 });
    await page.mouse.up();
    await expect(field(page, 'Top left')).toHaveValue('1.00');
    await expect(field(page, 'Bottom left')).toHaveValue('0.00');
    await page.mouse.move(...(await at(page, 1, 2)));
    await page.mouse.down();
    await page.mouse.move(...(await at(page, 1, 1)), { steps: 5 });
    await page.mouse.up();
    await expect(page.locator('[data-explorer-frame]').getByText('A shear: one line stays put')).toBeVisible();
    await expect(hud(page, 'Eigenvalues')).toContainText('1 twice');
    // A press away from both tips moves nothing.
    await page.mouse.move(...(await at(page, -2, -2)));
    await page.mouse.down();
    await page.mouse.move(...(await at(page, -1, -1)), { steps: 3 });
    await page.mouse.up();
    await expect(field(page, 'Top left')).toHaveValue('1.00');
  });

  test('the arrow keys move i, and j with Shift', async ({ page }) => {
    await open(page, CASE);
    await page.locator(MAIN).focus();
    await page.keyboard.press('ArrowRight');
    await expect(field(page, 'Top left')).toHaveValue('2.10');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(field(page, 'Bottom right')).toHaveValue('1.90');
    await expect(page.getByRole('group', { name: 'Presets' }).locator('[aria-pressed="true"]')).toHaveCount(0);
  });

  test('presets, the values panel, and a flattened plane', async ({ page }) => {
    await open(page, CASE);
    await page.getByRole('button', { name: 'Projection', exact: true }).click();
    await expect(hud(page, 'Determinant')).toContainText('0');
    await openSection(page, 'Values');
    await expect(readout(page, 'Condition number')).toHaveText('∞');
    await page.getByRole('button', { name: 'Reflection', exact: true }).click();
    await expect(page.locator('[data-explorer-frame]').getByText('the map flips the plane')).toBeVisible();
    await page.getByRole('button', { name: 'Rotation', exact: true }).click();
    await expect(readout(page, 'Turn')).toHaveText('90');
    await expect(hud(page, 'Eigenvalues')).toContainText('0 ± 1i');
  });

  test('halfway from the identity the picture differs, and hiding the eigenvectors changes it', async ({ page }) => {
    await open(page, CASE);
    await openSection(page, 'Show');
    const whole = (await pixels(page)).hash;
    await setSlider(page, 'From the identity to the map', '0.5');
    await expect.poll(async () => (await pixels(page)).hash).not.toBe(whole);
    // Half of the way: eigenvalues 2 and 1, so the area factor is 2.
    await expect(hud(page, 'Determinant')).toContainText('2');
    await setSlider(page, 'From the identity to the map', '1');
    await expect(hud(page, 'Determinant')).toContainText('3');
    // The first reads of the canvas can change its antialiasing, so compare neighbouring pictures only.
    const again = (await pixels(page)).hash;
    await page.getByRole('switch', { name: 'Kept directions' }).click();
    await expect.poll(async () => (await pixels(page)).hash).not.toBe(again);
  });

  test('power iteration steps towards the dominant eigenvector', async ({ page }) => {
    await open(page, CASE);
    await page.getByRole('button', { name: 'Power iteration', exact: true }).click();
    const step = page.getByRole('button', { name: 'Step the iteration forward' });
    await expect(hud(page, 'Step')).toContainText('0');
    for (let k = 0; k < 8; k++) await step.click();
    await expect(hud(page, 'Step')).toContainText('8');
    await expect(hud(page, 'Estimate')).toContainText('3.0000');
    await page.getByRole('button', { name: 'Rotation', exact: true }).click();
    await expect(page.getByText('Complex eigenvalues: the vector keeps turning')).toBeVisible();
    await expect(hud(page, 'Step')).toContainText('0');
  });

  test('a link brings back the matrix and the view', async ({ page }) => {
    await open(page, CASE, '?explore=linear-maps&top-left=0.5&bottom-right=-1.5&view=power');
    await expect(field(page, 'Top left')).toHaveValue('0.50');
    await expect(field(page, 'Bottom right')).toHaveValue('-1.50');
    await expect(field(page, 'Top right')).toHaveValue('1.00');
    await expect(page.getByRole('button', { name: 'Power iteration', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('linear maps: playing and touch', () => {
  test('it plays from the identity to the map once, then stops', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1800 });
    await open(page, CASE);
    await page.getByRole('button', { name: 'Saddle', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play' }).first()).toBeVisible({ timeout: 10_000 });
    await expect(hud(page, 'Determinant')).toContainText('1');
    await expect(hud(page, 'Eigenvalues')).toContainText('2, 0.5');
  });

  test('a finger drags an arrow only when it starts on the tip', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await open(page, CASE);
    const prevented = (x: number, y: number) =>
      page.locator(MAIN).evaluate(
        (canvas, [cx, cy]) => {
          const touch = new Touch({ identifier: 1, target: canvas, clientX: cx!, clientY: cy! });
          return !canvas.dispatchEvent(new TouchEvent('touchstart', { touches: [touch], cancelable: true, bubbles: true }));
        },
        [x, y],
      );
    expect(await prevented(...(await at(page, 2, 1)))).toBe(true);
    expect(await prevented(...(await at(page, -2, 0)))).toBe(false);
    await context.close();
  });
});
