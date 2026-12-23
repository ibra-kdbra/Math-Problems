/**
 * The Newton fractal explorer: its mathematics against textbook formulas and values printed by the C++ project it
 * mirrors (no browser), then the explorer on its page: the picture itself, dragging roots, adding and removing points,
 * the map of all cubics, growing, the keyboard and share links.
 */
import { expect, test, type Page } from '@playwright/test';
import { mulberry32 } from '../src/islands/explorers/_dynamics/rng';
import { complexToScreen, type View } from '../src/islands/explorers/_mandelbrot/mandelbrot';
import * as nf from '../src/islands/explorers/newton-fractals/newton';
import { field, hud, MAIN, open, openSection, pixels, readout, setSlider, workbenchTests } from './workbench';

const CASE = {
  id: 'newton-fractals',
  path: '/math-chaos/newton-fractals/',
  title: 'Newton fractal explorer',
  summary: 'Drag the roots of a function',
  picture: /Three coloured regions, one for each root/,
};
const HALLEY: nf.Method = { rule: 'halley', factor: 1 };
const preset = (id: nf.PresetId) => nf.PRESETS.find((p) => p.id === id)!.func;
const close = (a: nf.Complex, b: nf.Complex, digits = 9) => {
  expect(a[0]).toBeCloseTo(b[0], digits);
  expect(a[1]).toBeCloseTo(b[1], digits);
};

