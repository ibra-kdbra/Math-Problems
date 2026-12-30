/**
 * The prime patterns explorer: its mathematics against values printed by the C++ project it mirrors and against slower
 * ways to the same answer (no browser), then the explorer on its page: the three views, pointer, keyboard and links.
 */
import { expect, test, type Page } from '@playwright/test';
import * as pp from '../src/islands/explorers/prime-patterns/primes';
import { Frame, ramp, xAt } from '../src/islands/explorers/prime-patterns/scene';
import { field, hud, MAIN, open, openSection, pixels, readout, setSlider, workbenchTests } from './workbench';

const CASE = {
  id: 'prime-patterns',
  path: '/number-theory/prime-patterns/',
  title: 'Prime patterns explorer',
  summary: 'walk across a star of primes',
  picture: /Whole numbers in a spiral around 41/,
};

test.describe('prime patterns: the mathematics', () => {
  test('sieves, divisors and squares modulo a prime', () => {
    const divisors = (n: number) => Array.from({ length: n }, (_, i) => i + 1).filter((d) => n % d === 0).length;
    expect(pp.primesUpTo(49)).toEqual([2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47]);
    expect([...pp.divisorsIn(0, 200)]).toEqual(Array.from({ length: 200 }, (_, n) => divisors(n)));
    expect([...pp.divisorsIn(99_900, 200)]).toEqual(Array.from({ length: 200 }, (_, i) => divisors(99_900 + i)));
    for (const p of [3, 7, 13, 101]) {
      const squares = new Set(Array.from({ length: p - 1 }, (_, x) => (x + 1) ** 2 % p));
      for (let n = -120; n <= 120; n++) {
        const rest = ((n % p) + p) % p;
        expect(pp.legendre(n, p), `${n} modulo ${p}`).toBe(rest === 0 ? 0 : squares.has(rest) ? 1 : -1);
      }
    }
  });

  test('the spiral: cells, half diagonals, their polynomials and the predictions', () => {
    // Wound up step by step: right 1, up 1, left 2, down 2, right 3 and so on.
    const at = { x: 0, y: 0 };
    let index = 0;
    let wrong = 0;
    for (let length = 1, turn = 0; length < 40; turn++, length += turn % 2 === 0 ? 1 : 0)
      for (let i = 0; i < length; i++) {
        at.x += [1, 0, -1, 0][turn % 4]!;
        at.y += [0, 1, 0, -1][turn % 4]!;
        index++;
        const cell = pp.cellOf(index);
        if (pp.indexOf(at.x, at.y) !== index || cell.x !== at.x || cell.y !== at.y) wrong++;
      }
    expect(wrong).toBe(0);
    for (let y = -12; y <= 12; y++)
      for (let x = -12; x <= 12; x++)
        for (const rising of [true, false]) {
          const ring = Math.max(Math.abs(x), Math.abs(y));
          if (ring === 0) continue;
          const arm = pp.armThrough({ x, y }, rising);
          expect(pp.cellOfArm(arm, ring)).toEqual({ x, y });
          expect(pp.firstRing(arm)).toBeLessThanOrEqual(ring);
          const { plusJ, odd, c } = pp.polynomialOf(arm, 41);
          const values = Array.from({ length: 14 }, (_, k) => 2 * k + Number(odd)).map((j) => j * j + (plusJ ? j : 0) + c);
          expect(values).toContain(41 + pp.indexOf(x, y));
        }
    // For each start: the primes, the sum of all numbers of divisors, the predicted and the counted primes on the ten best lines, and one more line.
    const printed = [
      [0, 14752, 1952546, 894.540915, 890, 42, 16.990045, 2.28331354],
      [1, 14752, 1952549, 900.067804, 905, 0, 16.9899252, 0],
      [41, 14745, 1952895, 985.038575, 973, 0, 16.9851596, 0],
      [1000000, 11587, 2419428, 618.238398, 621, 10, 12.7586886, 0.667300189],
    ];
    for (const [start, primes, divisors, expected, counted, onLine, usual, luck] of printed) {
      const spiral = new pp.Spiral(start!, 200);
      const best = spiral.arms().slice(0, 10);
      const line = spiral.tally(pp.armThrough({ x: 30, y: 17 }, false), pp.primesUpTo(400));
      expect([spiral.primes, spiral.divisors.reduce((a, b) => a + b, 0), best.reduce((n, t) => n + t.primes, 0), line.primes], `from ${start}`).toEqual([primes, divisors, counted, onLine]);
      expect(best.reduce((n, t) => n + t.expected, 0)).toBeCloseTo(expected!, 5);
      expect(line.usual).toBeCloseTo(usual!, 6);
      expect(line.luck).toBeCloseTo(luck!, 7);
    }
    const all = new pp.Spiral(1, 200).arms();
    expect([all.length, Math.min(...all.map((t) => t.numbers))]).toEqual([1604, 100]);
    expect(pp.luckOf({ plusJ: true, odd: false, c: 41 }, pp.primesUpTo(200_000))).toBeCloseTo(6.64, 1);
    expect(pp.luckOf({ plusJ: false, odd: true, c: -4 }, [3, 5])).toBe(0); // (j - 2)(j + 2)
  });

  test('walks over the primes in the plane, and factors', () => {
    // Jump, reach, primes, reached, the farthest and all jumps, as the C++ program has them.
    const printed: [pp.LatticeId, number, number, number, number, pp.Whole, number][] = [
      ['gauss', 1, 110, 5760, 12, [2, 1], 1],
      ['gauss', 2, 110, 5760, 100, [11, 4], 10],
      ['gauss', 4, 110, 5760, 720, [42, 17], 33],
      ['gauss', 8, 110, 5760, 2996, [84, 41], 55],
      ['gauss', 10, 1040, 337556, 249508, [976, 311], 535],
      ['eisenstein', 1, 110, 8700, 48, [5, 2], 3],
      ['eisenstein', 3, 110, 8700, 1410, [52, 7], 38],
      ['eisenstein', 4, 110, 8700, 4200, [92, 9], 63],
      ['eisenstein', 7, 560, 162540, 115986, [535, 49], 445],
    ];
    for (const [kind, jump, reach, primes, reached, farthest, steps] of printed) {
      const walk = new pp.Walk(kind, jump, reach);
      expect([walk.primes, walk.order.length, walk.farthest, walk.steps], `${kind} ${jump}`).toEqual([primes, reached, farthest, steps]);
      expect(walk.jumps[walk.order[reached - 1]!]).toBe(steps);
      // The primes are in the order of their jumps, and each stage counts those that are reached so far.
      const middle = Math.floor(steps / 2);
      const until = walk.reachedWith[middle]!;
      expect([walk.jumps[walk.order[until - 1]!], walk.jumps[walk.order[until]!]]).toEqual([middle, middle + 1]);
    }
    for (const kind of ['gauss', 'eisenstein'] as const) {
      const numbers = new pp.Numbers(kind);
      const walk = new pp.Walk(kind, 1, 40);
      for (let b = -12; b <= 12; b++)
        for (let a = -12; a <= 12; a++) {
          if (a === 0 && b === 0) continue;
          const { unit, primes } = numbers.factors([a, b]);
          const product = primes.reduce((all, q) => Array.from({ length: q.power }).reduce<pp.Whole>((p) => numbers.times(p, q.prime), all), unit);
          expect(product.map((v) => v + 0), `${kind} ${a} ${b}`).toEqual([a, b]);
          expect(numbers.norm(unit)).toBe(1);
          expect(primes.every((q) => walk.jumpsTo(q.prime) !== pp.NOTHING)).toBe(true);
          expect(primes.length === 1 && primes[0]!.power === 1).toBe(walk.jumpsTo([a, b]) !== pp.NOTHING);
          expect(numbers.nearest(numbers.x([a, b]) - 0.3, numbers.y([a, b]) + 0.3)).toEqual([a, b]);
        }
    }
    const [gauss, eisenstein] = [new pp.Numbers('gauss'), new pp.Numbers('eisenstein')];
    expect(gauss.factorsText(gauss.factors([7, 4]))).toBe('i · (2 − i) · (3 − 2i)');
    expect(gauss.factorsText(gauss.factors([-60, 0]))).toBe('(1 + i)⁴ · 3 · (2 + i) · (2 − i)');
    expect(eisenstein.factorsText(eisenstein.factors([12, 34]))).toBe('ω · 2 · (11 − 6ω)');
    expect([gauss.factorsText(gauss.factors([1, 0])), gauss.text(gauss.turnedFirst([0, 3])), eisenstein.text(eisenstein.turnedFirst([3, 3]))]).toEqual(['1', '3', '3']);
    expect([gauss.text([0, -1]), gauss.text([-3, 0]), eisenstein.text([-2, -5])]).toEqual(['−i', '−3', '−2 − 5ω']);
  });

  test('zeros, integrals and the rebuilt staircase', () => {
    const zeros = new pp.Zeros();
    // Known to many digits; the later ones are asked for first.
    expect(zeros.at(99)).toBeCloseTo(236.524229665816, 10);
    expect([zeros.at(0), zeros.at(1), zeros.at(299)].map((z) => z.toFixed(10))).toEqual(['14.1347251417', '21.0220396388', '541.8474371212']);
    expect(pp.zetaReal(2)).toBeCloseTo(Math.PI ** 2 / 6, 14);
    expect(pp.logIntegral(2)).toBeCloseTo(1.0451637801174928, 12);
    expect(Array.from({ length: 30 }, (_, i) => pp.moebius(i + 1))).toEqual([1, -1, -1, 0, -1, 1, -1, 0, 0, 1, -1, 0, -1, 1, 1, 0, -1, 0, -1, 0, 1, 1, -1, 0, 0, 1, 0, 0, -1, -1]);
    expect(Math.abs(pp.theta(17.8455995405))).toBeLessThan(1e-9); // the first Gram point
    // Values of E1(z) and of the real part of Ei(x + i y), on both sides of the places where the number of terms changes.
    const rest = [[0.3, 0.9056766516758468], [0.9, 0.26018393932599965], [1.1, 0.18599090453604017], [3, 0.013048381094197039], [7.9, 4.210399713154199e-5], [8.1, 3.369951045538392e-5], [30, 3.021552010688813e-15]];
    for (const [z, value] of rest) expect(pp.exponentialRest(z!) / value!, `E1(${z})`).toBeCloseTo(1, 12);
    const integral = [[0.4, 6, -0.08813244855339358], [0.4, 11.9, -0.0815600878908359], [0.4, 12.1, -0.06019623518961639], [0.4, 29.9, -0.04979840562835296], [0.4, 30.1, -0.048137426407196045], [2, 80, -0.09189747517270534]];
    for (const [x, y, value] of integral) expect(pp.exponentialIntegral(x!, y!) / value!, `Ei(${x} + ${y}i)`).toBeCloseTo(1, 12);
    // For each range: off without waves; with 30 zeros: off, one value, one place of the last wave; off with 100.
    const printed = [
      [30, 0.297924246, 0.087729151, 3.901979906, 0.032616867, 0.04612846],
      [100, 0.32944552, 0.136048768, 7.926092346, -0.000438445, 0.074666324],
      [300, 0.452390275, 0.208034802, 18.077730429, -0.014057608, 0.129663266],
      [1000, 0.581776622, 0.301925752, 45.973411886, 0.0587571, 0.216296145],
    ];
    for (const [end, without, off, value, wave, later] of printed) {
      const curve = new pp.Rebuilt(end!, 601);
      const found = [curve.miss];
      for (let i = 0; i < 30; i++) curve.add(zeros.at(i));
      found.push(curve.miss, curve.value[123]!, curve.last[400]!);
      for (let i = 30; i < 100; i++) curve.add(zeros.at(i));
      found.push(curve.miss);
      [without, off, value, wave, later].forEach((v, i) => expect(found[i], `${end} ${i}`).toBeCloseTo(v!, 7));
      expect(curve.count[end!]).toBe({ 30: 10, 100: 25, 300: 62, 1000: 168 }[end!]);
      curve.clear();
      expect([curve.zeros, curve.miss]).toEqual([0, without].map((v) => expect.closeTo(v!, 7)));
    }
  });

  test('places on the canvas and in the plane', () => {
    const frame = new Frame({ x: 3, y: -2, across: 50 }, 800, 600);
    const place = frame.at(frame.left(7), frame.top(5));
    expect([place.x, place.y]).toEqual([expect.closeTo(7, 9), expect.closeTo(5, 9)]);
    expect([frame.shows(3, -2), frame.shows(3, 80), frame.top(5) < frame.top(4), frame.left(5) > frame.left(4)]).toEqual([true, false, true, true]);
    expect([xAt(800, 600, 100, 0), xAt(800, 600, 100, 800)]).toEqual([2, 100]);
    expect([ramp(0), ramp(0.5), ramp(2)]).toEqual([
      [54, 105, 235],
      [226, 70, 118],
      [252, 222, 110],
    ]);
  });
});

