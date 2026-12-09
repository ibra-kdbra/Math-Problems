/**
 * Shareable explorer links (src/islands/kit/share.tsx) and embed pages (src/pages/embed/[id].astro): the Share
 * button in the stage toolbar, links that reproduce an explorer's state, untrusted values from the address, and
 * the explorer on its own page for an iframe.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { axeViolations, setTheme, watchErrors } from './helpers';

const LORENZ = '/math-chaos/lorenz-attractor/';

async function ready(page: Page, id: string) {
  await expect(page.locator(`[data-explorer="${id}"]`)).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
}

async function open(page: Page, path: string, id: string) {
  await page.goto(path);
  await page.locator(`[data-explorer="${id}"]`).scrollIntoViewIfNeeded();
  await ready(page, id);
}

/** The number field of a slider, by its label. */
const field = (page: Page, label: string) => page.getByRole('textbox', { name: `${label}, value`, exact: true });

async function setSlider(page: Page, label: string, value: string) {
  await field(page, label).fill(value);
  await field(page, label).press('Enter');
}

async function sharedLink(page: Page): Promise<string> {
  await page.locator('[data-share-button]').first().click();
  const dialog = page.getByRole('dialog', { name: 'Share this view' });
  await expect(dialog).toBeVisible();
  const link = await dialog.locator('[data-share-link]').inputValue();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  return link;
}