test.describe('Newton fractals: the mathematics', () => {
  test('every built-in function behaves as in the C++ program', () => {
    // From 0.31 + 0.47i: root and steps with Newton, Halley and a step factor of 0.7; one step of both methods; the
    // colours of the point; and the lengths of all attracting cycles.
    const printed: Record<string, { runs: number[][]; newton: number[]; halley: number[]; basin: number[]; colour: number[]; cycles: number[] }> = {
      cubic: { runs: [[2, 4.12622568], [0, 4.70810477], [2, 10.32770313]], newton: [-0.2073089924, -0.6532732936], halley: [0.9701737555, 1.2421616992], basin: [48, 182, 138], colour: [0, 174, 192], cycles: [] },
      quintic: { runs: [[2, 7.83869742], [1, 2.81658561], [2, 10.25119854]], newton: [-1.1253145449, 1.8165458154], halley: [0.4275258526, 0.7156090484], basin: [41, 150, 115], colour: [61, 210, 235], cycles: [] },
      ring: { runs: [[2, 3.67479076], [1, 3.43308013], [2, 5.65416657]], newton: [-1.2486151238, 0.0694154950], halley: [0.4762875084, 0.8891813792], basin: [49, 186, 140], colour: [5, 184, 210], cycles: [] },
      row: { runs: [[2, 2.84367750], [2, 2.19871268], [2, 5.96123130]], newton: [0.2366463979, 0.1055353977], halley: [0.0397850386, -0.1460184392], basin: [50, 191, 144], colour: [224, 154, 77], cycles: [] },
      stuck: { runs: [[0, 3.82605777], [0, 2.02474747], [0, 5.33238825]], newton: [0.8807080068, 0.2975736774], halley: [0.9893685625, 0.5470546649], basin: [236, 128, 71], colour: [234, 139, 182], cycles: [2] },
      rabbit: { runs: [[1, 4.15641717], [1, 2.46487683], [1, 6.19292909]], newton: [0.8638569007, -0.7729884748], halley: [1.2854452997, 0.3937183446], basin: [59, 143, 233], colour: [174, 170, 67], cycles: [6] },
      double: { runs: [[0, 9.04187511], [0, 5.99109684], [0, 14.40294012]], newton: [0.5804811762, -0.1147027772], halley: [0.8637134942, 0.2212635301], basin: [177, 97, 56], colour: [250, 154, 195], cycles: [] },
      pole: { runs: [[0, 4.70810477], [0, 5.32137724], [0, 7.76882320]], newton: [0.9701737555, 1.2421616992], halley: [0.1578614923, 0.0552605598], basin: [228, 124, 69], colour: [86, 172, 109], cycles: [] },
    };
    const z: nf.Complex = [0.31, 0.47];
    expect(nf.PRESETS.map((p) => p.id)).toEqual(Object.keys(printed));
    for (const p of nf.PRESETS) {
      const want = printed[p.id]!;
      [nf.PLAIN, HALLEY, { rule: 'newton', factor: 0.7 } as const].forEach((m, k) => {
        const j = nf.follow(p.func, m, z, 60);
        expect(j.arrived, p.id).toBe(true);
        expect(j.root, p.id).toBe(want.runs[k]![0]);
        expect(j.steps, p.id).toBeCloseTo(want.runs[k]![1]!, 6);
      });
      close(nf.step(p.func, nf.PLAIN, z), want.newton as unknown as nf.Complex, 8);
      close(nf.step(p.func, HALLEY, z), want.halley as unknown as nf.Complex, 8);
      expect(nf.basinColour(nf.follow(p.func, nf.PLAIN, z, 60), 60, nf.halfLight(nf.PLAIN, 60)), p.id).toEqual(want.basin);
      expect(nf.functionColour(p.func, z, 0.005), p.id).toEqual(want.colour);
      expect(nf.cycles(p.func).map((c) => c.length), p.id).toEqual(want.cycles);
    }
  });

  test('the map of all cubics, at six places', () => {
    const printed: [nf.Complex, number, boolean, number][] = [
      [[0, 4.52], 0, false, 200],
      [[1.3, 0.4], 1, true, 3.09436987],
      [[-0.7, 2.1], 0, true, 4.4629157],
      [[0.1, 0.3], 2, true, 1.53153025],
      [[0.8118, 0.847], 1, false, 200],
      [[0, 2.938], 0, false, 200],
    ];
    for (const [c, root, arrived, steps] of printed) {
      const j = nf.follow(nf.cubic(c), nf.PLAIN, nf.middle(c), 200);
      expect([j.root, j.arrived], String(c)).toEqual([root, arrived]);
      expect(j.steps, String(c)).toBeCloseTo(steps, 6);
      // A black place has a cycle, the others have none.
      expect(nf.cycles(nf.cubic(c)).length, String(c)).toBe(arrived ? 0 : 1);
    }
    // Where a cubic lies on the map does not depend on where its roots are, only on their shape.
    close(nf.placeOf(preset('cubic'))!, [0, Math.sqrt(3)]);
    close(nf.placeOf(nf.cubic([0.3, -2]))!, [0.3, -2]);
    const moved = nf.cubic([0.3, -2]).roots.map(([x, y]): nf.Complex => [2 * x - y + 1, x + 2 * y - 3]);
    close(nf.placeOf({ roots: moved, poles: [] })!, [0.3, -2]);
    expect(nf.placeOf(preset('quintic'))).toBeNull();
    expect(nf.placeOf(preset('pole'))).toBeNull();
  });

  test('the steps are those of the textbooks', () => {
    const random = mulberry32(3);
    for (let i = 0; i < 200; i++) {
      // For z² - 1 and w = (z - 1)/(z + 1), Newton squares w and Halley cubes it (Cayley).
      const z: nf.Complex = [4 * random() - 2, 4 * random() - 2];
      const pair: nf.Func = { roots: [[1, 0], [-1, 0]], poles: [] };
      const size = (p: nf.Complex) => nf.distance(p, [1, 0]) / nf.distance(p, [-1, 0]);
      expect(size(nf.step(pair, nf.PLAIN, z)) / size(z) ** 2).toBeCloseTo(1, 9);
      expect(size(nf.step(pair, HALLEY, z)) / size(z) ** 3).toBeCloseTo(1, 9);
      // Halley for z³ - 1 is Newton for (z³ - 1)/z.
      close(nf.step(preset('cubic'), HALLEY, z), nf.step(preset('pole'), nf.PLAIN, z), 7);
    }
    expect(nf.follow(preset('cubic'), nf.PLAIN, [1, 0], 60)).toMatchObject({ root: 0, arrived: true, steps: 0 });
  });

  test('polynomials are solved, also with a double root', () => {
    const roots = nf.solve(nf.expand(preset('double').roots));
    expect(roots.filter((r) => nf.distance(r, [1, 0]) < 1e-9)).toHaveLength(2);
    expect(nf.solve([[2, 0], [-2, 0], [0, 0], [1, 0]]).map((r) => nf.size(nf.value(preset('stuck'), r))).every((v) => v < 1e-12)).toBe(true);
    expect(nf.solve([[5, 0]])).toEqual([]);
  });

  test('shares, texts and formulas', () => {
    const { parts, steps } = nf.shares(preset('cubic'), nf.PLAIN, [0, 0], 1.6, 60);
    expect(parts.reduce((a, b) => a + b)).toBeGreaterThan(0.999);
    expect(parts[1]).toBeCloseTo(parts[2]!, 6);
    expect(steps).toBeCloseTo(5.2, 1);
    expect(nf.complexText([-0.5, -0.004])).toBe('−0.50 + 0.00i');
    expect(nf.complexText([-0.001, -1.25], 1)).toBe('0.0 − 1.3i');
    expect(nf.functionTex(preset('stuck'))).toBe('z^3 - 2z + 2');
    expect(nf.functionTex(preset('pole'))).toBe(String.raw`\dfrac{z^3 - 1}{z}`);
    expect(nf.functionTex(nf.cubic([0.123, 0.4]))).toBe('(z - r_1)(z - r_2)(z - r_3)');
    expect(nf.functionTex({ roots: [[0.1, 0.2], [1, 1], [2, 1], [3, 1]], poles: [] })).toBe(String.raw`\prod_{k=1}^{4} (z - r_k)`);
  });

  test('points in a link: there and back, and nonsense is refused', () => {
    const points: nf.Complex[] = [[1, 0], [-0.123456789, 4.5], [0, -8]];
    expect(nf.pointsFromText(nf.pointsToText(points))).toEqual(points);
    expect(nf.pointsFromText('500_-20')).toEqual([[8, -8]]);
    for (const text of ['', '1', '1_2_3', '1_x', '1e5_2', '1__2', Array(18).fill('1').join('_')]) expect(nf.pointsFromText(text), text).toBeNull();
  });
});

