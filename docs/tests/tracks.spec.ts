/**
 * Guided tracks (src/lib/tracks.ts, src/pages/tracks/): the index, each track's overview, and every step page,
 * whose explorer must open with all of the step's settings applied (no key left over: a misspelt or outdated
 * setting fails here). Progress is kept in localStorage.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { watchErrors } from './helpers';
import { MAIN, openSection, readout, setSlider } from './workbench';

const DIST = join(process.cwd(), 'dist', 'tracks');

/** Every step page in the build, as /tracks/<track>/<step>/. */
function stepPaths(): string[] {
  if (!existsSync(DIST)) return [];
  return readdirSync(DIST, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((track) =>
      readdirSync(join(DIST, track.name), { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((step) => `/tracks/${track.name}/${step.name}/`),
    );
}

const steps = stepPaths();
const tracks = [...new Set(steps.map((p) => p.split('/')[2]!))];

async function settled(page: Page) {
  const host = page.locator('[data-explorer]').first();
  await host.scrollIntoViewIfNeeded();
  await expect(host).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  await expect(host).toHaveAttribute('data-share-unused', /.*/, { timeout: 20_000 });
  return host;
}

test('the build has four tracks of five or six steps', () => {
  expect(tracks.length).toBe(4);
  for (const track of tracks) {
    const count = steps.filter((p) => p.startsWith(`/tracks/${track}/`)).length;
    expect(count, track).toBeGreaterThanOrEqual(5);
    expect(count, track).toBeLessThanOrEqual(6);
  }
});

test('the index lists every track and each overview lists its steps in order', async ({ page }) => {
  await page.goto('/tracks/');
  for (const track of tracks) await expect(page.locator(`a[href="/tracks/${track}/"]`).first()).toBeVisible();
  for (const track of tracks) {
    await page.goto(`/tracks/${track}/`);
    const links = await page.locator('ol[aria-label^="Steps of"] a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    expect(links).toEqual(steps.filter((p) => p.startsWith(`/tracks/${track}/`)).sort((a, b) => links.indexOf(a) - links.indexOf(b)));
    expect(links.length).toBeGreaterThanOrEqual(5);
    await expect(page.getByRole('link', { name: 'Start the track' })).toHaveAttribute('href', links[0]!);
  }
});

for (const path of steps) {
  test(`${path}: the explorer opens with every setting of the step applied`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(path);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.getByRole('heading', { name: 'Try this' })).toBeVisible();
    const host = await settled(page);
    expect(await host.getAttribute('data-share-unused'), 'settings no control took').toBe('');
    expect(errors).toEqual([]);
  });
}

test('progress: marking a step done ticks it on the overview, and Continue goes to the next one', async ({ page }) => {
  const track = tracks[0]!;
  const own = steps.filter((p) => p.startsWith(`/tracks/${track}/`));
  await page.goto(`/tracks/${track}/`);
  const order = await page.locator('ol[aria-label^="Steps of"] a').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
  expect(order.length).toBe(own.length);
  await page.goto(order[0]!);
  const toggle = page.locator('[data-step-done]');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle).toContainText('Done');
  await page.goto(`/tracks/${track}/`);
  await expect(page.locator('[data-step-key][data-done]')).toHaveCount(1);
  await expect(page.locator('[data-track-progress]').first()).toHaveText(`1 of ${own.length} done`);
  const resume = page.locator('[data-track-continue]');
  await expect(resume).toHaveText(/Continue/);
  await expect(resume).toHaveAttribute('href', order[1]!);
  // Going on with "Next step" counts the step as done too.
  await page.goto(order[1]!);
  await page.getByRole('link', { name: 'Next step' }).click();
  await page.waitForURL(`**${order[2]}`);
  await page.goto('/tracks/');
  await expect(page.locator(`[data-track-progress="${track}"]`)).toHaveText(`2 of ${own.length} done`);
});

test("a shared link's own settings win over the step's", async ({ page }) => {
  const path = steps.find((p) => p.includes('/iteration-to-chaos/')) ?? steps[0]!;
  await page.goto(path);
  const host = await settled(page);
  const id = await host.getAttribute('data-explorer');
  // Share the step as it is, then open the link: the result is the same state, from the address.
  await page.locator('[data-share-button]').first().click();
  const link = await page.locator('[data-share-link]').inputValue();
  expect(new URL(link).pathname).toBe(path);
  const other = await page.context().newPage();
  await other.goto(link);
  const again = await settled(other);
  expect(await again.getAttribute('data-explorer')).toBe(id);
  expect(await again.getAttribute('data-share-unused')).toBe('');
});

test('the home page shows the tracks', async ({ page }) => {
  await page.goto('/');
  const section = page.locator('section', { has: page.locator('#tracks-title') });
  for (const track of tracks) await expect(section.locator(`a[href="/tracks/${track}/"]`)).toBeVisible();
  // Every row is full: no track stands alone under the others.
  for (const width of [390, 820, 1100, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const tops = await section.locator('.home-track').evaluateAll((all) => all.map((a) => Math.round(a.getBoundingClientRect().top)));
    const rows = [...new Set(tops)].map((top) => tops.filter((t) => t === top).length);
    expect(new Set(rows).size, `${width} px: ${rows.join(', ')} in a row`).toBe(1);
  }
});

test.describe('Fractals from simple rules: the explorers show what the answers say', () => {
  const go = async (page: Page, step: string) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/tracks/fractals-from-simple-rules/${step}/`);
    await settled(page);
    await openSection(page, 'Values');
  };

  test('dimensions: the square, the snowflake and the angle', async ({ page }) => {
    await go(page, 'the-chaos-game');
    await expect(readout(page, 'Similarity dimension')).toHaveText('1.585');
    await page.getByRole('button', { name: 'Square', exact: true }).click();
    await expect(readout(page, 'Similarity dimension')).toHaveText('2.000');
    await setSlider(page, 'Jump ratio', '0.6');
    await expect(readout(page, 'Similarity dimension')).toHaveText('1.513');
    await go(page, 'how-rough-is-a-curve');
    await expect(readout(page, 'Dimension')).toHaveText('1.2619');
    await setSlider(page, 'Angle', '90');
    await expect(readout(page, 'Size, every step')).toHaveText('× 2');
    await expect(readout(page, 'Dimension')).toHaveText('2.0000');
    await page.getByRole('button', { name: 'Sierpinski', exact: true }).click();
    await expect(readout(page, 'Dimension')).toHaveText('1.5850');
  });

  test('connected inside the Mandelbrot set, dust outside', async ({ page }) => {
    await go(page, 'connected-or-dust');
    const box = (await page.locator(MAIN).boundingBox())!;
    await page.mouse.click(box.x + 0.65 * box.width, box.y + 0.5 * box.height);
    await expect(page.getByText('In the set: connected Julia set')).toBeVisible();
    await page.mouse.click(box.x + 0.85 * box.width, box.y + 0.5 * box.height);
    await expect(page.getByText('Outside the set: Julia dust')).toBeVisible();
  });
});
