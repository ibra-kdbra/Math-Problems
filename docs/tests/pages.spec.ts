/**
 * Smoke and accessibility checks on every page in the sitemap (issues #261, #365, #369):
 * HTTP 200, no console errors or failed requests, exactly one visible H1, no KaTeX errors,
 * no horizontal overflow at 375px, and no serious/critical axe violations in light and dark themes.
 */
import { expect, test } from '@playwright/test';
import { axeViolations, setTheme, sitemapPaths, watchErrors } from './helpers';

const paths = sitemapPaths();

test('the sitemap lists every page', () => {
  expect(paths.length).toBeGreaterThan(120);
  expect(paths).toContain('/math-chaos/lorenz-attractor/');
  expect(paths).toContain('/graph/');
  expect(paths.some((p) => p.startsWith('/reference/'))).toBe(false);
});

for (const path of paths) {
  test.describe(path, () => {
    test('desktop, light theme', async ({ page }) => {
      await setTheme(page, 'light');
      const errors = watchErrors(page);
      const response = await page.goto(path, { waitUntil: 'networkidle' });
      expect(response?.status(), 'HTTP status').toBe(200);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('h1')).toBeVisible();
      await expect(page.locator('.katex-error')).toHaveCount(0);
      const title = await page.title();
      expect(title).not.toMatch(/starmint/i);
      expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toMatch(/\/$/);
      expect(await axeViolations(page), 'axe (light)').toEqual([]);
      expect(errors, 'console errors and failed requests').toEqual([]);
    });

    test('phone, dark theme', async ({ page }) => {
      await setTheme(page, 'dark');
      await page.setViewportSize({ width: 375, height: 812 });
      const errors = watchErrors(page);
      await page.goto(path, { waitUntil: 'networkidle' });
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, 'horizontal overflow at 375px').toBeLessThanOrEqual(0);
      expect(await axeViolations(page), 'axe (dark, 375px)').toEqual([]);
      expect(errors, 'console errors and failed requests').toEqual([]);
    });
  });
}

test('unknown paths get the 404 page', async ({ page }) => {
  const response = await page.goto('/no/such/page/');
  expect(response?.status()).toBe(404);
  await expect(page.locator('h1')).toHaveText('Page not found');
});
