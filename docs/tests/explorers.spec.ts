/**
 * The explorer registry (src/islands/registry.ts, ExplorerHost) and the Lorenz explorer on its
 * project page: automatic discovery, lazy loading per chunk, static fallback, interaction, theme,
 * reduced motion, accessibility and phone width.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { axeViolations, canvasFingerprint, canvasHasInk, setTheme, watchErrors } from './helpers';

const PAGE = '/math-chaos/lorenz-attractor/';
const CANVAS = '[data-explorer-frame] canvas[role="img"][tabindex="0"]';

async function openExplorer(page: Page) {
  await page.goto(PAGE, { waitUntil: 'networkidle' });
  await page.locator('#explorer').scrollIntoViewIfNeeded();
  await expect(page.locator('[data-explorer="lorenz-attractor"]')).toHaveAttribute('data-state', 'ready');
  await expect(page.locator(CANVAS)).toBeVisible();
}

const readout = (page: Page, label: string) => page.locator('dl dt', { hasText: label }).locator('xpath=following-sibling::dd[1]//*[@data-testid="readout-value"]');

test.describe('explorer registry', () => {
  test('an explorer is hydrated only when it scrolls into view and loads as its own chunk', async ({ page }) => {
    const scripts: string[] = [];
    page.on('response', (r) => {
      if (r.url().endsWith('.js')) scripts.push(r.url());
    });
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto(PAGE, { waitUntil: 'networkidle' });
    await expect(page.locator('[data-explorer="lorenz-attractor"]')).toHaveAttribute('data-state', 'loading');
    const before = scripts.length;
    await page.locator('#explorer').scrollIntoViewIfNeeded();
    await expect(page.locator('[data-explorer="lorenz-attractor"]')).toHaveAttribute('data-state', 'ready');
    expect(scripts.length).toBeGreaterThan(before);
    // Which built files hold the explorer: not the host, and nothing else.
    const dist = join(process.cwd(), 'dist', '_astro');
    const holders = readdirSync(dist)
      .filter((f) => f.endsWith('.js'))
      .filter((f) => readFileSync(join(dist, f), 'utf8').includes('Lorenz attractor explorer'));
    expect(holders.length).toBeGreaterThan(0);
    expect(holders.some((f) => f.startsWith('ExplorerHost'))).toBe(false);
    for (const f of holders) expect(scripts.some((s) => s.endsWith(f))).toBe(true);
  });

  test('without JavaScript the page shows the title, summary and a static picture', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(PAGE);
    const skeleton = page.locator('[data-explorer-skeleton]');
    await expect(skeleton).toContainText('Lorenz attractor explorer');
    await expect(skeleton).toContainText('classical Runge-Kutta');
    await expect(skeleton.getByRole('img', { name: /Lorenz attractor, front view/ })).toBeVisible();
    await expect(skeleton.locator('polyline')).not.toHaveCount(0);
    await expect(skeleton).toContainText('needs JavaScript');
    await context.close();
  });

  test('pages that are not projects have no Explore section', async ({ page }) => {
    // every project now has an explorer or a live demo, so a guide page is the case without one
    await page.goto('/getting-started/introduction/');
    await expect(page.locator('#explore')).toHaveCount(0);
    await expect(page.locator('[data-explorer]')).toHaveCount(0);
    await expect(page.locator('h1')).toHaveCount(1);
  });

  test('the page lists Explore in "On this page" and the hero links to it', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(PAGE);
    await expect(page.locator('[data-toc] a', { hasText: 'Explore' }).first()).toBeVisible();
    await page.locator('.project-hero a', { hasText: 'Explore it' }).click();
    await expect(page).toHaveURL(/#explorer$/);
  });
});

test.describe('Lorenz explorer', () => {
  // Tall enough to see the stage and the controls together (the loop pauses while the stage is off screen).
  test.use({ viewport: { width: 1280, height: 1700 } });

  test('renders, animates and logs no errors', async ({ page }) => {
    const errors = watchErrors(page);
    await openExplorer(page);
    await expect(page.getByRole('heading', { level: 3, name: 'Lorenz attractor explorer' })).toBeVisible();
    await expect(page.locator('[data-explorer-frame] .katex').first()).toBeVisible();
    await expect.poll(() => canvasHasInk(page, CANVAS, 500)).toBe(true);
    const t0 = parseFloat((await readout(page, 'Time').textContent()) ?? '0');
    await expect.poll(async () => parseFloat((await readout(page, 'Time').textContent()) ?? '0')).toBeGreaterThan(t0 + 1);
    expect(errors).toEqual([]);
  });

  test('canvas is sharp and keeps its aspect ratio', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openExplorer(page);
    const box = (await page.locator(CANVAS).boundingBox())!;
    expect(Math.abs(box.width / box.height - 4 / 3)).toBeLessThan(0.05);
    const px = await page.locator(CANVAS).evaluate((c: HTMLCanvasElement) => c.width);
    expect(px).toBe(Math.round(box.width * Math.min(await page.evaluate(() => devicePixelRatio), 2)));
  });

  test('the parameter sliders change the equations and the picture', async ({ page }) => {
    await openExplorer(page);
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.getByRole('button', { name: 'Restart the simulation' }).click();
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Step the simulation forward' }).click();
    const before = await canvasFingerprint(page, CANVAS);
    const eq = await page.locator('[data-explorer-frame] [class*="formulas"]').innerText();
    expect(eq).toContain('10.00');

    const rho = page.getByRole('textbox', { name: 'Rayleigh number, value' });
    await rho.fill('45');
    await rho.press('Enter');
    await expect(page.getByRole('slider', { name: 'Rayleigh number' })).toHaveValue('45');
    await expect(page.locator('[data-explorer-frame] [class*="formulas"]')).toContainText('45.00');
    await expect(page.locator('[data-explorer-frame] [class*="formulas"]')).toContainText('44.00'); // z of C+- is rho - 1
    await expect(page.locator('[data-explorer-frame] [class*="formulas"]')).toContainText('10.83'); // sqrt(beta (rho - 1))
    await page.getByRole('button', { name: 'Step the simulation forward' }).click();
    await expect.poll(() => canvasFingerprint(page, CANVAS)).not.toBe(before);

    for (const name of ['Prandtl number', 'Geometry factor', 'Step size', 'Trail length', 'Number of trajectories', 'Initial separation']) {
      await expect(page.getByRole('slider', { name })).toBeVisible();
    }
  });

  test('presets set the parameters', async ({ page }) => {
    await openExplorer(page);
    await page.getByRole('button', { name: /Periodic window/ }).click();
    await expect(page.getByRole('textbox', { name: 'Rayleigh number, value' })).toHaveValue('100.50');
    await expect(page.getByRole('button', { name: /Periodic window/ })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: /Transient chaos/ }).click();
    await expect(page.getByRole('textbox', { name: 'Rayleigh number, value' })).toHaveValue('21.00');
    await page.getByRole('button', { name: /Classic chaos/ }).click();
    await expect(page.getByRole('textbox', { name: 'Rayleigh number, value' })).toHaveValue('28.00');
    await expect(page.getByRole('textbox', { name: 'Geometry factor, value' })).toHaveValue('2.67');
    // Editing a parameter leaves the preset.
    await page.getByRole('textbox', { name: 'Prandtl number, value' }).fill('12');
    await page.getByRole('textbox', { name: 'Prandtl number, value' }).press('Enter');
    await expect(page.getByRole('button', { name: /Classic chaos/ })).toHaveAttribute('aria-pressed', 'false');
  });

  test('nearby trajectories separate: the divergence readout grows from its starting value', async ({ page }) => {
    await openExplorer(page);
    await page.getByRole('button', { name: 'Restart the simulation' }).click();
    await page.getByRole('combobox', { name: 'Speed' }).selectOption('4');
    await expect.poll(async () => parseFloat((await readout(page, 'Separation').textContent()) ?? '0'), { timeout: 20_000 }).toBeGreaterThan(0.5);
  });

  test('drag rotates, the wheel and buttons zoom, the keyboard works', async ({ page }) => {
    await openExplorer(page);
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.getByRole('switch', { name: 'Rotate slowly' }).click();
    await page.waitForTimeout(100);
    const canvas = page.locator(CANVAS);
    const box = (await canvas.boundingBox())!;
    const base = await canvasFingerprint(page, CANVAS);

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2 + 20, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => canvasFingerprint(page, CANVAS)).not.toBe(base);

    const rotated = await canvasFingerprint(page, CANVAS);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const scrollY = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, -400);
    await expect.poll(() => canvasFingerprint(page, CANVAS)).not.toBe(rotated);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY); // the wheel zooms, the page does not scroll

    const zoomed = await canvasFingerprint(page, CANVAS);
    await page.getByRole('button', { name: 'Zoom out' }).click();
    await expect.poll(() => canvasFingerprint(page, CANVAS)).not.toBe(zoomed);

    await canvas.focus();
    const keyed = await canvasFingerprint(page, CANVAS);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => canvasFingerprint(page, CANVAS)).not.toBe(keyed);
    await page.keyboard.press('0');
    await page.getByRole('button', { name: 'Reset the view' }).click();
  });

  test('pinch zooms on touch screens', async ({ browser }) => {
    const context = await browser.newContext({ hasTouch: true, viewport: { width: 500, height: 800 } });
    const page = await context.newPage();
    await openExplorer(page);
    await page.getByRole('button', { name: 'Pause' }).click();
    const box = (await page.locator(CANVAS).boundingBox())!;
    const before = await canvasFingerprint(page, CANVAS);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const client = await context.newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: { x: number; y: number }[]) => client.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    await touch('touchStart', [{ x: cx - 30, y: cy }, { x: cx + 30, y: cy }]);
    for (let i = 1; i <= 6; i++) await touch('touchMove', [{ x: cx - 30 - i * 12, y: cy }, { x: cx + 30 + i * 12, y: cy }]);
    await touch('touchEnd', []);
    await expect.poll(() => canvasFingerprint(page, CANVAS)).not.toBe(before);
    await context.close();
  });

  test('colours follow the theme', async ({ page }) => {
    await setTheme(page, 'light');
    await openExplorer(page);
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.getByRole('switch', { name: 'Rotate slowly' }).click();
    const light = await canvasFingerprint(page, CANVAS);
    await page.locator('[data-theme-toggle]').click();
    await page.locator('[data-theme-toggle]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect.poll(() => canvasFingerprint(page, CANVAS)).not.toBe(light);
  });

  test('reduced motion: a finished static picture, paused, and Play starts it', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openExplorer(page);
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await expect.poll(() => canvasHasInk(page, CANVAS, 2000)).toBe(true);
    const t = await readout(page, 'Time').textContent();
    expect(parseFloat(t ?? '0')).toBeGreaterThan(5); // pre-rolled, not an empty start
    await page.waitForTimeout(600);
    expect(await readout(page, 'Time').textContent()).toBe(t);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(async () => parseFloat((await readout(page, 'Time').textContent()) ?? '0')).toBeGreaterThan(parseFloat(t ?? '0') + 1);
  });

  test('pauses when scrolled away', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await openExplorer(page);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(600);
    const t = await page.evaluate(() => document.querySelector('[data-testid="readout-value"]')?.textContent);
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => document.querySelector('[data-testid="readout-value"]')?.textContent)).toBe(t);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe is clean (${scheme})`, async ({ page }) => {
      await setTheme(page, scheme);
      await openExplorer(page);
      expect(await axeViolations(page)).toEqual([]);
    });
  }

  test('works at 375 px without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await setTheme(page, 'dark');
    await openExplorer(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const frame = (await page.locator('[data-explorer-frame]').boundingBox())!;
    expect(frame.x + frame.width).toBeLessThanOrEqual(375);
    expect(await axeViolations(page)).toEqual([]);
  });

  test('snapshot and fullscreen are offered', async ({ page }) => {
    await openExplorer(page);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save a PNG snapshot' }).click()]);
    expect(download.suggestedFilename()).toBe('lorenz-attractor.png');
    await expect(page.getByRole('button', { name: 'Fullscreen' })).toBeVisible();
  });
});
