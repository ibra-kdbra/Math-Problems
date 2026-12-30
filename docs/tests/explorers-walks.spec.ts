/**
 * The random walks explorer: its mathematics against values printed by the C++ project it mirrors and against what is
 * known exactly (no browser), then the explorer on its page: the three views, dragging, the keyboard and share links.
 */
import { expect, test, type Page } from '@playwright/test';
import { fanLayout, sizeAt } from '../src/islands/explorers/random-walks/scene';
import * as rw from '../src/islands/explorers/random-walks/walks';
import { field, hud, MAIN, open, openSection, pixels, readout, setSlider, workbenchTests } from './workbench';

const CASE = {
  id: 'random-walks',
  path: '/probability/random-walks/',
  title: 'Random walks explorer',
  summary: 'balls fall into a bell curve',
  picture: /A cloud of random walkers around their common start/,
};

test.describe('random walks: the mathematics', () => {
  test('the same seed gives the same numbers, walkers and balls as in the C++ program', () => {
    const random = new rw.Random(1);
    expect(Array.from({ length: 5 }, () => random.bits())).toEqual([3187778163, 3899520863, 270678034, 2950105546, 3415064141]);
    // 500 walkers after 200 steps with seed 7: the place of the fourth, the distance, the share in the circle and back home, and the circle.
    const walkers: Record<rw.StepId, number[]> = {
      square: [-1, -19, 14.45627891, 0.494, 0.636, 11.77410023],
      any: [5.395074104, -7.514572584, 14.33243113, 0.5, 0, 11.77410023],
      forward: [4, 0, 20.38352276, 0.476, 0.394, 16.6198421],
      levy: [-12.33539325, -17.51104681, 424.3425729, 0.542, 0, 70.8814739],
    };
    expect(rw.STEPS.map((s) => s.id)).toEqual(Object.keys(walkers));
    for (const { id } of rw.STEPS) {
      const crowd = new rw.Crowd(id, 500, 7);
      for (let i = 0; i < 200; i++) crowd.step();
      const circle = rw.halfRadius(id, 200);
      [crowd.x[3]!, crowd.y[3]!, crowd.spread(), crowd.within(circle), crowd.beenBack(), circle].forEach((v, i) => expect(v, `${id} ${i}`).toBeCloseTo(walkers[id][i]!, 6));
    }
    const board = new rw.Board(9, 0.3, 5);
    board.drop(5000);
    expect([...board.bins]).toEqual([226, 784, 1396, 1222, 869, 378, 105, 16, 4, 0]);
    expect(board.mean()).toBeCloseTo(2.6764, 9);
    expect(board.deviation()).toBeCloseTo(1.394590635, 9);
  });

  test('averages and their bars are those of the C++ program', () => {
    expect(rw.SIZES).toHaveLength(102);
    expect(rw.SIZES.slice(28, 34)).toEqual([29, 30, 32, 34, 36, 38]);
    expect([rw.checkpointOf(1), rw.SIZES[rw.checkpointOf(99)], rw.SIZES[rw.checkpointOf(100)], rw.SIZES[rw.checkpointOf(5000)]]).toEqual([0, 96, 100, 1000]);
    // Averages of 30, seed 3: of the first person, the middle and the top 2.5%, the share in the expected range; then the bars: start, number, highest.
    const printed: Record<rw.SourceId, number[]> = {
      die: [4, 3.5, 4.1, 0.95425, 0.3833333333, 46, 1.245],
      waiting: [0.8295426097, 0.9860881093, 1.384218905, 0.94825, 0, 50, 2.16875],
      humps: [3.070162078, 2.512880001, 3.224682438, 0.9515, -0.6, 51, 1.054166667],
      lottery: [3.333333333, 0, 6.666666667, 0.9605, -1.666666667, 4, 0.22245],
      cauchy: [2.866031328, 0.006089934508, 12.63884725, 0.95375, -15, 50, 0.2991666667],
    };
    expect(rw.SOURCES.map((s) => s.id)).toEqual(Object.keys(printed));
    for (const s of rw.SOURCES) {
      const all = new rw.Averages(s, 3);
      const k = rw.checkpointOf(30);
      const b = rw.bars(all.sorted[k]!, s, 30, s.low, s.high, 50);
      const found = [all.ways[0]![k]!, all.quantile(k, 0.5), all.quantile(k, 0.975), all.within(k, rw.expectedReach(s, 30)), b.first, b.density.length, Math.max(...b.density)];
      found.forEach((v, i) => expect(v, `${s.id} ${i}`).toBeCloseTo(printed[s.id][i]!, 7));
    }
  });

  test('what is known exactly: distances, the way home, the board', () => {
    // Every walk of six steps on the grid, straight back or not.
    const every = (forward: boolean) => {
      const at = [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ] as const;
      let [sum, walks, home] = [0, 0, 0];
      const go = (left: number, x: number, y: number, h: number, back: boolean) => {
        if (left === 0) {
          walks++;
          sum += x * x + y * y;
          if (back) home++;
          return;
        }
        at.forEach(([dx, dy], k) => (forward && h >= 0 && k === (h + 2) % 4 ? undefined : go(left - 1, x + dx, y + dy, k, back || (x + dx === 0 && y + dy === 0))));
      };
      go(6, 0, 0, -1, false);
      return { square: sum / walks, home: home / walks };
    };
    expect(rw.meanSquare('square', 6)).toBeCloseTo(every(false).square, 10);
    expect(rw.meanSquare('forward', 6)).toBeCloseTo(every(true).square, 10);
    expect(rw.chanceHome(6)[3]).toBeCloseTo(every(false).home, 12);
    const home = rw.chanceHome(10_000);
    expect(home[50]).toBeCloseTo(0.583222193371, 11);
    expect(home[5000]).toBeCloseTo(0.738699859223, 11);
    expect(rw.binomial(4, 0.5).map((p) => Math.round(p * 16 * 1e9) / 1e9)).toEqual([1, 4, 6, 4, 1]);
    expect(rw.binomial(3, 0)).toEqual([1, 0, 0, 0]);
    expect(rw.binomial(3, 1)).toEqual([0, 0, 0, 1]);
    expect(rw.binomial(60, 0.02)[5]).toBeCloseTo(0.00575303523124, 13);
    // Balls on their way are not lost: all that were let go are in the bins or still falling.
    const balls = new rw.Balls(12, 0.5, 1);
    balls.release(500);
    expect(balls.board.balls + balls.falling.length).toBe(500);
    for (let i = 0; i < 200; i++) balls.fall(0.02);
    expect([balls.board.balls, balls.falling.length]).toEqual([500, 0]);
  });

  test('a walk ends, its record grows like the square root, and the chart knows its scale', () => {
    const walk = new rw.Walk('square', 40, 2);
    walk.step(3000);
    expect([walk.crowd.steps, walk.finished]).toEqual([3000, false]);
    walk.step(20_000);
    expect([walk.crowd.steps, walk.finished]).toEqual([rw.MOST_STEPS, true]);
    expect(walk.ways).toHaveLength(rw.FOLLOWED);
    expect(walk.ways[0]).toHaveLength(2 * (rw.MOST_STEPS + 1));
    expect(walk.record[0]!.steps).toBe(1);
    expect(walk.record.at(-1)!.steps).toBe(rw.MOST_STEPS);
    expect(new rw.Walk('levy', 3, 1).ways).toHaveLength(3);
    const { left, right } = fanLayout(600, 450);
    expect([sizeAt(600, 450, 0), sizeAt(600, 450, left), sizeAt(600, 450, (left + right) / 2), sizeAt(600, 450, 599)]).toEqual([1, 1, 32, 1000]);
  });
});

