/** Search, navigation drawer, theme switch, table of contents and SEO files (#360, #372, #376, #383). */
import { expect, test } from '@playwright/test';

test.describe('search', () => {
  for (const width of [1280, 375]) {
    test(`returns results for "Lorenz" at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/getting-started/introduction/');
      await page.locator('[data-search-open]').first().click();
      await expect(page.locator('[data-search-dialog]')).toBeVisible();
      await page.fill('[data-search-input]', 'Lorenz');
      const first = page.locator('[data-search-results] a').first();
      await expect(first).toBeVisible();
      await expect(page.locator('[data-search-results]')).toContainText('Lorenz Attractor');
      await Promise.all([page.waitForURL(/\/(math-chaos|concepts)\//), first.click()]);
    });
  }

  test('opens with Ctrl+K and filters by domain', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Control+k');
    await expect(page.locator('[data-search-dialog]')).toBeVisible();
    await expect(page.locator('[data-search-filters]')).toBeVisible();
    await page.selectOption('[data-search-filter="domain"]', 'Fractal geometry');
    await page.fill('[data-search-input]', 'set');
    await expect(page.locator('[data-search-results] a').first()).toBeVisible();
    const metas = await page.locator('.search-hit__meta').allTextContents();
    expect(metas.length).toBeGreaterThan(0);
    for (const m of metas) expect(m).toContain('Fractal geometry');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-search-dialog]')).toBeHidden();
  });
});

test.describe('navigation', () => {
  test('the drawer opens and closes at 375px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/math-chaos/lorenz-attractor/');
    const toggle = page.locator('[data-nav-toggle]');
    await expect(page.locator('#site-nav')).toBeHidden();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#site-nav a[aria-current="page"]')).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await page.keyboard.press('Escape');
    await expect(page.locator('#site-nav')).toBeHidden();
  });

  test('the sidebar groups projects by domain and marks the current page', async ({ page }) => {
    await page.goto('/math-chaos/lorenz-attractor/');
    const group = page.locator('[data-nav-group="dynamical-systems"]');
    await expect(group).toHaveAttribute('open', '');
    await expect(group.locator('a[aria-current="page"]')).toHaveText('Lorenz Attractor');
    await expect(page.locator('#site-nav')).not.toContainText('Stage');
  });

  test('table of contents, project facts and pager', async ({ page }) => {
    await page.goto('/math-chaos/lorenz-attractor/');
    await expect(page.locator('[data-toc] a').first()).toBeVisible();
    await expect(page.locator('.facts')).toContainText('C++');
    await expect(page.locator('.project-hero a', { hasText: 'View source' })).toHaveAttribute(
      'href',
      'https://github.com/ibra-kdbra/Math-Problems/tree/main/Math_Chaos/Lorenz-Attractor',
    );
    await expect(page.locator('a[href="/concepts/lorenz-system/"]').first()).toBeVisible();
    await expect(page.locator('.pager a')).toHaveCount(2);
  });

  test('the theme switch persists without a flash', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    const root = page.locator('html');
    await expect(root).toHaveAttribute('data-theme', 'light');
    await page.locator('[data-theme-toggle]').click(); // system -> light
    await page.locator('[data-theme-toggle]').click(); // light -> dark
    await expect(root).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(root).toHaveAttribute('data-theme', 'dark');
    await page.locator('[data-theme-toggle]').click(); // dark -> system
    await expect(root).toHaveAttribute('data-theme', 'light');
  });
});

test.describe('SEO', () => {
  test('robots.txt, sitemap and structured data', async ({ page, request }) => {
    expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap: https://docs-math.vercel.app/sitemap-index.xml');
    expect((await request.get('/sitemap-index.xml')).status()).toBe(200);
    await page.goto('/math-chaos/lorenz-attractor/');
    const ld = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent()) ?? '{}');
    expect(ld['@type']).toBe('TechArticle');
    expect(ld.about.codeRepository).toContain('/Math_Chaos/Lorenz-Attractor');
    const og = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect((await request.get(new URL(og!).pathname)).status()).toBe(200);
  });
});

test('no request leaves the site', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol.startsWith('http')) external.push(r.url());
  });
  for (const path of ['/', '/math-chaos/lorenz-attractor/', '/graph/', '/getting-started/writing-pages/']) {
    await page.goto(path, { waitUntil: 'networkidle' });
  }
  expect(external).toEqual([]);
});

test('the sorting page stays light', async ({ page }) => {
  let bytes = 0;
  page.on('response', async (r) => {
    const length = Number(r.headers()['content-length'] ?? 0);
    bytes += length;
  });
  await page.goto('/sorting-algorithms/sorting-visualization/', { waitUntil: 'networkidle' });
  expect(bytes, 'bytes transferred on first load').toBeLessThan(1_500_000);
  await expect(page.locator('video')).toHaveCount(10);
});
