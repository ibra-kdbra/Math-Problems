/**
 * The home page: the live hero and its fallbacks, the gallery's place on the page (its own tests live in home-gallery.spec.ts),
 * the featured equations, accessibility, phone width, reduced motion and the first-load budget.
 */
import { expect, test, type Page } from '@playwright/test';
import { axeViolations, setTheme, watchErrors } from './helpers';

const PROJECTS = 40;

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
    await expect(page.locator('.hero').getByRole('link', { name: 'Browse the projects' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('without JavaScript the headline, poster, actions and every project link are in the page', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText('Mathematics you can run');
    await expect(page.locator('.hero__poster')).toBeVisible();
    await expect(page.locator('.hero').getByRole('link', { name: 'Browse the projects' })).toHaveAttribute('href', '#projects');
    await expect(page.locator('[data-project-card]')).toHaveCount(PROJECTS);
    await expect(page.locator('[data-project-card] a[href^="/"]')).toHaveCount(PROJECTS);
    await expect(page.locator('.start')).toHaveCount(3);
    await expect(page.locator('[data-spectrum-segment]')).toHaveCount(12);
    await context.close();
  });
});

test.describe('the rest of the page', () => {
  test('the three start tiles wear their domain, render their equation and link to a page that exists', async ({ page, request }) => {
    await page.goto('/');
    const tiles = page.locator('a.start');
    await expect(tiles).toHaveCount(3);
    await expect(page.locator('.start .katex')).toHaveCount(3);
    await expect(page.locator('.katex-error')).toHaveCount(0);
    // One link per tile, none nested inside it, and each carries its domain.
    await expect(page.locator('.start a')).toHaveCount(0);
    const hues = await tiles.evaluateAll((els) => els.map((e) => e.getAttribute('data-hue')));
    expect(hues).toEqual(['1', '2', '3']);
    for (const href of await tiles.evaluateAll((els) => els.map((e) => e.getAttribute('href')!))) {
      expect((await request.get(href)).status(), href).toBe(200);
    }
    const lorenz = page.locator('.start[href="/math-chaos/lorenz-attractor/"]');
    await expect(lorenz).toContainText('The Lorenz system');
    await expect(lorenz).toContainText('Dynamical systems and chaos');
    await expect(lorenz.getByText('Open the explorer')).toBeVisible();
    await expect(page.getByRole('link', { name: /The Mandelbrot set/ })).toBeVisible();
    await expect(page.locator('.start[data-start="lenia"]')).toContainText('Run the live demo');
    // The tile is tinted with its domain's soft colour, as one solid field.
    const bg = await lorenz.evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(bg).toBe('none');
    const tint = await lorenz.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(tint).not.toBe(await page.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor));
    // Each picture comes from the image pipeline.
    for (const src of await page.locator('.start img').evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).getAttribute('src')))) {
      expect(src).toMatch(/^\/_astro\/.+\.webp$/);
    }
  });

  test('on a wide screen the first tile is the large one, on a phone the tiles stack', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    const [a, b, c] = await page.locator('a.start').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
    expect(a.height).toBeGreaterThan(b.height * 1.6);
    expect(b.left).toBeGreaterThan(a.right);
    expect(c.top).toBeGreaterThan(b.bottom - 1);
    await page.setViewportSize({ width: 390, height: 844 });
    const lefts = await page.locator('a.start').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(1);
  });

  test('the graph teaser links to /graph/ and offers the graph and the concept index', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('a.graph-preview')).toHaveAttribute('href', '/graph/');
    const section = page.locator('[aria-labelledby="graph-title"]');
    await expect(section.getByRole('link', { name: 'Open the graph' })).toHaveAttribute('href', '/graph/');
    await expect(section.getByRole('link', { name: 'Concept index' })).toHaveAttribute('href', '/concepts/');
  });

  test('the quick start has numbered steps, the terminal block with its copy button and a link to the guide', async ({ page }) => {
    await page.goto('/');
    const section = page.locator('[aria-labelledby="quickstart-title"]');
    await expect(section.locator('.steps__item')).toHaveCount(3);
    await expect(section.locator('.code-block')).toContainText('scripts/mp.py run lorenz-attractor');
    await expect(section.getByRole('button', { name: /copy/i })).toBeVisible();
    await expect(section.getByRole('link', { name: /quickstart guide/i })).toHaveAttribute('href', '/getting-started/quickstart/');
  });

  test('the page runs hero, start, projects, graph, quick start, footer in that order', async ({ page }) => {
    await page.goto('/');
    const order = await page.evaluate(() =>
      ['.hero', '[aria-labelledby="start-title"]', '#projects', '[aria-labelledby="graph-title"]', '[aria-labelledby="quickstart-title"]', 'footer.site-footer'].map(
        (s) => document.querySelector(s)!.getBoundingClientRect().top + scrollY,
      ),
    );
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    await expect(page.locator('.domain-card')).toHaveCount(0);
  });

  test('the primary actions go where they say', async ({ page }) => {
    await page.goto('/');
    await page.locator('.hero').getByRole('link', { name: 'Browse the projects' }).click();
    await expect(page).toHaveURL(/#projects$/);
    await expect(page.locator('#projects')).toBeInViewport();
    await page.goto('/');
    await expect(page.locator('.hero').getByRole('link', { name: 'Knowledge graph' })).toHaveAttribute('href', '/graph/');
  });
});