workbenchTests(CASE);

/** Where a point of the plane is in the window. */
async function at(page: Page, view: View, z: nf.Complex): Promise<[number, number]> {
  const box = (await page.locator(MAIN).boundingBox())!;
  const [x, y] = complexToScreen(view, box.width, box.height, z[0], z[1]);
  return [box.x + x, box.y + y];
}
async function colourAt(page: Page, view: View, z: nf.Complex): Promise<number[]> {
  const place = await at(page, view, z);
  return page.locator(MAIN).evaluate((el: HTMLCanvasElement, [x, y]) => {
    const box = el.getBoundingClientRect();
    const f = el.width / box.width;
    return [...el.getContext('2d')!.getImageData(Math.round((x! - box.left) * f), Math.round((y! - box.top) * f), 1, 1).data.slice(0, 3)];
  }, place);
}
/** The colour on the screen is the computed one (a few levels of difference are the pixel's width). */
async function expectColour(page: Page, view: View, z: nf.Complex, want: nf.Rgb) {
  await expect.poll(async () => Math.max(...(await colourAt(page, view, z)).map((c, i) => Math.abs(c - want[i]!))), { message: String(z) }).toBeLessThan(9);
}
const drag = async (page: Page, from: [number, number], to: [number, number]) => {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  await page.mouse.up();
};
const points = (page: Page) => page.getByRole('group', { name: 'Point to change' }).getByRole('button');

