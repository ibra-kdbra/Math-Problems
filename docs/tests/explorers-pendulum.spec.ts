/**
 * The double pendulum explorer: its mathematics against the energy, the small swings and values printed by the C++
 * project it mirrors (no browser), then the explorer on its page: drifting apart, dragging a mass, the flip map, the
 * keyboard and share links.
 */
import { expect, test, type Page } from '@playwright/test';
import * as dp from '../src/islands/explorers/double-pendulum/pendulum';
import { anglesAt, mapSquare, planeView, toScreen } from '../src/islands/explorers/double-pendulum/scene';
import { mulberry32 } from '../src/islands/explorers/_dynamics/rng';
import { field, hud, MAIN, open, openSection, pixels, readout, setSlider, workbenchTests } from './workbench';

const CASE = {
  id: 'double-pendulum',
  path: '/math-chaos/double-pendulum/',
  title: 'Double pendulum explorer',
  summary: 'pendulums that start almost alike',
  picture: /Two double pendulums, one orange and one blue/,
};

test.describe('double pendulum: the mathematics', () => {
  test('every start moves as in the C++ program', () => {
    // Angles and speeds after 4 s, energy, the two small periods, and the first flip within 6 s.
    const printed: Record<string, [number[], number, number, number, number]> = {
      classic: [[1.4529372246, 1.3402421888, -4.250332226, -0.2748298042], 14.715, 2.6210524301, 1.0856754642, -1],
      together: [[-0.1730331282, -0.2434317605, 0.0577779226, 0.081887322], -28.836372584, 2.6210524301, 1.0856754642, -2],
      opposed: [[-0.1744831455, 0.2460154982, -0.0223253785, 0.0313587241], -28.836372584, 2.6210524301, 1.0856754642, -2],
      level: [[-0.4752421149, -1.2404500733, -1.9039260547, -4.6177602158], 0, 2.6210524301, 1.0856754642, -1],
      folded: [[0.011845303, -0.803087147, -6.7520273033, 6.2904382961], 9.81, 2.6210524301, 1.0856754642, -1],
      upright: [[2.5680686404, 17.8705360195, 5.2133259414, 7.1161640069], 29.4165539156, 2.6210524301, 1.0856754642, 0.277],
      heavy: [[-1.4571595189, 0.6763974887, -3.5068003015, 0.3552175602], -4.3936943639, 2.7745221621, 0.5921434176, -1],
      whip: [[-1.4137031799, 13.3906406831, -1.4512383086, 9.2658298239], 16.8692544832, 2.4386139596, 1.3035868433, 2.835],
    };
    expect(dp.PRESETS.map((p) => p.id)).toEqual(Object.keys(printed));
    for (const p of dp.PRESETS) {
      const [after, energy, slow, fast, flip] = printed[p.id]!;
      const start = dp.atRest(p.upper, p.lower);
      const end = dp.advance(p.system, start, 4);
      after.forEach((v, i) => expect(end[i]!, `${p.id} ${i}`).toBeCloseTo(v, 7));
      expect(dp.energy(p.system, start), p.id).toBeCloseTo(energy, 8);
      expect(dp.periods(p.system).slow, p.id).toBeCloseTo(slow, 9);
      expect(dp.periods(p.system).fast, p.id).toBeCloseTo(fast, 9);
      expect(dp.firstFlip(p.system, start, 6, dp.STEP), p.id).toBeCloseTo(flip, 9);
    }
  });

  test('the accelerations satisfy both equations of motion, and the energy stays the same', () => {
    const random = mulberry32(5);
    const between = (lo: number, hi: number) => lo + (hi - lo) * random();
    for (let i = 0; i < 200; i++) {
      const s = { m1: between(0.2, 5), m2: between(0.2, 5), l1: between(0.3, 2), l2: between(0.3, 2), g: between(1, 25) };
      const q = Float64Array.of(between(-3, 3), between(-3, 3), between(-5, 5), between(-5, 5));
      const [a1, a2, w1, w2] = q as unknown as [number, number, number, number];
      const [u, v] = dp.accelerations(s, q);
      const d = a1 - a2;
      const m = s.m1 + s.m2;
      expect(m * s.l1 * u + s.m2 * s.l2 * v * Math.cos(d) + s.m2 * s.l2 * w2 * w2 * Math.sin(d) + m * s.g * Math.sin(a1)).toBeCloseTo(0, 8);
      expect(s.l2 * v + s.l1 * u * Math.cos(d) - s.l1 * w1 * w1 * Math.sin(d) + s.g * Math.sin(a2)).toBeCloseTo(0, 8);
    }
    for (const p of dp.PRESETS) {
      const run = new dp.Run(p.system, dp.atRest(p.upper, p.lower), 1, 0);
      run.step(10_000);
      expect(run.energyError(), p.id).toBeLessThan(1e-6);
    }
  });

  test('chaos and order: the rate at which two starts part', () => {
    const rate = (id: string) => {
      const p = dp.PRESETS.find((q) => q.id === id)!;
      return dp.lyapunov(p.system, dp.atRest(p.upper, p.lower));
    };
    expect(rate('classic')).toBeGreaterThan(1.2);
    expect(rate('classic')).toBeLessThan(1.6);
    expect(dp.coarseStep(dp.PRESETS.find((p) => p.id === 'heavy')!.system)).toBeCloseTo(0.005921434, 9);
    expect(rate('together')).toBeLessThan(0.05);
    // A thousandth of a degree becomes ten centimetres after 7.56 s, as in the project's README.
    const run = new dp.Run(dp.EQUAL, dp.atRest(120, 120), 2, dp.radians(0.001));
    while (run.gap() <= 0.1) run.step();
    expect(run.time).toBeCloseTo(7.56, 1);
    expect(run.gaps).toHaveLength(Math.floor(run.steps / dp.GAP_STEPS) + 1);
    // Many pendulums start evenly spread, and the first one does not care about the others.
    const many = new dp.Run(dp.EQUAL, dp.atRest(120, 120), 5, 0.4);
    expect([1, 2, 3, 4].map((i) => many.states[4 * i + 1]! - many.states[4 * i - 3]!).every((d) => Math.abs(d - 0.1) < 1e-12)).toBe(true);
    many.step(4000);
    expect([...many.states.slice(0, 4)]).toEqual([...dp.advance(dp.EQUAL, dp.atRest(120, 120), 4)]);
  });

  test('the flip map: its symmetry, its grey part and its colours', () => {
    const size = 24;
    const rows = Array.from({ length: size }, (_, y) => dp.mapRow(dp.EQUAL, y, size, 3));
    for (let y = 0; y < size; y++) {
      expect([...rows[y]!], `row ${y}`).toEqual([...rows[size - 1 - y]!].reverse());
      rows[y]!.forEach((t, x) => expect(t === dp.NEVER_FLIPS).toBe(2 * Math.cos(dp.mapAngle(x, size)) + Math.cos(dp.mapAngle(y, size)) > 1));
    }
    expect([...dp.mapOrder()].sort((a, b) => a - b)).toEqual(Array.from({ length: dp.MAP_SIZE / 2 }, (_, i) => i));
    expect(dp.mapOrder().slice(0, 6)).toEqual([0, 32, 64, 96, 128, 16]);
    // double-pendulum's flip_colour
    const colours: [number, number[]][] = [
      [0.1, [255, 246, 196]],
      [0.5, [255, 232, 167]],
      [2, [237, 108, 76]],
      [5, [167, 43, 113]],
      [10, [97, 27, 117]],
      [20, [40, 16, 74]],
      [dp.NO_FLIP, [10, 8, 18]],
      [dp.NEVER_FLIPS, [74, 78, 88]],
    ];
    for (const [t, c] of colours) expect(dp.flipColour(t), `${t} s`).toEqual(c);
    const square = mapSquare(700, 525);
    expect(anglesAt(square, square.x + square.side / 2, square.y)).toEqual({ upper: 0, lower: 180 });
    expect(anglesAt(square, square.x - 1, square.y + 5)).toBeNull();
  });
});

