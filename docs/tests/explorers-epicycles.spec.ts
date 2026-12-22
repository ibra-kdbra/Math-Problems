/**
 * The Fourier epicycle explorer: its mathematics against curves with a known series and against values printed by
 * the C++ project it mirrors (no browser), then the explorer on its page: drawing, the number of circles, the
 * keyboard, and a drawing carried by a share link.
 */
import { expect, test, type Page } from '@playwright/test';
import * as four from '../src/islands/explorers/fourier-epicycles/fourier';
import { SHAPES } from '../src/islands/explorers/fourier-epicycles/shapes';
import { planeView } from '../src/islands/explorers/fourier-epicycles/scene';
import { mulberry32 } from '../src/islands/explorers/_dynamics/rng';
import { field, hud, MAIN, open, openSection, pixels, readout, setSlider, workbenchTests } from './workbench';

const CASE = {
  id: 'fourier-epicycles',
  path: '/signal-processing/fourier-epicycles/',
  title: 'Fourier epicycle explorer',
  summary: 'Draw any closed shape',
  picture: /outline of a cat, partly drawn in orange by a chain of blue circles/,
};

const samplesOf = (id: string) => four.resample(four.normalise(SHAPES.find((s) => s.id === id)!.points()))!;

test.describe('epicycles: the mathematics', () => {
  test('the fast transform equals the plain sum, and its inverse undoes it', () => {
    const random = mulberry32(3);
    for (const n of [1, 2, 8, 64, 256]) {
      const x = Float64Array.from({ length: n }, () => random() - 0.5);
      const y = Float64Array.from({ length: n }, () => random() - 0.5);
      const re = x.slice();
      const im = y.slice();
      four.fft(re, im);
      let worst = 0;
      for (let k = 0; k < n; k++) {
        let a = 0;
        let b = 0;
        for (let i = 0; i < n; i++) {
          const w = (-2 * Math.PI * ((i * k) % n)) / n;
          a += x[i]! * Math.cos(w) - y[i]! * Math.sin(w);
          b += x[i]! * Math.sin(w) + y[i]! * Math.cos(w);
        }
        worst = Math.max(worst, Math.hypot(a - re[k]!, b - im[k]!));
      }
      four.fft(re, im, true);
      for (let i = 0; i < n; i++) worst = Math.max(worst, Math.hypot(re[i]! / n - x[i]!, im[i]! / n - y[i]!));
      expect(worst).toBeLessThan(1e-11);
    }
    expect(() => four.fft(new Float64Array(12), new Float64Array(12))).toThrow('power of two');
  });

  test('a square has only the circles 1, -3, 5, -7, ... with radius 8√2 / (πk)²', () => {
    const s = four.analyse(samplesOf('square'));
    expect(s.terms.slice(0, 6).map((t) => t.turns)).toEqual([1, -3, 5, -7, 9, -11]);
    for (const t of s.terms.slice(0, 6)) expect(t.radius).toBeCloseTo((8 * Math.SQRT2) / (Math.PI * t.turns) ** 2, 4);
    const others = s.terms.filter((t) => (((t.turns - 1) % 4) + 4) % 4 !== 0);
    expect(Math.max(...others.map((t) => t.radius))).toBeLessThan(1e-12);
  });

  test('every shape has the circles that the C++ program prints', () => {
    // fourier-epicycles --shape NAME --circles 3 --report; the last number is the error with 20 circles
    const printed: Record<string, [[number, number], [number, number], [number, number], number]> = {
      square: [[1, 1.14632193], [-3, 0.1273723], [5, 0.04585633], 0.001876],
      star: [[1, 0.73755892], [-4, 0.16562282], [6, 0.07361033], 0.001596],
      heart: [[-1, 0.82249271], [2, 0.11135269], [-3, 0.10051084], 0.00855],
      flower: [[1, 0.71228943], [-5, 0.14111709], [7, 0.13028592], 0.00099],
      infinity: [[1, 0.44108384], [-1, 0.44108384], [2, 0.17513032], 0.000005],
      pi: [[-1, 0.62227947], [-2, 0.41119288], [3, 0.2621888], 0.033658],
      bolt: [[1, 0.55515995], [-1, 0.23894143], [-3, 0.12192965], 0.012051],
      cat: [[-1, 0.72583657], [1, 0.2672763], [-2, 0.24660948], 0.025724],
    };
    expect(SHAPES.map((s) => s.id).sort()).toEqual(Object.keys(printed).sort());
    for (const [id, [a, b, c, error]] of Object.entries(printed)) {
      const s = four.analyse(samplesOf(id));
      [a, b, c].forEach(([turns, radius], i) => {
        expect(s.terms[i]!.turns, `${id} ${i}`).toBe(turns);
        expect(s.terms[i]!.radius, `${id} ${i}`).toBeCloseTo(radius, 7);
      });
      expect(s.left[20]!, id).toBeCloseTo(error, 5);
    }
  });

  test('Parseval: the error from the radii is the measured one, and all circles give the curve back', () => {
    for (const { id } of SHAPES) {
      const samples = samplesOf(id);
      const s = four.analyse(samples);
      for (const circles of [1, 5, 40, 1023]) {
        const drawn = four.synthesise(s, circles);
        const rms = Math.sqrt(samples.reduce((sum, p, i) => sum + (p.x - drawn[i]!.x) ** 2 + (p.y - drawn[i]!.y) ** 2, 0) / samples.length);
        expect(rms).toBeCloseTo(s.left[circles]!, 11);
        const pen = four.arms(s, circles, 0.25).at(-1)!;
        expect(Math.hypot(pen.x - drawn[256]!.x, pen.y - drawn[256]!.y)).toBeLessThan(1e-11);
      }
      const n = four.circlesFor(s, 0.01);
      expect(s.left[n]!).toBeLessThanOrEqual(0.01);
      expect(s.left[n - 1]!).toBeGreaterThan(0.01);
    }
  });

  test('a drawing survives the trip through a link, and bad text is refused', () => {
    const samples = samplesOf('heart');
    const text = four.encodeCurve(samples);
    expect(text).toMatch(/^[\w-]{384}$/);
    const back = four.resample(four.decodeCurve(text)!)!;
    expect(Math.max(...samples.map((p, i) => Math.hypot(p.x - back[i]!.x, p.y - back[i]!.y)))).toBeLessThan(0.02);
    for (const bad of ['', 'AAAA', text.slice(1), `${text}A`, text.replace(/^./, '%'), 'A'.repeat(384)]) expect(four.decodeCurve(bad)).toBeNull();
    expect(four.resample([{ x: 1, y: 1 }, { x: 1, y: 1 }])).toBeNull();
  });
});