test.describe('domain spectrum', () => {
  test('its segments are as wide as the projects they count, add up to the whole bar and keep the domain order', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    const items = page.locator('.spectrum__item');
    await expect(items).toHaveCount(12);
    const rows = await items.evaluateAll((els) =>
      els.map((e) => ({ count: Number(e.getAttribute('data-count')), hue: Number(e.getAttribute('data-hue')), width: e.getBoundingClientRect().width })),
    );
    expect(rows.reduce((s, r) => s + r.count, 0)).toBe(PROJECTS);
    expect(rows.map((r) => r.hue)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const bar = await page.locator('.spectrum__bar').evaluate((el) => el.getBoundingClientRect().width);
    expect(rows.reduce((s, r) => s + r.width, 0)).toBeCloseTo(bar, 0);
    for (const r of rows) expect(r.width / bar, `domain ${r.hue}`).toBeCloseTo(r.count / PROJECTS, 2);
    // Each segment is filled with its own domain colour.
    const fills = await page
      .locator('.spectrum__segment')
      .evaluateAll((els) => els.map((e) => getComputedStyle(e, '::before').backgroundColor));
    expect(new Set(fills).size).toBe(12);
  });

  test('every segment and legend entry opens the gallery on its domain, with an accessible name', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    const fractals = page.locator('.spectrum__bar').getByRole('link', { name: 'Fractal geometry, 9 projects' });
    await expect(fractals).toHaveAttribute('href', '/?domain=fractals#projects');
    await expect(page.locator('.spectrum__bar').getByRole('link', { name: 'Number theory and algebra, 2 projects' })).toBeVisible();
    for (const seg of await page.locator('[data-spectrum-segment]').all()) {
      const id = await seg.getAttribute('data-spectrum-segment');
      await expect(seg).toHaveAttribute('href', `/?domain=${id}#projects`);
      expect(await seg.getAttribute('aria-label')).toMatch(/, \d+ projects?$/);
      await expect(page.locator(`[data-spectrum-key="${id}"]`)).toHaveAttribute('href', `/?domain=${id}#projects`);
    }
    // The legend shows a short label and the count.
    await expect(page.locator('[data-spectrum-key="fractals"]')).toHaveText(/Fractals\s*9/);
  });

  test('following a segment filters the gallery to that domain', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.getByRole('link', { name: 'Cryptography, 3 projects' }).click();
    await expect(page).toHaveURL(/domain=cryptography#projects$/);
    await expect(page.locator('[data-gallery][data-ready="true"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-gallery-filters] [data-area="cryptography"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('on a phone the legend gives way to a one-line summary, and the bar stays within the screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.locator('.spectrum__legend')).toBeHidden();
    await expect(page.locator('.spectrum__total')).toHaveText('40 projects in 12 areas');
    const bar = await page.locator('.spectrum__bar').boundingBox();
    expect(bar!.x).toBeGreaterThanOrEqual(0);
    expect(bar!.x + bar!.width).toBeLessThanOrEqual(390);
    // Every segment is still a target of at least 40px in height.
    for (const h of await page.locator('.spectrum__segment').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) {
      expect(h).toBeGreaterThanOrEqual(40);
    }
  });

  test('"run" is set in the headline\'s own ink, with no gradient text', async ({ page }) => {
    await page.goto('/');
    const [em, h1] = await Promise.all([
      page.locator('.hero__title em').evaluate((el) => ({ color: getComputedStyle(el).color, style: getComputedStyle(el).fontStyle, bg: getComputedStyle(el).backgroundImage })),
      page.locator('.hero__title').evaluate((el) => getComputedStyle(el).color),
    ]);
    expect(em.color).toBe(h1);
    expect(em.style).toBe('italic');
    expect(em.bg).toBe('none');
  });

  test('"Start here" is a quiet link and the primary action is the only filled button', async ({ page }) => {
    await page.goto('/');
    const start = page.locator('.hero').getByRole('link', { name: 'Start here' });
    await expect(start).toHaveAttribute('href', '/getting-started/introduction/');
    await expect(start).not.toHaveClass(/button/);
    await expect(page.locator('.hero .button--primary')).toHaveCount(1);
  });
});