test.describe('share links', () => {
  test('a link holds the changed values and opens the explorer in the same state, scrolled into view', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, LORENZ, 'lorenz-attractor');
    await setSlider(page, 'Rayleigh number', '99.5');
    const link = await sharedLink(page);
    const url = new URL(link);
    expect(url.pathname).toBe(LORENZ);
    expect(url.hash).toBe('#explorer');
    expect(url.searchParams.get('explore')).toBe('lorenz-attractor');
    expect(url.searchParams.get('rayleigh-number')).toBe('99.5');
    // Unchanged values stay out of the link.
    expect(url.searchParams.has('prandtl-number')).toBe(false);

    const other = await page.context().newPage();
    await other.goto(link);
    await ready(other, 'lorenz-attractor');
    await expect(field(other, 'Rayleigh number')).toHaveValue('99.50');
    await expect(field(other, 'Prandtl number')).toHaveValue('10.00');
    await expect(other.locator('[data-explorer-frame]')).toBeInViewport();
    expect(errors).toEqual([]);
  });

  test('a preset travels in the link and is selected again', async ({ page }) => {
    await open(page, LORENZ, 'lorenz-attractor');
    await page.getByRole('group', { name: 'Presets' }).getByRole('button', { name: 'Periodic' }).click();
    const link = await sharedLink(page);
    expect(new URL(link).searchParams.get('presets')).toBe('periodic');
    await page.goto(link);
    await ready(page, 'lorenz-attractor');
    await expect(page.getByRole('group', { name: 'Presets' }).getByRole('button', { name: 'Periodic' })).toHaveAttribute('aria-pressed', 'true');
    // The reopened explorer shares the same state.
    expect(await sharedLink(page)).toBe(link);
  });

  test('a mode switch travels in the link', async ({ page }) => {
    await open(page, '/number-theory/number-theory/', 'number-theory');
    const mode = page.locator('[data-explorer-frame] [role="group"] button', { hasText: 'Modular power' }).first();
    await mode.click();
    const link = await sharedLink(page);
    await page.goto(link);
    await ready(page, 'number-theory');
    await expect(page.locator('[data-explorer-frame] [role="group"] button', { hasText: 'Modular power' }).first()).toHaveAttribute('aria-pressed', 'true');
  });

  test('a switch that moves with the view it selects still travels in the link', async ({ page }) => {
    await open(page, '/math-chaos/theories-visuals/', 'theories-visuals');
    await page.getByRole('group', { name: 'System' }).getByRole('button', { name: 'Euler vs RK4' }).click();
    const link = await sharedLink(page);
    expect(new URL(link).searchParams.get('system')).toBe('lorenz');
    await page.goto(link);
    await ready(page, 'theories-visuals');
    await expect(page.getByRole('group', { name: 'System' }).getByRole('button', { name: 'Euler vs RK4' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('the Mandelbrot view travels in the link', async ({ page }) => {
    await open(page, '/mandelbrot/mandelbrot-explorer/', 'mandelbrot-explorer');
    await page.getByRole('group', { name: 'Places' }).getByRole('button').first().click();
    const link = await sharedLink(page);
    const view = new URL(link).searchParams.get('view');
    expect(view).toMatch(/^-?[\d.e-]+_-?[\d.e-]+_[\d.e-]+$/);
    await page.goto(link);
    await ready(page, 'mandelbrot-explorer');
    expect(new URL(await sharedLink(page)).searchParams.get('view')).toBe(view);
  });

  test('values from the address are checked: out of range is clamped, nonsense is ignored, other explorers are left alone', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, `${LORENZ}?explore=lorenz-attractor&rayleigh-number=1e9&prandtl-number=abc&presets=nope&geometry-factor=%3Cscript%3E#explorer`, 'lorenz-attractor');
    const max = await page.getByRole('slider', { name: 'Rayleigh number' }).getAttribute('max');
    await expect(field(page, 'Rayleigh number')).toHaveValue(Number(max).toFixed(2));
    await expect(field(page, 'Prandtl number')).toHaveValue('10.00');
    await expect(field(page, 'Geometry factor')).toHaveValue('2.67');

    await open(page, `${LORENZ}?explore=mandelbrot-explorer&rayleigh-number=50`, 'lorenz-attractor');
    await expect(field(page, 'Rayleigh number')).toHaveValue('28.00');
    expect(errors).toEqual([]);
  });

  test('Copy link puts the link on the clipboard; the dialog closes with Esc and returns focus', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'clipboard permissions are Chromium-only in Playwright');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await open(page, LORENZ, 'lorenz-attractor');
    const button = page.locator('[data-share-button]');
    await button.click();
    const dialog = page.getByRole('dialog', { name: 'Share this view' });
    await expect(dialog.locator('[data-share-link]')).toBeFocused();
    await dialog.getByRole('button', { name: 'Copy link' }).click();
    await expect(dialog.getByRole('status')).toHaveText('Link copied.');
    const link = await dialog.locator('[data-share-link]').inputValue();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
    const embed = await dialog.locator('[data-share-embed]').inputValue();
    expect(embed).toContain('/embed/lorenz-attractor/');
    expect(embed).toContain('title="Lorenz explorer"');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`the open dialog is accessible (${theme})`, async ({ page }) => {
      await setTheme(page, theme);
      await open(page, LORENZ, 'lorenz-attractor');
      await page.locator('[data-share-button]').click();
      await expect(page.getByRole('dialog', { name: 'Share this view' })).toBeVisible();
      expect(await axeViolations(page)).toEqual([]);
    });
  }

  test('on a phone the dialog stays inside the stage and the page does not scroll sideways', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, LORENZ, 'lorenz-attractor');
    await page.locator('[data-share-button]').click();
    const dialog = page.getByRole('dialog', { name: 'Share this view' });
    const box = (await dialog.boundingBox())!;
    const stage = (await page.locator('[data-explorer-frame] [role="group"][data-framed]').first().boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(stage.x - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(stage.x + stage.width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
});

test.describe('embed pages', () => {
  test('an embed page shows the explorer alone, links to its project page and is accessible', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, '/embed/lorenz-attractor/', 'lorenz-attractor');
    await expect(page.getByRole('banner')).toHaveCount(0);
    await expect(page.getByRole('contentinfo')).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    const source = page.getByRole('link', { name: /Lorenz Attractor on Math-Problems/ });
    await expect(source).toHaveAttribute('href', '/math-chaos/lorenz-attractor/#explorer');
    await expect(source).toHaveAttribute('target', '_blank');
    // A link shared from the embed page points at the project page, not at the embed page.
    await setSlider(page, 'Rayleigh number', '60');
    const link = new URL(await sharedLink(page));
    expect(link.pathname).toBe(LORENZ);
    expect(link.searchParams.get('rayleigh-number')).toBe('60');
    expect(await axeViolations(page)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('an embed page takes shared values and a fixed theme from its address', async ({ page }) => {
    await setTheme(page, 'light');
    await open(page, '/embed/lorenz-attractor/?explore=lorenz-attractor&rayleigh-number=60&theme=dark', 'lorenz-attractor');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(field(page, 'Rayleigh number')).toHaveValue('60.00');
  });

  test('embed pages are not in the sitemap', () => {
    const xml = readFileSync(join(process.cwd(), 'dist', 'sitemap-0.xml'), 'utf8');
    expect(xml).not.toContain('/embed/');
  });
});
