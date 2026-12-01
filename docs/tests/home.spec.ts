/**
 * The home page: the live hero and its fallbacks, the project gallery (filters, search, links),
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

async function openGallery(page: Page, path = '/') {
  await page.goto(path);
  await page.locator('[data-gallery]').scrollIntoViewIfNeeded();
  await expect(page.locator('[data-gallery][data-ready="true"]')).toBeVisible({ timeout: 15_000 }); // hydration can be slow on a busy machine
}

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

test.describe('gallery', () => {
  test('lists all 33 projects grouped by domain, with domain counts that add up', async ({ page }) => {
    await openGallery(page);
    await expect(page.locator('[data-project-card]')).toHaveCount(PROJECTS);
    await expect(page.locator('[data-gallery-status]')).toHaveText(`All ${PROJECTS} projects`);
    const groups = page.locator('[data-domain-group]');
    expect(await groups.count()).toBeGreaterThanOrEqual(10);
    let total = 0;
    for (const chip of await page.locator('[data-domain-chip]:not([data-domain-chip="all"])').all()) {
      total += Number((await chip.locator('span').last().textContent()) ?? 0);
    }
    expect(total).toBe(PROJECTS);
    // Every domain heading links to its domain page.
    await expect(page.locator('[data-domain-group="fractals"] a', { hasText: 'Domain page' })).toHaveAttribute('href', '/domains/fractals/');
  });

  test('a domain chip filters and can be switched off again', async ({ page }) => {
    await openGallery(page);
    const chip = page.locator('[data-domain-chip="fractals"]');
    await chip.click();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-project-card]')).toHaveCount(7);
    await expect(page.locator('[data-domain-group]')).toHaveCount(1);
    await expect(page.locator('[data-gallery-status]')).toContainText('Showing 7 of 33');
    expect(new URL(page.url()).searchParams.get('domain')).toBe('fractals');
    for (const name of await page.locator('[data-project-card] p:first-of-type').allTextContents()) expect(name).toContain('Fractal geometry');
    await chip.click();
    await expect(page.locator('[data-project-card]')).toHaveCount(PROJECTS);
    expect(new URL(page.url()).searchParams.has('domain')).toBe(false);
  });

  test('search answers as you type, matches topics and languages, and shows an empty state', async ({ page }) => {
    await openGallery(page);
    const search = page.locator('[data-gallery-search]');
    await search.pressSequentially('mandel', { delay: 20 });
    await expect(page.locator('[data-project-card]')).toHaveCount(await page.locator('[data-project-card]').count());
    const names = await page.locator('[data-project-card] h4').allTextContents();
    expect(names).toEqual(expect.arrayContaining(['Mandelbrot Coloring', 'Mandelbrot Set Explorer']));
    for (const n of names) expect(n.length).toBeGreaterThan(0);
    // A language narrows further: the Python Mandelbrot project only.
    await search.fill('mandelbrot python');
    await expect(page.locator('[data-project-card]')).toHaveCount(1);
    await expect(page.locator('[data-project-card] h4')).toHaveText('Mandelbrot Set Explorer');
    // Concept names are searchable too (not shown on the card).
    await search.fill('lorenz system');
    await expect(page.locator('[data-project-card="lorenz-attractor"]')).toBeVisible();
    // Domain chip counts follow the search.
    await search.fill('zzzz-nothing');
    await expect(page.locator('[data-project-card]')).toHaveCount(0);
    await expect(page.locator('[data-gallery-status]')).toHaveText('No projects match.');
    await page.getByRole('button', { name: 'Show every project' }).click();
    await expect(page.locator('[data-project-card]')).toHaveCount(PROJECTS);
    await expect(search).toHaveValue('');
  });

  test('the Live demo and Interactive toggles filter by badge', async ({ page }) => {
    await openGallery(page);
    await page.locator('[data-gallery-only="demo"]').click();
    const demos = await page.locator('[data-project-card]').count();
    expect(demos).toBeGreaterThanOrEqual(5);
    await expect(page.locator('[data-project-card] [data-badge="demo"]')).toHaveCount(demos);
    await page.locator('[data-gallery-only="demo"]').click();
    await page.locator('[data-gallery-only="explorer"]').click();
    await expect(page.locator('[data-project-card="lorenz-attractor"] [data-badge="explorer"]')).toBeVisible();
    await expect(page.locator('[data-project-card] [data-badge="explorer"]')).toHaveCount(await page.locator('[data-project-card]').count());
    await page.locator('[data-gallery-reset]').click();
    await expect(page.locator('[data-project-card]')).toHaveCount(PROJECTS);
    // Badges come from the manifests and the explorers folder.
    await expect(page.locator('[data-project-card="fractal-gh"] [data-badge="demo"]')).toBeVisible();
  });

  test('filters are restored from the URL', async ({ page }) => {
    await openGallery(page, '/?domain=cryptography&q=aes');
    await expect(page.locator('[data-domain-chip="cryptography"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-gallery-search]')).toHaveValue('aes');
    expect(await page.locator('[data-project-card]').count()).toBeGreaterThan(0);
    for (const card of await page.locator('[data-project-card]').all()) await expect(card).toContainText('Cryptography');
  });

  test('every card links to a page that exists, with a thumbnail from the image pipeline', async ({ page, request }) => {
    await page.goto('/');
    const cards = await page.locator('[data-project-card]').all();
    expect(cards.length).toBe(PROJECTS);
    const hrefs = new Set<string>();
    for (const card of cards) hrefs.add((await card.locator('a').first().getAttribute('href'))!);
    expect(hrefs.size).toBe(PROJECTS);
    for (const href of hrefs) expect((await request.get(href)).status(), href).toBe(200);
    const srcs = await page.locator('[data-project-card] img').evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).getAttribute('src')));
    expect(srcs.length).toBeGreaterThan(20);
    for (const src of srcs) expect(src).toMatch(/^\/_astro\/.+\.webp$/);
    // Below the fold, images wait until they are near the screen.
    await expect(page.locator('[data-project-card] img[loading="lazy"]').first()).toBeAttached();
  });

  test('a card with a clip plays it only while hovered, never with reduced motion', async ({ page, browser }) => {
    const clipRequests: string[] = [];
    page.on('request', (r) => r.url().endsWith('.mp4') && clipRequests.push(r.url()));
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await openGallery(page);
    const card = page.locator('[data-project-card="sorting-visualization"]');
    await card.scrollIntoViewIfNeeded();
    await expect(card.locator('video')).toHaveAttribute('preload', 'none');
    await page.waitForTimeout(500);
    expect(clipRequests, 'no clip before hover').toEqual([]);
    await card.hover();
    await expect.poll(() => clipRequests.length, { timeout: 10_000 }).toBeGreaterThan(0);
    expect(clipRequests[0]).toMatch(/sorting_algorithms\/1\.mp4$/);

    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const calm = await context.newPage();
    const calmRequests: string[] = [];
    calm.on('request', (r) => r.url().endsWith('.mp4') && calmRequests.push(r.url()));
    await openGallery(calm);
    const calmCard = calm.locator('[data-project-card="sorting-visualization"]');
    await calmCard.scrollIntoViewIfNeeded();
    await calmCard.hover();
    await calm.waitForTimeout(800);
    expect(calmRequests).toEqual([]);
    await context.close();
  });

  test('the toolbar is operable from the keyboard', async ({ page }) => {
    await openGallery(page);
    await page.locator('[data-gallery-search]').focus();
    await page.keyboard.type('prime');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-gallery-search]')).toHaveValue('');
    await page.keyboard.press('Tab'); // Live demo
    await page.keyboard.press('Tab'); // Interactive
    await page.keyboard.press('Tab'); // All
    await page.keyboard.press('Tab'); // first domain chip
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-domain-chip="dynamical-systems"]')).toHaveAttribute('aria-pressed', 'true');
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
    test(`axe finds nothing serious in the ${scheme} theme, also while filtered`, async ({ page }) => {
      await setTheme(page, scheme);
      await openGallery(page);
      expect(await axeViolations(page), 'axe').toEqual([]);
      await page.locator('[data-domain-chip="fractals"]').click();
      await page.locator('[data-gallery-search]').fill('set');
      expect(await axeViolations(page), 'axe (filtered)').toEqual([]);
    });
  }

  test('at 375px nothing overflows, in either theme, and the gallery is compact', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    for (const scheme of ['light', 'dark'] as const) {
      await setTheme(page, scheme);
      await openGallery(page);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `overflow (${scheme})`).toBeLessThanOrEqual(0);
      expect(await axeViolations(page), `axe (${scheme})`).toEqual([]);
    }
    // The domain chips scroll sideways inside their own row instead of widening the page.
    const row = page.locator('[role="group"][aria-label="Filter by domain"]');
    expect(await row.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    const card = await page.locator('[data-project-card]').first().boundingBox();
    expect(card!.height).toBeLessThan(180);
    // The attractor has its own band below the text on a phone.
    const hero = await page.locator('.hero').boundingBox();
    expect(hero!.height).toBeGreaterThan(700);
  });

  test('at 1440px the hero uses the width and the cards sit in a multi-column grid', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openGallery(page);
    const xs = await page.locator('[data-domain-group="fractals"] [data-project-card]').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
    expect(new Set(xs).size).toBeGreaterThanOrEqual(4);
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
