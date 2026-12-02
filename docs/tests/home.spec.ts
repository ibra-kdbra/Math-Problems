/**
 * The home page: the live hero and its fallbacks, the gallery's place on the page (its own tests live in home-gallery.spec.ts),
 * the featured equations, accessibility, phone width, reduced motion and the first-load budget.
 */
import { expect, test, type Page } from '@playwright/test';
import { axeViolations, setTheme, watchErrors } from './helpers';

const PROJECTS = 33;

/** Fraction of non-transparent pixels of a (WebGL) canvas, read through a 2D copy. */
async function canvasInk(page: Page): Promise<number> {
  return page.evaluate(() => {
    const src = document.querySelector<HTMLCanvasElement>('[data-hero-island] canvas')!;
    const copy = document.createElement('canvas');
    copy.width = 160;
    copy.height = 100;
    const ctx = copy.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(src, 0, 0, copy.width, copy.height);
    const { data } = ctx.getImageData(0, 0, copy.width, copy.height);
    let n = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 8) n++;
    return n / (copy.width * copy.height);
  });
}

async function canvasHash(page: Page): Promise<string> {
  return page.evaluate(() => {
    const src = document.querySelector<HTMLCanvasElement>('[data-hero-island] canvas')!;
    const copy = document.createElement('canvas');
    copy.width = 96;
    copy.height = 60;
    const ctx = copy.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(src, 0, 0, copy.width, copy.height);
    const { data } = ctx.getImageData(0, 0, copy.width, copy.height);
    let h = 0;
    for (let i = 0; i < data.length; i++) h = (h * 31 + data[i]!) | 0;
    return String(h);
  });
}

const heroState = (page: Page) => page.locator('[data-hero-island]');

test.describe('hero', () => {
  test('draws the live attractor, which keeps changing, and can be paused', async ({ page }) => {
    const errors = watchErrors(page);
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' });
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText('Mathematics you can run');
    await expect(heroState(page)).toHaveAttribute('data-hero-state', 'live', { timeout: 15_000 });
    await expect.poll(() => canvasInk(page), { timeout: 10_000 }).toBeGreaterThan(0.01);
    // The poster steps aside for the live picture.
    await expect(page.locator('.hero__poster')).toHaveCSS('opacity', '0', { timeout: 5000 });

    const a = await canvasHash(page);
    await expect.poll(() => canvasHash(page), { timeout: 8000 }).not.toBe(a);

    const toggle = page.getByRole('button', { name: 'Pause the background animation' });
    await toggle.click();
    await expect(heroState(page)).toHaveAttribute('data-hero-state', 'still');
    const frozen = await canvasHash(page);
    await page.waitForTimeout(700);
    expect(await canvasHash(page)).toBe(frozen);
    await page.getByRole('button', { name: 'Play the background animation' }).click();
    await expect(heroState(page)).toHaveAttribute('data-hero-state', 'live');
    expect(errors).toEqual([]);
  });

  test('leans toward the pointer', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');
    await expect(heroState(page)).toHaveAttribute('data-hero-state', 'live', { timeout: 15_000 });
    await page.mouse.move(20, 200);
    await page.waitForTimeout(1500);
    const left = await canvasHash(page);
    await page.mouse.move(1400, 600);
    await page.waitForTimeout(1500);
    expect(await canvasHash(page)).not.toBe(left);
  });

  test('with reduced motion it shows one finished frame and waits for Play', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(heroState(page)).toHaveAttribute('data-hero-state', 'still', { timeout: 15_000 });
    await expect.poll(() => canvasInk(page), { timeout: 10_000 }).toBeGreaterThan(0.01);
    const frame = await canvasHash(page);
    await page.waitForTimeout(800);
    expect(await canvasHash(page)).toBe(frame);
    await page.getByRole('button', { name: 'Play the background animation' }).click();
    await expect(heroState(page)).toHaveAttribute('data-hero-state', 'live');
    await expect.poll(() => canvasHash(page), { timeout: 8000 }).not.toBe(frame);
  });

  test('without WebGL2 the poster stays and nothing breaks', async ({ page }) => {
    const errors = watchErrors(page);
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
        if (kind === 'webgl2' || kind === 'webgl') return null;
        return (original as (...a: unknown[]) => unknown).call(this, kind, ...rest) as never;
      } as typeof original;
    });
    await page.goto('/');
    await expect(heroState(page)).toHaveAttribute('data-hero-state', 'failed', { timeout: 15_000 });
    await expect(page.locator('.hero__poster')).toBeVisible();
    await expect(page.locator('.hero__poster')).not.toHaveCSS('opacity', '0');
    await expect(page.getByRole('button', { name: /background animation/ })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Browse the projects' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('without JavaScript the headline, poster, actions and every project link are in the page', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText('Mathematics you can run');
    await expect(page.locator('.hero__poster')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Browse the projects' })).toHaveAttribute('href', '#projects');
    await expect(page.locator('[data-project-card]')).toHaveCount(PROJECTS);
    await expect(page.locator('[data-project-card] a[href^="/"]')).toHaveCount(PROJECTS);
    await expect(page.locator('.formula')).toHaveCount(3);
    await context.close();
  });
});

