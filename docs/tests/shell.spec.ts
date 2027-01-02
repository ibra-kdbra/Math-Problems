/**
 * The documentation shell: the sidebar and the rail are pinned for the whole page (including the bottom),
 * the footer sits in the content column and never under the sidebar, the drawer scrolls on its own, and
 * the wording uses "license" with an s everywhere in the built site.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const LONG_PAGE = '/math-chaos/lorenz-attractor/';

const rect = (page: import('@playwright/test').Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height, width: r.width };
  });

test.describe('pinned sidebar', () => {
  test('at 1440px the sidebar stays put, full height under the header, after scrolling to the bottom of a long page', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(LONG_PAGE);
    const header = await rect(page, '.site-header');
    const before = await rect(page, '.sidebar');
    expect(Math.abs(before.top - header.bottom)).toBeLessThanOrEqual(1);
    expect(Math.abs(before.bottom - 900)).toBeLessThanOrEqual(1);

    for (const y of [600, 2400]) {
      await page.evaluate((to) => window.scrollTo(0, to), y);
      const mid = await rect(page, '.sidebar');
      expect(mid.top).toBeCloseTo(before.top, 0);
      expect(mid.bottom).toBeCloseTo(before.bottom, 0);
    }

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const scrolled = await page.evaluate(() => window.scrollY);
    expect(scrolled).toBeGreaterThan(1500);
    const after = await rect(page, '.sidebar');
    expect(after.top).toBeCloseTo(before.top, 0);
    expect(after.bottom).toBeCloseTo(before.bottom, 0);
    expect(after.height).toBeCloseTo(before.height, 0);

    // It scrolls inside itself and hands nothing to the page.
    await expect(page.locator('.sidebar')).toHaveCSS('overflow-y', 'auto');
    await expect(page.locator('.sidebar')).toHaveCSS('overscroll-behavior-y', 'contain');
  });

  test('the footer sits in the content column and never overlaps the sidebar or the rail', async ({ page }) => {
    for (const width of [1440, 1100]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(LONG_PAGE);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const [footer, sidebar, vw] = await Promise.all([
        rect(page, 'footer.site-footer'),
        rect(page, '.sidebar'),
        page.evaluate(() => document.documentElement.clientWidth),
      ]);
      expect(footer.left, `${width}: footer starts right of the sidebar`).toBeGreaterThanOrEqual(sidebar.right);
      expect(footer.right).toBeLessThanOrEqual(vw);
      // The footer ends the page.
      const end = await page.evaluate(() => document.documentElement.scrollHeight - (window.scrollY + window.innerHeight));
      expect(end).toBeLessThanOrEqual(1);
      expect(Math.abs(footer.bottom - 900)).toBeLessThanOrEqual(1);
    }
  });

  test('the table-of-contents rail is pinned too, with its own scroll', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(LONG_PAGE);
    const rail = page.locator('.docs-rail__inner');
    await expect(rail).toHaveCSS('overscroll-behavior-y', 'contain');
    await expect(rail).toHaveCSS('overflow-y', 'auto');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const after = await rect(page, '.docs-rail__inner');
    const header = await rect(page, '.site-header');
    expect(after.top).toBeGreaterThanOrEqual(header.bottom);
    expect(after.top).toBeLessThanOrEqual(header.bottom + 40);
    expect(after.bottom).toBeLessThanOrEqual(900);
    const footer = await rect(page, 'footer.site-footer');
    expect(footer.right).toBeLessThanOrEqual(after.left + 1);
  });

  test('a short sidebar list is not scrolled by the page: scrolling the page leaves its own scroll position alone', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 700 });
    await page.goto(LONG_PAGE);
    const sidebar = page.locator('.sidebar');
    await sidebar.evaluate((el) => (el.scrollTop = 120));
    await page.evaluate(() => window.scrollTo(0, 1200));
    expect(await sidebar.evaluate((el) => el.scrollTop)).toBe(120);
  });

  test('at 390px the drawer is a fixed panel with its own scroll, and the page behind it does not move', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    await page.goto(LONG_PAGE);
    await page.evaluate(() => window.scrollTo(0, 800));
    await page.getByRole('button', { name: /open navigation|menu/i }).first().click();
    const nav = page.locator('#site-nav');
    await expect(nav).toHaveAttribute('data-open', '');
    await expect(nav).toHaveCSS('position', 'fixed');
    await expect(nav).toHaveCSS('overscroll-behavior-y', 'contain');
    await expect(nav).toHaveCSS('overflow-y', 'auto');
    await expect.poll(async () => (await rect(page, '#site-nav')).left).toBeGreaterThanOrEqual(0);
    const box = await rect(page, '#site-nav');
    expect(box.bottom).toBeCloseTo(780, 0);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
    await page.keyboard.press('Escape');
    await expect(nav).not.toHaveAttribute('data-open', '');
  });
});

test.describe('wording', () => {
  test('no page of the built site says "licence"', () => {
    const dist = join(process.cwd(), 'dist');
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const name = entry.name;
        const file = join(dir, name);
        if (entry.isDirectory()) {
          if (name === 'pagefind') continue;
          walk(file);
        } else if (/\.(html|xml|json|txt|js|css)$/.test(name) && /licence/i.test(readFileSync(file, 'utf8'))) {
          hits.push(file.slice(dist.length));
        }
      }
    };
    walk(dist);
    expect(hits).toEqual([]);
  });
});
