/** The checks every explorer has to pass on its project page, whatever it shows; and helpers to drive one. */
import { expect, test, type Page } from '@playwright/test';
import { axeViolations, setTheme, watchErrors } from './helpers';

export interface ExplorerCase {
  id: string;
  /** Docs page, with slashes at both ends. */
  path: string;
  title: string;
  /** A few words of the summary. */
  summary: string;
  /** Accessible name of the static picture. */
  picture: RegExp;
}

/** The interactive canvas of the explorer. */
export const MAIN = '[data-explorer-frame] canvas[role="img"][tabindex="0"]';

export async function open(page: Page, e: Pick<ExplorerCase, 'id' | 'path'>, query = '') {
  await page.goto(`${e.path}${query}`, { waitUntil: 'networkidle' });
  await page.locator('#explorer').scrollIntoViewIfNeeded();
  await expect(page.locator(`[data-explorer="${e.id}"]`)).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
  await expect(page.locator(MAIN)).toBeVisible();
}

/** Opens a panel section by its title. */
export async function openSection(page: Page, name: string) {
  const button = page.locator('button[aria-expanded][aria-controls]', { hasText: new RegExp(`^${name}`) }).first();
  if ((await button.getAttribute('aria-expanded')) === 'false') await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
}

export const readout = (page: Page, label: string) => page.locator('dl dt', { hasText: label }).first().locator('xpath=following-sibling::dd[1]//*[@data-testid="readout-value"]');

/** A value in the heads-up display over the stage. */
export const hud = (page: Page, label: string) => page.locator('[data-explorer-frame]').getByRole('group', { name: 'Live values' }).locator('div', { has: page.getByText(label, { exact: true }) }).last();

/** The number field of a slider, by its label. */
export const field = (page: Page, label: string) => page.getByRole('textbox', { name: `${label}, value`, exact: true });

export async function setSlider(page: Page, label: string, value: string) {
  await field(page, label).fill(value);
  await field(page, label).press('Enter');
}

/** A small copy of the canvas: a hash, and how many pixels differ from the corner. */
export async function pixels(page: Page, selector = MAIN): Promise<{ hash: number; ink: number }> {
  return page.evaluate((sel) => {
    const copy = document.createElement('canvas');
    copy.width = copy.height = 96;
    const ctx = copy.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(document.querySelector<HTMLCanvasElement>(sel)!, 0, 0, 96, 96);
    const { data } = ctx.getImageData(0, 0, 96, 96);
    let hash = 0;
    let ink = 0;
    for (let i = 0; i < data.length; i += 4) {
      hash = (hash * 31 + data[i]! * 3 + data[i + 1]! * 5 + data[i + 2]! * 7 + data[i + 3]! * 11) | 0;
      const d = Math.abs(data[i]! - data[0]!) + Math.abs(data[i + 1]! - data[1]!) + Math.abs(data[i + 2]! - data[2]!) + Math.abs(data[i + 3]! - data[3]!);
      if (d > 36) ink++;
    }
    return { hash, ink };
  }, selector);
}

export function workbenchTests(e: ExplorerCase) {
  test.describe(`${e.id}: a workbench like the others`, () => {
    test.use({ viewport: { width: 1280, height: 1800 } });

    test('renders its title, formula and picture, without console errors or failed requests', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page, e);
      const frame = page.locator('[data-explorer-frame]');
      await expect(frame.getByRole('heading', { level: 3 }).first()).toContainText(e.title);
      await expect(frame.getByRole('group', { name: 'Governing formula' }).locator('.katex').first()).toBeVisible();
      await expect(frame.getByRole('group', { name: 'Live values' })).toBeVisible();
      await expect.poll(async () => (await pixels(page)).ink).toBeGreaterThan(60);
      const canvas = (await page.locator(MAIN).boundingBox())!;
      const panel = (await frame.getByRole('group', { name: 'Controls' }).boundingBox())!;
      expect(panel.x).toBeGreaterThanOrEqual(canvas.x + canvas.width - 2);
      expect(errors).toEqual([]);
    });

    test('without JavaScript the page shows the title, the summary and a static picture', async ({ browser }) => {
      const context = await browser.newContext({ javaScriptEnabled: false });
      const page = await context.newPage();
      await page.goto(e.path);
      const skeleton = page.locator('[data-explorer-skeleton]');
      await expect(skeleton).toContainText(e.title);
      await expect(skeleton).toContainText(e.summary);
      await expect(skeleton.getByRole('img', { name: e.picture })).toBeVisible();
      await context.close();
    });

    for (const scheme of ['light', 'dark'] as const) {
      test(`axe is clean in the ${scheme} theme, with every section open`, async ({ page }) => {
        await setTheme(page, scheme);
        await open(page, e);
        const closed = page.locator('[data-explorer-frame] button[aria-expanded="false"][aria-controls]');
        while ((await closed.count()) > 0) await closed.first().click();
        await page.waitForTimeout(300);
        expect(await axeViolations(page)).toEqual([]);
      });
    }

    test('fits a phone: no sideways scrolling, and the controls open as a sheet that Esc closes', async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await open(page, e);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      const box = (await page.locator(MAIN).boundingBox())!;
      expect(box.width).toBeLessThanOrEqual(375);
      expect(box.height).toBeGreaterThan(150);
      const button = page.locator('[data-explorer-frame]').getByRole('button', { name: 'Controls', exact: true });
      await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect(button).toHaveAttribute('aria-expanded', 'false');
    });

    test('with reduced motion it starts paused on a finished picture, and Play still works', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await open(page, e);
      await expect(page.getByRole('button', { name: 'Play' }).first()).toBeVisible();
      await expect.poll(async () => (await pixels(page)).ink).toBeGreaterThan(60);
      const before = (await pixels(page)).hash;
      await page.getByRole('button', { name: 'Play' }).first().click();
      await expect.poll(async () => (await pixels(page)).hash).not.toBe(before);
    });
  });
}