test.describe('the rest of the page', () => {
  test('featured equations render with KaTeX and link to their pages', async ({ page, request }) => {
    await page.goto('/');
    const formulas = page.locator('.formula');
    await expect(formulas).toHaveCount(3);
    await expect(page.locator('.formula .katex')).toHaveCount(3);
    await expect(page.locator('.katex-error')).toHaveCount(0);
    for (const href of await formulas.evaluateAll((els) => els.map((e) => e.getAttribute('href')!))) {
      expect((await request.get(href)).status(), href).toBe(200);
    }
    await expect(page.locator('.formula[href="/math-chaos/lorenz-attractor/"]')).toContainText('The Lorenz system');
  });

  test('the domain overview counts every project and the graph teaser links to /graph/', async ({ page }) => {
    await page.goto('/');
    const counts = await page.locator('.domain-card__count').allTextContents();
    expect(counts.length).toBe(11);
    expect(counts.reduce((sum, n) => sum + Number(n), 0)).toBe(PROJECTS);
    await expect(page.locator('a.graph-preview')).toHaveAttribute('href', '/graph/');
  });

  test('the primary actions go where they say', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Browse the projects' }).click();
    await expect(page).toHaveURL(/#projects$/);
    await expect(page.locator('#projects')).toBeInViewport();
    await page.goto('/');
    await expect(page.locator('.hero').getByRole('link', { name: 'Knowledge graph' })).toHaveAttribute('href', '/graph/');
  });
});

test.describe('accessibility and layout', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`axe finds nothing serious in the ${scheme} theme`, async ({ page }) => {
      await setTheme(page, scheme);
      await page.goto('/');
      expect(await axeViolations(page), 'axe').toEqual([]);
    });
  }

  test('at 375px nothing overflows, in either theme', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    for (const scheme of ['light', 'dark'] as const) {
      await setTheme(page, scheme);
      await page.goto('/');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `overflow (${scheme})`).toBeLessThanOrEqual(0);
      expect(await axeViolations(page), `axe (${scheme})`).toEqual([]);
    }
    // The attractor has its own band below the text on a phone.
    const hero = await page.locator('.hero').boundingBox();
    expect(hero!.height).toBeGreaterThan(700);
  });

  test('the page stays light on first load (under 1.5 MB, no external requests)', async ({ page }) => {
    let bytes = 0;
    const external: string[] = [];
    page.on('response', async (r) => {
      const host = new URL(r.url()).hostname;
      if (host !== 'localhost' && host !== '127.0.0.1') external.push(r.url());
      const length = Number(r.headers()['content-length'] ?? 0);
      bytes += length || (await r.body().then((b) => b.length).catch(() => 0));
    });
    await page.goto('/', { waitUntil: 'networkidle' });
    expect(bytes, 'bytes transferred on first load').toBeLessThan(1_500_000);
    expect(external).toEqual([]);
  });

  test('theme switch repaints the hero without errors', async ({ page }) => {
    const errors = watchErrors(page);
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
    await page.goto('/');
    await expect(heroState(page)).toHaveAttribute('data-hero-state', 'live', { timeout: 15_000 });
    await page.locator('[data-theme-toggle]').click(); // system -> light
    await page.locator('[data-theme-toggle]').click(); // light -> dark
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect.poll(() => canvasInk(page), { timeout: 10_000 }).toBeGreaterThan(0.01);
    expect(errors).toEqual([]);
  });
});