workbenchTests(CASE);

const view = (page: Page, name: string) => page.getByRole('group', { name: 'View' }).getByRole('button', { name, exact: true }).click();

test.describe('random walks: the explorer', () => {
  test.use({ viewport: { width: 1280, height: 1800 }, reducedMotion: 'reduce' });

  test('walkers: the distance follows the kind of step', async ({ page }) => {
    await open(page, CASE);
    await expect(hud(page, 'Steps')).toContainText('1,000');
    await expect(hud(page, 'Distance (rms)')).toContainText('31.5');
    await expect(hud(page, 'Expected')).toContainText('31.6');
    await openSection(page, 'Values');
    await expect(readout(page, 'Been back home')).toHaveText('67.0%');
    await expect(page.getByText('67.8% expected')).toBeVisible();
    await page.getByRole('button', { name: 'Step the walk forward' }).click();
    await expect(hud(page, 'Steps')).toContainText('1,001');
    await page.getByRole('button', { name: 'Never back', exact: true }).click();
    await expect(hud(page, 'Expected')).toContainText('44.7');
    await expect(page.locator('dt', { hasText: 'Been back home' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Lévy flight', exact: true }).click();
    await expect(hud(page, 'Expected')).toContainText('no limit');
    // A small crowd, and other random numbers.
    await setSlider(page, 'Walkers', '20');
    const before = await hud(page, 'Distance (rms)').textContent();
    await page.getByRole('button', { name: 'Restart the walk' }).click();
    await expect(hud(page, 'Distance (rms)')).not.toHaveText(before!);
  });

  test('board: balls add up, and the expected values follow rows and chance', async ({ page }) => {
    await open(page, CASE);
    await view(page, 'Board');
    await expect(hud(page, 'Balls')).toContainText('1,000');
    await page.getByRole('button', { name: 'Step the board forward' }).click();
    await expect(hud(page, 'Balls')).toContainText('1,001');
    await openSection(page, 'Values');
    await expect(readout(page, 'Expected average')).toHaveText('6.00');
    await page.getByRole('button', { name: 'Rare', exact: true }).click();
    await expect(field(page, 'Rows of pegs')).toHaveValue('50');
    await expect(readout(page, 'Expected average')).toHaveText('1.00');
    await expect(readout(page, 'Expected deviation')).toHaveText('0.99');
    await setSlider(page, 'Rows of pegs', '20');
    await expect(page.getByText('Your own board.')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Boards' }).locator('[aria-pressed="true"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(async () => Number((await hud(page, 'Balls').textContent())!.replace(/\D/g, ''))).toBeGreaterThan(1100);
  });

  test('averages: drag to choose how many, play to the end, and one kind that never settles', async ({ page }) => {
    await open(page, CASE);
    await view(page, 'Averages');
    await expect(hud(page, 'Numbers each')).toContainText('30');
    await expect(hud(page, '95% expected')).toContainText('1 ± 0.358');
    await expect(hud(page, 'There now')).toContainText('95.4%');
    const box = (await page.locator(MAIN).boundingBox())!;
    const { left, right } = fanLayout(box.width, box.height);
    await page.mouse.move(box.x + left + (right - left) / 3, box.y + box.height / 2);
    await page.mouse.down();
    await expect(hud(page, 'Numbers each')).toContainText('10');
    await page.mouse.move(box.x + left + (2 * (right - left)) / 3, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect(hud(page, 'Numbers each')).toContainText('100');
    await expect(hud(page, '95% expected')).toContainText('1 ± 0.196');
    const wide = (await pixels(page)).hash;
    await page.getByRole('switch', { name: 'Zoom in', exact: true }).click();
    await expect.poll(async () => (await pixels(page)).hash).not.toBe(wide);
    await page.getByLabel('Speed', { exact: true }).selectOption({ label: '4×' });
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(hud(page, 'Numbers each')).toContainText('1,000');
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'No average', exact: true }).click();
    await expect(hud(page, '95% expected')).toContainText('0 ± 12.7');
    await expect(hud(page, 'There now')).toContainText(/9[45]\.\d%/);
    await expect(page.getByText('Taking more of them does not help.')).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Zoom in', exact: true })).toHaveCount(0);
  });

  test('the keyboard changes the view, the kind and the numbers', async ({ page }) => {
    await open(page, CASE);
    const canvas = page.locator(MAIN);
    await canvas.focus();
    await page.keyboard.press('ArrowRight');
    await expect(field(page, 'Walkers')).toHaveValue('6000');
    await page.keyboard.press('2');
    await expect(page.getByRole('button', { name: 'Any direction', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('v');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp');
    await expect(canvas).toHaveAttribute('aria-label', /13 rows of pegs and a chance of 0\.45 to go right/);
    await page.keyboard.press('v');
    await page.keyboard.press('1');
    await page.keyboard.press('ArrowRight');
    await expect(canvas).toHaveAttribute('aria-label', /averages of 32 are spread\. Die\./);
    await page.keyboard.press('v');
    await expect(canvas).toHaveAttribute('aria-label', /^6,000 random walkers/);
    await page.keyboard.press(' ');
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  });

  test('a link carries the view, the board and the run of chance', async ({ page }) => {
    await open(page, CASE);
    await view(page, 'Board');
    await setSlider(page, 'Rows of pegs', '17');
    await setSlider(page, 'Chance to go right', '0.35');
    await page.getByRole('button', { name: 'Restart the board' }).click();
    const average = (await hud(page, 'Average bin').textContent())!;
    await page.locator('[data-share-button]').first().click();
    const link = await page.getByRole('dialog', { name: 'Share this view' }).locator('[data-share-link]').inputValue();
    const other = await page.context().newPage();
    await other.setViewportSize({ width: 1280, height: 1800 });
    await open(other, CASE, new URL(link).search);
    await expect(field(other, 'Rows of pegs')).toHaveValue('17');
    await expect(field(other, 'Chance to go right')).toHaveValue('0.35');
    await expect(hud(other, 'Average bin')).toHaveText(average);
  });
});