test.describe('footer', () => {
  const COLUMNS = ['areas', 'explore', 'guides', 'project'];

  test('shows the line, the counts from the data and every link, on the home page and under a docs page', async ({ page, request }) => {
    for (const path of ['/', '/getting-started/quickstart/']) {
      await page.goto(path);
      const footer = page.locator('footer.site-footer');
      await expect(footer.locator('.site-footer__tagline')).toHaveText('Mathematics you can run.');
      await expect(footer.locator('[data-footer-stats]')).toHaveText('40 projects · 104 concepts · 12 domains');
      await expect(footer.getByRole('link', { name: 'MIT License' })).toHaveAttribute('href', /github\.com\/ibra-kdbra\/Math-Problems\/blob\/main\/LICENSE$/);
      await expect(footer).toContainText('© 2026 ibra-kdbra');
      await expect(footer).toContainText('Original work under the MIT License');
      await expect(footer.getByRole('link', { name: 'Repository' })).toHaveAttribute('href', /github\.com\/ibra-kdbra\/Math-Problems$/);
      await expect(footer.getByRole('link', { name: 'Report an issue' })).toHaveAttribute('href', /\/issues$/);
      await expect(footer.getByRole('link', { name: 'Contributing guide' })).toHaveAttribute('href', /\/blob\/main\/CONTRIBUTING\.md$/);
      await expect(footer.getByRole('link', { name: 'Back to top' })).toBeVisible();
      for (const name of ['Projects', 'Knowledge graph', 'Concept index', 'Introduction', 'Quickstart', 'The Math-Problems Journey', 'Writing pages']) {
        await expect(footer.getByRole('link', { name, exact: true })).toBeVisible();
      }
    }
    // The closing band (home page only): the two actions go where they say.
    await page.goto('/');
    const band = page.locator('footer.site-footer[data-variant="full"]');
    await expect(band.getByRole('link', { name: 'Browse the projects' })).toHaveAttribute('href', '/#projects');
    await expect(band.getByRole('link', { name: 'Source on GitHub' })).toHaveAttribute('href', /github\.com\/ibra-kdbra\/Math-Problems$/);
    await expect(band.locator('.site-footer__strip li')).toHaveCount(12);
    await page.goto('/getting-started/quickstart/');
    await expect(page.locator('footer.site-footer[data-variant="docs"]')).toHaveCount(1);
    await expect(page.locator('footer.site-footer .site-footer__actions')).toHaveCount(0);
    // Internal links resolve.
    await page.goto('/');
    const internal = await page
      .locator('footer.site-footer a[href^="/"]')
      .evaluateAll((els) => [...new Set(els.map((e) => (e as HTMLAnchorElement).getAttribute('href')!.split('#')[0]!))]);
    for (const href of internal) expect((await request.get(href)).status(), href).toBe(200);
  });

  test('the areas column lists the twelve domains with their colours and links to their pages', async ({ page, request }) => {
    await page.goto('/');
    const items = page.locator('footer [data-footer-col="areas"] li');
    await expect(items).toHaveCount(12);
    const rows = await items.evaluateAll((els) =>
      els.map((e) => ({
        hue: e.getAttribute('data-hue'),
        href: e.querySelector('a')!.getAttribute('href')!,
        label: e.textContent!.trim(),
        dot: getComputedStyle(e.querySelector('.site-footer__dot')!).backgroundColor,
      })),
    );
    expect(new Set(rows.map((r) => r.dot)).size).toBe(12);
    expect(rows[1]).toMatchObject({ href: '/domains/fractals/', label: 'Fractals' });
    expect(rows[9]!.label).toBe('Geometry & graphics');
    for (const r of rows) expect((await request.get(r.href)).status(), r.href).toBe(200);
  });

  test('at 1440px the columns sit side by side; at 768px the areas lead and three columns follow; at 375px they stack, without overflow', async ({ page }) => {
    const lefts = async () =>
      page.evaluate(
        (cols) => cols.map((c) => Math.round(document.querySelector(`footer [data-footer-col="${c}"]`)!.getBoundingClientRect().left)),
        COLUMNS,
      );
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    const wide = await lefts();
    expect(new Set(wide).size).toBe(4);
    expect(wide).toEqual([...wide].sort((a, b) => a - b));
    expect(await overflow()).toBeLessThanOrEqual(0);

    await page.setViewportSize({ width: 768, height: 900 });
    const tablet = await lefts();
    expect(new Set(tablet).size).toBe(3);
    expect(await overflow()).toBeLessThanOrEqual(0);

    await page.setViewportSize({ width: 375, height: 812 });
    const phone = await lefts();
    expect(new Set(phone).size).toBe(1);
    expect(await overflow()).toBeLessThanOrEqual(0);
    // Everything still fits inside the screen, and every link is a 40px target.
    const boxes = await page.locator('footer.site-footer .site-footer__list a').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
    for (const b of boxes) {
      expect(b.right).toBeLessThanOrEqual(375.5);
      expect(b.height).toBeGreaterThanOrEqual(39.5);
    }
  });

  test('a docs page keeps the footer in the content column, right of the sidebar, in both themes, with nothing serious from axe', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const scheme of ['light', 'dark'] as const) {
      await setTheme(page, scheme);
      await page.goto('/math-chaos/lorenz-attractor/');
      const footer = page.locator('footer.site-footer');
      await footer.scrollIntoViewIfNeeded();
      const [f, s, vw] = await Promise.all([
        footer.boundingBox(),
        page.locator('.sidebar').boundingBox(),
        page.evaluate(() => document.documentElement.clientWidth),
      ]);
      expect(f!.x).toBeGreaterThanOrEqual(s!.x + s!.width);
      expect(f!.x + f!.width).toBeLessThanOrEqual(vw);
      await expect(footer).toHaveCSS('border-top-width', '1px');
      expect(await axeViolations(page), `axe (${scheme})`).toEqual([]);
    }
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