workbenchTests(CASE);

/** Draws a closed triangle on the stage with the mouse. */
async function drawTriangle(page: Page) {
  const box = (await page.locator(MAIN).boundingBox())!;
  const v = planeView(box.width, box.height);
  const at = (x: number, y: number): [number, number] => [box.x + v.cx + v.unit * x, box.y + v.cy - v.unit * y];
  await page.mouse.move(...at(-0.8, -0.6));
  await page.mouse.down();
  await page.mouse.move(...at(0.8, -0.6), { steps: 12 });
  await page.mouse.move(...at(0, 0.8), { steps: 12 });
  await page.mouse.up();
}

test.describe('epicycles: the explorer', () => {
  test.use({ viewport: { width: 1280, height: 1800 }, reducedMotion: 'reduce' });

  test('more circles leave less error, by slider and keyboard', async ({ page }) => {
    await open(page, CASE);
    await expect(hud(page, 'Circles')).toContainText('40');
    await setSlider(page, 'Number of circles', '32');
    await expect(hud(page, 'Typical error')).toContainText(/0\.9\d/); // the hint: 32 circles, 1%
    await page.locator(MAIN).focus();
    await page.keyboard.press('ArrowDown');
    await expect(field(page, 'Number of circles')).toHaveValue('31');
    await expect(hud(page, 'Typical error')).toContainText(/1\.0\d/);
    await page.keyboard.press('PageUp');
    await expect(field(page, 'Number of circles')).toHaveValue('62');
    await setSlider(page, 'Number of circles', '1');
    await page.locator(MAIN).focus();
    await page.keyboard.press('ArrowDown');
    await expect(field(page, 'Number of circles')).toHaveValue('1');
  });

  test('the shapes, and the counts for 5% and 1%', async ({ page }) => {
    await open(page, CASE);
    await openSection(page, 'Values');
    await page.getByRole('button', { name: 'Star', exact: true }).click();
    await expect(readout(page, 'For 5% error')).toHaveText('3');
    await expect(readout(page, 'For 1% error')).toHaveText('6');
    await page.getByRole('button', { name: 'Pi', exact: true }).click();
    await expect(readout(page, 'For 1% error')).toHaveText('42');
    await expect(page.getByRole('img', { name: /Bar chart of the radii.*The largest turns -1 times/ })).toBeVisible();
  });

  test('drawing a shape replaces the curve, and the link carries it to another page', async ({ page }) => {
    await open(page, CASE);
    const before = (await pixels(page)).hash;
    await drawTriangle(page);
    await expect(page.getByText('This is your drawing.')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Shapes' }).locator('[aria-pressed="true"]')).toHaveCount(0);
    expect((await pixels(page)).hash).not.toBe(before);
    const label = await page.locator(MAIN).getAttribute('aria-label');
    expect(label).toContain('draw your drawing');

    await page.locator('[data-share-button]').first().click();
    const link = await page.getByRole('dialog', { name: 'Share this view' }).locator('[data-share-link]').inputValue();
    expect(new URL(link).searchParams.get('drawing')).toMatch(/^[\w-]{384}$/);
    const other = await page.context().newPage();
    await other.setViewportSize({ width: 1280, height: 1800 });
    const url = new URL(link);
    await open(other, CASE, url.search);
    await expect(other.getByText('This is your drawing.')).toBeVisible();
    // A triangle: its three corners make 40 circles more than enough.
    await openSection(other, 'Values');
    expect(Number(await readout(other, 'For 1% error').textContent())).toBeLessThan(15);
  });

  test('a click without a drawing changes nothing but says what to do', async ({ page }) => {
    await open(page, CASE);
    await page.locator(MAIN).click({ position: { x: 300, y: 300 } });
    await expect(page.getByText('Hold and draw a larger shape')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cat', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('the switches change the picture, and stepping moves the pen', async ({ page }) => {
    await open(page, CASE);
    await openSection(page, 'Show');
    for (const name of ['Follow the pen, 7 times closer', 'Circles', 'Original curve']) {
      const before = (await pixels(page)).hash;
      await page.getByRole('switch', { name, exact: true }).click();
      await expect.poll(async () => (await pixels(page)).hash).not.toBe(before);
    }
    const before = (await pixels(page)).hash;
    await page.getByRole('button', { name: 'Step the drawing forward' }).click();
    await expect.poll(async () => (await pixels(page)).hash).not.toBe(before);
  });
});