workbenchTests(CASE);

test.describe('prime patterns: the explorer', () => {
  const chip = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
  const shared = async (page: Page) => {
    await page.locator('[data-share-button]').first().click();
    const link = await page.getByRole('dialog', { name: 'Share this view' }).locator('[data-share-link]').inputValue();
    await page.keyboard.press('Escape');
    return new URL(link).search;
  };

  test('the spiral: starts, best lines, a number, and why some lines have no primes', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, CASE);
    await expect(hud(page, 'Primes from 1')).toContainText('14,752');
    await expect(hud(page, 'On the ten best lines')).toContainText('905');
    const plain = await pixels(page);
    await chip(page, '41').click();
    await expect(hud(page, 'Primes from 41')).toContainText('14,745');
    await expect(field(page, 'First number')).toHaveValue('41');
    await openSection(page, 'Best lines');
    const line = page.getByRole('button', { name: /^j² \+ j \+ 41, even j/ });
    await expect(line).toContainText('136 of 200');
    await line.click();
    await expect(line).toHaveAttribute('aria-pressed', 'true');
    await expect(hud(page, 'Primes on its line')).toContainText('136');
    await openSection(page, 'Values');
    await expect(readout(page, 'Polynomial')).toHaveText('j² + j + 41');
    await expect(page.getByText('6.6 times as many as elsewhere')).toBeVisible();
    await line.click();
    await expect(line).toHaveAttribute('aria-pressed', 'false');
    // The neighbour of the middle at the upper right is 43; the next diagonal has only even numbers.
    await page.locator(MAIN).focus();
    await page.keyboard.press('ArrowRight');
    await expect(hud(page, 'Number')).toContainText('42');
    await expect(page.getByText('all of its numbers are even')).toBeVisible();
    await page.keyboard.press('ArrowUp');
    await expect(hud(page, 'Prime')).toContainText('43');
    await setSlider(page, 'First number', '1');
    await expect(hud(page, 'Prime')).toContainText('3');
    await page.getByRole('switch', { name: 'Colour by divisors' }).click();
    await expect.poll(async () => (await pixels(page)).ink).toBeGreaterThan(2 * plain.ink);
    await expect(page.getByRole('switch', { name: 'Mark the best lines' })).toBeDisabled();
  });

  test('the spiral winds up, and the walk goes on jump by jump', async ({ page }) => {
    await open(page, CASE);
    await page.getByRole('button', { name: /Restart the spiral/ }).click();
    await page.waitForTimeout(400);
    const early = await pixels(page);
    await expect(page.getByRole('button', { name: /Play/ }).first()).toBeVisible({ timeout: 20_000 });
    expect((await pixels(page)).ink).toBeGreaterThan(1.5 * early.ink);
    await chip(page, 'Plane').click();
    await expect(hud(page, 'Primes reached')).toContainText('2,996', { timeout: 20_000 });
    await expect(hud(page, 'Jumps')).toContainText('55');
    await page.getByRole('button', { name: /Restart the walk/ }).click();
    await page.getByRole('button', { name: /Pause/ }).first().click();
    const jumps = Number(await hud(page, 'Jumps').locator('dd').textContent());
    expect(jumps).toBeLessThan(55);
    await page.getByRole('button', { name: /Step the walk forward/ }).click();
    await expect(hud(page, 'Jumps')).toContainText(String(jumps + 1));
  });

  test('the plane: walks, factors, and a click on a prime', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, CASE, '?explore=prime-patterns&view=plane');
    await expect(hud(page, 'Distance in the end')).toContainText('93.47');
    await chip(page, '√2').click();
    await expect(hud(page, 'Primes reached')).toContainText('100');
    await openSection(page, 'Values');
    await expect(readout(page, 'Farthest prime')).toHaveText('11 + 4i');
    // 26.3 numbers across the smaller side: the middle of the picture is 0, and 2 + i lies up to the right.
    const box = (await page.locator(MAIN).boundingBox())!;
    const frame = new Frame({ x: 0, y: 0, across: 2.25 * Math.sqrt(137) }, box.width, box.height);
    await page.mouse.click(box.x + frame.left(2), box.y + frame.top(1));
    await expect(hud(page, 'Number')).toContainText('2 + i');
    await expect(readout(page, '2 + i')).toHaveText('a prime, 1 jump from the start');
    // The mouse shows other numbers in passing, and the chosen one comes back.
    await page.mouse.move(box.x + frame.left(3), box.y + frame.top(3));
    await expect(readout(page, '3 + 3i')).toHaveText('(1 + i) · 3');
    await page.mouse.move(box.x + box.width / 2, box.y - 30);
    await expect(hud(page, 'Number')).toContainText('2 + i');
    await page.locator(MAIN).focus();
    await page.keyboard.press('e');
    await expect(hud(page, 'Primes reached')).toContainText('4,200');
    await expect(readout(page, 'Farthest prime')).toHaveText('92 + 9ω');
    await page.keyboard.press('2');
    await expect(hud(page, 'Primes reached')).toContainText('1,410');
    // The largest walk goes over a quarter of a million primes.
    await page.keyboard.press('e');
    await page.keyboard.press('5');
    await expect(hud(page, 'Primes reached')).toContainText('249,508');
  });

  test('the staircase: waves come one by one, and the pointer reads the curve', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, CASE);
    await page.locator(MAIN).focus();
    await page.keyboard.press('v');
    await page.keyboard.press('v');
    await expect(hud(page, 'Zeros')).toContainText('30');
    await expect(hud(page, 'Off on average')).toContainText('0.136');
    await expect(hud(page, 'Last zero')).toContainText('0.5 + 101.32i');
    await page.keyboard.press('ArrowRight');
    await expect(hud(page, 'Zeros')).toContainText('31');
    await setSlider(page, 'Zeros', '0');
    await expect(hud(page, 'Off on average')).toContainText('0.329');
    await expect(hud(page, 'Last zero')).toContainText('none yet');
    await setSlider(page, 'Zeros', '300');
    await expect(hud(page, 'Off on average')).toContainText('0.04');
    const box = (await page.locator(MAIN).boundingBox())!;
    await page.mouse.move(box.x + box.width - 16, box.y + 200);
    await expect(hud(page, 'Primes up to x')).toContainText('25');
    await expect(hud(page, 'x')).toContainText('100.0');
    await page.mouse.move(box.x + box.width / 2, box.y - 30);
    await page.locator(MAIN).focus();
    await page.keyboard.press('ArrowUp');
    await expect(chip(page, '300')).toHaveAttribute('aria-pressed', 'true');
    await expect(hud(page, 'Zeros')).toContainText('300');
    await page.keyboard.press('ArrowLeft');
    await expect(hud(page, 'Zeros')).toContainText('299');
  });

  test('zooming and moving; links bring back the view, the walk and the number', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, CASE);
    const start = await pixels(page);
    const box = (await page.locator(MAIN).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, -1000);
    await page.mouse.down();
    await page.mouse.move(x + 90, y + 40, { steps: 4 });
    await page.mouse.up();
    await page.mouse.move(x, box.y - 30);
    await expect(hud(page, 'Primes from 1')).toBeVisible(); // a drag is not a click
    const near = await pixels(page);
    expect(near.hash).not.toBe(start.hash);
    const query = await shared(page);
    expect(query).toContain('place=');
    await open(page, CASE, query);
    // The link rounds the place, so an edge may fall on the next pixel.
    await expect.poll(async () => Math.abs((await pixels(page)).ink / near.ink - 1)).toBeLessThan(0.02);
    expect(await shared(page)).toBe(query);
    await page.locator(MAIN).focus();
    await page.keyboard.press('0');
    await expect.poll(async () => (await pixels(page)).hash).toBe(start.hash);

    // Three switches, each of which brings up the next, then a view and a number.
    await open(page, CASE, '?explore=prime-patterns&view=plane&primes=eisenstein&longest-jump=3&place=4_3_30&number=8_3');
    await expect(chip(page, '√3')).toHaveAttribute('aria-pressed', 'true');
    await expect(hud(page, 'Primes reached')).toContainText('1,410');
    await expect(hud(page, 'Number')).toContainText('8 + 3ω');
    expect(new URLSearchParams(await shared(page)).get('place')).toBe('4_3_30');
    await open(page, CASE, '?explore=prime-patterns&view=steps&zeros=200&primes-up-to=30');
    await expect(hud(page, 'Zeros')).toContainText('200');
    await expect(chip(page, '30')).toHaveAttribute('aria-pressed', 'true');
    // What makes no sense is ignored.
    await open(page, CASE, '?explore=prime-patterns&place=1_x_3&number=900_2&first-number=-5');
    await expect(hud(page, 'Primes from 1')).toContainText('14,752');
  });
});