test.describe('Newton fractals: the explorer', () => {
  test.use({ viewport: { width: 1280, height: 1800 }, reducedMotion: 'reduce' });
  const view = nf.fit(preset('cubic'));

  test('the picture shows the computed basins, the function and the map', async ({ page }) => {
    await open(page, CASE);
    const noPath = async () => {
      await page.locator(MAIN).focus();
      await page.keyboard.press('Escape');
    };
    const basin = (f: nf.Func, z: nf.Complex, m = nf.PLAIN) => nf.basinColour(nf.follow(f, m, z, 60), 60, nf.halfLight(m, 60));
    for (const z of [[1.4, 0.5], [-0.9, 1.2], [-1, -0.6], [0.75, 0.1]] as const) await expectColour(page, view, z, basin(preset('cubic'), z));
    await page.getByRole('button', { name: 'Stuck', exact: true }).click();
    await noPath();
    for (const z of [[0, 0.01], [0.6, 1.4], [-1.2, 0.3]] as const) await expectColour(page, nf.fit(preset('stuck')), z, basin(preset('stuck'), z));
    await page.getByRole('button', { name: 'Pole', exact: true }).click();
    await page.getByRole('button', { name: 'Function', exact: true }).click();
    for (const z of [[1.35, 0.6], [-0.8, 0.1], [0.3, -0.5]] as const) await expectColour(page, view, z, nf.functionColour(preset('pole'), z, 0.004));
    await page.getByRole('button', { name: 'All cubics', exact: true }).click();
    const map = (c: nf.Complex) => nf.basinColour(nf.follow(nf.cubic(c), nf.PLAIN, nf.middle(c), 200), 200, nf.halfLight(nf.PLAIN, 200));
    for (const c of [[2.5, 1], [-3, -2], [0.1, 0.3]] as const) await expectColour(page, nf.MAP_HOME, c, map(c));
    await page.getByRole('button', { name: 'Mandelbrot set', exact: true }).click();
    for (const c of [[0, 4.52], [0.1, 4.41]] as const) await expectColour(page, { cx: 0, cy: 4.52, r: 0.13 }, c, map(c));
  });

  test('live values and properties of the function', async ({ page }) => {
    await open(page, CASE);
    await openSection(page, 'Values');
    await expect(readout(page, 'Root 1')).toHaveText('34.1');
    await expect(readout(page, 'Average steps')).toHaveText('5.2');
    await expect(readout(page, 'Cycles')).toHaveText('none');
    await page.mouse.move(...(await at(page, view, [1, 0.8])));
    await expect(hud(page, 'z')).toContainText('1.00 + 0.80i');
    await expect(hud(page, 'Finds')).toContainText('root 1');
    await page.getByRole('button', { name: 'Stuck', exact: true }).click();
    await expect(readout(page, 'Cycles')).toHaveText('2 points');
    await page.mouse.move(...(await at(page, nf.fit(preset('stuck')), [0, 0])));
    await expect(hud(page, 'Finds')).toContainText('no root');
    await page.getByRole('button', { name: 'Halley', exact: true }).click();
    await expect(readout(page, 'Cycles')).toHaveText('–');
    // A double root is listed once.
    await page.getByRole('button', { name: 'Double root', exact: true }).click();
    await expect(page.locator('dl dt', { hasText: /^Root \d$/ })).toHaveCount(3);
  });

  test('roots can be dragged, by their place on the picture, and snap into a double root', async ({ page }) => {
    await open(page, CASE);
    await drag(page, await at(page, view, [1, 0]), await at(page, view, [0.6, 0.9]));
    await expect(points(page).first()).toHaveAttribute('aria-pressed', 'true');
    expect(Number(await field(page, 'Real part').inputValue())).toBeCloseTo(0.6, 1);
    expect(Number(await field(page, 'Imaginary part').inputValue())).toBeCloseTo(0.9, 1);
    await expect(page.getByText('Your own function.')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Functions' }).locator('[aria-pressed="true"]')).toHaveCount(0);
    // Dropped a few pixels beside root 2, it lands exactly on it.
    const [x, y] = await at(page, view, preset('cubic').roots[1]!);
    await drag(page, await at(page, view, [0.6, 0.9]), [x + 4, y + 3]);
    await expect(field(page, 'Real part')).toHaveValue('-0.50');
    await expect(field(page, 'Imaginary part')).toHaveValue('0.87');
    await openSection(page, 'Values');
    await expect(page.locator('dl dt', { hasText: /^Root \d$/ })).toHaveCount(2);
    // The rest of the plane moves the view, not a root.
    await drag(page, await at(page, view, [1.2, -1]), await at(page, view, [0.8, -1]));
    await expect(field(page, 'Real part')).toHaveValue('-0.50');
    await page.mouse.move(...(await at(page, view, [0, 0])));
    await expect(hud(page, 'z')).toContainText('0.40 + 0.00i');
  });

  test('roots and poles can be added and removed', async ({ page }) => {
    await open(page, CASE);
    await page.getByRole('button', { name: 'Add pole' }).click();
    await expect(points(page)).toHaveText(['Root 1', 'Root 2', 'Root 3', 'Pole 1']);
    await setSlider(page, 'Real part', '0');
    await setSlider(page, 'Imaginary part', '0');
    await expect(page.locator('[data-explorer-frame]').getByRole('group', { name: 'Governing formula' }).locator('annotation')).toHaveText(String.raw`f(z) = \dfrac{z^3 - 1}{z}`);
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Add root' }).click();
    await expect(points(page)).toHaveCount(8);
    await expect(page.getByRole('button', { name: 'Add root' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Add pole' })).toBeDisabled();
    await points(page).nth(7).click();
    await page.getByRole('button', { name: 'Remove' }).click();
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Remove' }).click();
    await expect(points(page)).toHaveText(['Root 1']);
    await expect(page.getByRole('button', { name: 'Remove' })).toBeDisabled();
  });

  test('a click on the map opens that cubic, and the map marks it', async ({ page }) => {
    await open(page, CASE);
    await page.getByRole('button', { name: 'Halley', exact: true }).click();
    await page.getByRole('button', { name: 'All cubics', exact: true }).click();
    await expect(page.getByRole('img', { name: /^Basins of the cubic with roots −1, 1 and/ })).toBeVisible();
    const place = await at(page, nf.MAP_HOME, [2.5, 1.5]);
    await page.mouse.move(...place);
    await expect(hud(page, 'The middle finds')).toContainText('1');
    await page.mouse.click(...place);
    await expect(page.getByRole('button', { name: 'Basins', exact: true })).toHaveAttribute('aria-pressed', 'true');
    // The map is about plain steps of Newton's method, so that is what the cubic opens with.
    await expect(page.getByRole('button', { name: 'Newton', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(points(page).nth(2)).toHaveAttribute('aria-pressed', 'true');
    expect(Number(await field(page, 'Real part').inputValue())).toBeCloseTo(2.5, 1);
    expect(Number(await field(page, 'Imaginary part').inputValue())).toBeCloseTo(1.5, 1);
    await page.getByRole('button', { name: 'All cubics', exact: true }).click();
    await openSection(page, 'Values');
    await expect(readout(page, 'Current function')).toHaveText(/^c = 2\.\d\d \+ 1\.\d\di$/);
  });

  test('it grows step by step', async ({ page }) => {
    await open(page, CASE);
    await page.getByRole('button', { name: 'Restart the fractal' }).click();
    await expect(hud(page, 'After')).toContainText('0 steps');
    // Before the first step every point has the colour of the nearest root, here far inside another basin.
    await expectColour(page, view, [0.1, 0.4], nf.ROOT_COLOURS[1]!);
    await page.getByRole('button', { name: 'Step the fractal forward' }).click();
    await expect(hud(page, 'After')).toContainText('1 step');
    await page.getByLabel('Speed').selectOption({ label: '2×' });
    await page.getByRole('button', { name: 'Play' }).first().click();
    await expect(hud(page, 'Finds')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Play' }).first()).toBeVisible();
  });

  test('the keyboard moves, zooms, adds, removes and changes the view', async ({ page }) => {
    await open(page, CASE);
    const canvas = page.locator(MAIN);
    await canvas.focus();
    await page.keyboard.press('Escape'); // no path: the values are those of the middle of the picture
    await expect(hud(page, 'z')).toContainText('0.00 + 0.00i');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(hud(page, 'z')).toContainText('0.32 + 0.32i');
    await page.keyboard.press('a');
    await expect(points(page)).toHaveCount(4);
    await expect(field(page, 'Real part')).toHaveValue('0.32');
    await page.keyboard.press('x');
    await expect(points(page)).toHaveCount(3);
    await page.keyboard.press('m');
    await expect(page.getByRole('button', { name: 'Halley', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const before = (await pixels(page)).hash;
    await page.keyboard.press('+');
    await expect.poll(async () => (await pixels(page)).hash).not.toBe(before);
    await page.keyboard.press('v');
    await expect(canvas).toHaveAttribute('aria-label', /^The function in colours/);
    await page.keyboard.press('v');
    await expect(canvas).toHaveAttribute('aria-label', /^Map of all cubics/);
    await page.keyboard.press('Enter'); // the middle of the map: the third root at 0
    await expect(canvas).toHaveAttribute('aria-label', /^Basins of Newton’s method/);
    await expect(field(page, 'Imaginary part')).toHaveValue('0.00');
  });

  test('two fingers zoom, one finger drags a root', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await open(page, CASE);
    const cdp = await context.newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...fingers: [number, number][]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: fingers.map(([x, y], id) => ({ x, y, id })) });
    const from = await at(page, view, [1, 0]);
    const to = await at(page, view, [0.4, 0.5]);
    await touch('touchStart', from);
    for (let i = 1; i <= 6; i++) await touch('touchMove', [from[0] + ((to[0] - from[0]) * i) / 6, from[1] + ((to[1] - from[1]) * i) / 6]);
    await touch('touchEnd');
    // The root is where the finger left it; a tap beside it starts a path there.
    const formula = page.locator('[data-explorer-frame]').getByRole('group', { name: 'Governing formula' }).locator('annotation');
    await expect(formula).toHaveText('f(z) = (z - r_1)(z - r_2)(z - r_3)');
    await expectColour(page, view, [0.55, 0.62], nf.basinColour(nf.follow({ roots: [[0.4, 0.5], ...preset('cubic').roots.slice(1)], poles: [] }, nf.PLAIN, [0.55, 0.62], 60), 60, nf.halfLight(nf.PLAIN, 60)));
    // Fingers twice as far apart show half as much of the plane, around the point between them.
    const [x, y] = await at(page, view, [0, -1]);
    await touch('touchStart', [x - 30, y], [x + 30, y]);
    for (let i = 1; i <= 6; i++) await touch('touchMove', [x - 30 - 5 * i, y], [x + 30 + 5 * i, y]);
    await touch('touchEnd');
    const half: View = { cx: 0, cy: -0.5, r: view.r / 2 };
    await touch('touchStart', await at(page, half, [0.4, -0.9]));
    await touch('touchEnd');
    await expect(hud(page, 'z')).toContainText(/0\.(39|40|41)\d* − 0\.(89|90|91)\d*i/);
    await context.close();
  });

  test('a link carries the function, the method, the path and the view', async ({ page }) => {
    const linkOf = async (p: Page) => {
      await p.locator('[data-share-button]').first().click();
      const link = await p.getByRole('dialog', { name: 'Share this view' }).locator('[data-share-link]').inputValue();
      await p.keyboard.press('Escape');
      return new URL(link).search;
    };
    const visit = async (search: string) => {
      const other = await page.context().newPage();
      await other.setViewportSize({ width: 1280, height: 1800 });
      await open(other, CASE, search);
      return other;
    };
    await open(page, CASE);
    await page.getByRole('button', { name: 'Add pole' }).click();
    await setSlider(page, 'Real part', '-0.25');
    await setSlider(page, 'Step factor', '1.25');
    await page.mouse.click(...(await at(page, view, [1, 0.8])));
    await page.locator(MAIN).focus();
    await page.keyboard.press('+');
    const other = await visit(await linkOf(page));
    await expect(points(other)).toHaveText(['Root 1', 'Root 2', 'Root 3', 'Pole 1']);
    await points(other).nth(3).click();
    await expect(field(other, 'Real part')).toHaveValue('-0.25');
    await expect(field(other, 'Step factor')).toHaveValue('1.25');
    await expect(hud(other, 'z')).toContainText('1.000 + 0.800i');
    await other.locator(MAIN).focus();
    await other.keyboard.press('Escape');
    await other.mouse.move(...(await at(other, { ...view, r: view.r / 2 }, [0.4, 0.2])));
    await expect(hud(other, 'z')).toContainText('0.400 + 0.200i');
    // The map, zoomed in beside its places.
    await page.getByRole('button', { name: 'All cubics', exact: true }).click();
    await page.getByRole('button', { name: 'Mandelbrot set', exact: true }).click();
    await page.locator(MAIN).focus();
    await page.keyboard.press('ArrowUp');
    const map = await visit(await linkOf(page));
    await expect(map.getByRole('button', { name: 'All cubics', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(hud(map, 'c')).toContainText('4.546i');
    // Back from the map, the plane shows all points of the linked function.
    const far = await visit('?explore=newton-fractals&view=cubics&roots=5_0_6_0_5_1');
    await far.getByRole('button', { name: 'Basins', exact: true }).click();
    await far.mouse.move(...(await at(far, nf.fit({ roots: [[5, 0], [6, 0], [5, 1]], poles: [] }), [5, 0.5])));
    await expect(hud(far, 'z')).toContainText('5.00 + 0.50i');
  });
});