workbenchTests(CASE);

/** Where a mass of a pendulum at rest is on the page. */
async function placeOf(page: Page, mass: 'upper' | 'lower', upper: number, lower: number): Promise<[number, number]> {
  const box = (await page.locator(MAIN).boundingBox())!;
  const q = dp.atRest(upper, lower);
  const [x, y] = toScreen(planeView(box.width, box.height, dp.EQUAL), mass === 'upper' ? dp.elbow(dp.EQUAL, q) : dp.tip(dp.EQUAL, q));
  return [box.x + x, box.y + y];
}
/** Where a start is on the flip map. */
async function onMap(page: Page, upper: number, lower: number): Promise<[number, number]> {
  const box = (await page.locator(MAIN).boundingBox())!;
  const s = mapSquare(box.width, box.height);
  return [box.x + s.x + ((upper + 180) / 360) * s.side, box.y + s.y + ((180 - lower) / 360) * s.side];
}

test.describe('double pendulum: the explorer', () => {
  test.use({ viewport: { width: 1280, height: 1800 }, reducedMotion: 'reduce' });

  test('opens when the two have parted; letting go again puts them side by side', async ({ page }) => {
    await open(page, CASE);
    await expect(hud(page, 'Time')).toContainText('8.6');
    await expect(hud(page, 'First flip')).toContainText('6.89 s');
    await expect(hud(page, 'Distance')).toContainText(/0\.\d+\s*m$/);
    await page.getByRole('button', { name: 'Restart the pendulum' }).click();
    await expect(hud(page, 'Time')).toContainText('0.0');
    await expect(hud(page, 'Distance')).toContainText('17.5 µm');
    await page.getByRole('button', { name: 'Step the pendulum forward' }).click();
    await expect(hud(page, 'Time')).toContainText('0.1');
    await expect(hud(page, 'First flip')).toContainText('not yet');
    await setSlider(page, 'Pendulums', '1');
    await expect(hud(page, 'Distance')).toHaveCount(0);
    await expect(page.getByRole('img', { name: /Line chart of the distance/ })).toHaveCount(0);
  });

  test('the starts: chaotic, regular, and too little energy to flip', async ({ page }) => {
    await open(page, CASE);
    await openSection(page, 'Values');
    await expect(readout(page, 'Tenfold apart every')).toHaveText(/^1\.[5-8]$/);
    await page.getByRole('button', { name: 'Together', exact: true }).click();
    await expect(hud(page, 'First flip')).toContainText('never');
    await expect(readout(page, 'Tenfold apart every')).toHaveText('–');
    await expect(page.getByText('regular: starts stay together')).toBeVisible();
    await expect(readout(page, 'Small swing together')).toHaveText('2.62');
    await page.getByRole('button', { name: 'Heavy', exact: true }).click();
    await expect(readout(page, 'Small swing opposed')).toHaveText('0.59');
    await openSection(page, 'Masses and rods');
    await expect(field(page, 'Lower mass')).toHaveValue('5.00');
  });

  test('a mass can be dragged, by its place on the picture', async ({ page }) => {
    await open(page, CASE);
    await page.getByRole('button', { name: 'Together', exact: true }).click();
    await page.mouse.move(...(await placeOf(page, 'lower', 10, 14.1)));
    await page.mouse.down();
    await page.mouse.move(...(await placeOf(page, 'lower', 10, 100)), { steps: 8 });
    await page.mouse.up();
    expect(Number(await field(page, 'Angle of the lower rod').inputValue())).toBeCloseTo(100, -0.5);
    await expect(field(page, 'Angle of the upper rod')).toHaveValue('10.0');
    await page.mouse.move(...(await placeOf(page, 'upper', 10, 100)));
    await page.mouse.down();
    await page.mouse.move(...(await placeOf(page, 'upper', -120, 100)), { steps: 8 });
    await page.mouse.up();
    expect(Number(await field(page, 'Angle of the upper rod').inputValue())).toBeCloseTo(-120, -0.5);
    await expect(page.getByText('Your own start.')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Starts' }).locator('[aria-pressed="true"]')).toHaveCount(0);
  });

  test('the flip map is computed, tells about a start, and lets go from a click', async ({ page }) => {
    await open(page, CASE);
    await page.getByRole('button', { name: 'Flip map', exact: true }).click();
    await expect(page.getByText('Click the map to let go from there.')).toBeVisible({ timeout: 30_000 });
    // The colours of a grey, a quick and the mirrored quick start.
    const colour = async (upper: number, lower: number) => {
      const [x, y] = await onMap(page, upper, lower);
      return page.locator(MAIN).evaluate(
        (el: HTMLCanvasElement, at) => {
          const box = el.getBoundingClientRect();
          const f = el.width / box.width;
          return [...el.getContext('2d')!.getImageData(Math.round((at[0]! - box.left) * f), Math.round((at[1]! - box.top) * f), 1, 1).data.slice(0, 3)];
        },
        [x, y],
      );
    };
    expect(await colour(0, 0)).toEqual([74, 78, 88]);
    for (const [upper, lower] of [[-170, 60], [170, -60]] as const) {
      const [r, g] = await colour(upper, lower);
      expect(r).toBeGreaterThan(230);
      expect(g).toBeGreaterThan(150);
    }
    await page.mouse.move(...(await onMap(page, 0, 0)));
    await expect(hud(page, 'First flip')).toContainText('never');
    await page.mouse.move(...(await onMap(page, 170, -60)));
    await expect(hud(page, 'First flip')).toContainText(/0\.\d\d s/);
    await page.mouse.click(...(await onMap(page, 170, -60)));
    await expect(page.getByRole('button', { name: 'Pendulums', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(Number(await field(page, 'Angle of the upper rod').inputValue())).toBeCloseTo(170, -0.5);
    expect(Number(await field(page, 'Angle of the lower rod').inputValue())).toBeCloseTo(-60, -0.5);
  });

  test('the keyboard turns the rods, changes the view and lets go', async ({ page }) => {
    await open(page, CASE);
    const canvas = page.locator(MAIN);
    await canvas.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(field(page, 'Angle of the upper rod')).toHaveValue('121.0');
    await expect(field(page, 'Angle of the lower rod')).toHaveValue('110.0');
    await page.keyboard.press('m');
    await expect(canvas).toHaveAttribute('aria-label', /upper rod is at 121 and the lower rod at 110 degrees/);
    for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+ArrowRight');
    await expect(field(page, 'Angle of the upper rod')).toHaveValue('-179.0');
    await page.keyboard.press('Enter');
    await expect(canvas).toHaveAttribute('aria-label', /^2 double pendulums let go with the upper rod at -179/);
    const before = (await pixels(page)).hash;
    await page.getByRole('switch', { name: 'Trails', exact: true }).click();
    await page.keyboard.press('Tab');
    await canvas.focus();
    await page.keyboard.press(' ');
    await expect.poll(async () => (await pixels(page)).hash).not.toBe(before);
  });

  test('a link carries the start, the masses and the number of pendulums', async ({ page }) => {
    await open(page, CASE);
    await page.getByRole('button', { name: 'Whip', exact: true }).click();
    await setSlider(page, 'Angle of the lower rod', '-45.5');
    await setSlider(page, 'Pendulums', '30');
    await page.getByLabel('First and last start differ by').selectOption({ label: '1°' });
    await page.locator('[data-share-button]').first().click();
    const link = await page.getByRole('dialog', { name: 'Share this view' }).locator('[data-share-link]').inputValue();
    const other = await page.context().newPage();
    await other.setViewportSize({ width: 1280, height: 1800 });
    await open(other, CASE, new URL(link).search);
    await expect(field(other, 'Angle of the upper rod')).toHaveValue('100.0');
    await expect(field(other, 'Angle of the lower rod')).toHaveValue('-45.5');
    await expect(field(other, 'Pendulums')).toHaveValue('30');
    await expect(other.getByLabel('First and last start differ by')).toHaveValue('1');
    await openSection(other, 'Masses and rods');
    await expect(field(other, 'Upper mass')).toHaveValue('4.00');
    await expect(field(other, 'Lower length')).toHaveValue('0.60');
  });
});
