/**
 * The home page gallery (#projects): a faceted catalogue with a filter rail on wide screens and a
 * bottom sheet on phones, a search box, a live count, removable chips, one flat grid of tiles, URL
 * state, an empty state, keyboard operation, the static fallback and accessibility in both themes.
 */
import { expect, test, type Page } from '@playwright/test';
import { axeViolations, setTheme } from './helpers';

const PROJECTS = 37;
/** Of them in the area "Fractals". */
const FRACTALS = 8;

async function openGallery(page: Page, path = '/') {
  await page.goto(path);
  await page.locator('[data-gallery]').scrollIntoViewIfNeeded();
  await expect(page.locator('[data-gallery][data-ready="true"]')).toBeVisible({ timeout: 15_000 }); // hydration can be slow on a busy machine
}

const tiles = (page: Page) => page.locator('[data-project-card]');
const status = (page: Page) => page.locator('[data-gallery-status]');
const area = (page: Page, id: string) => page.locator(`[data-gallery-filters] [data-area="${id}"]`);
const params = (page: Page) => new URL(page.url()).searchParams;

test.describe('catalogue', () => {
  test('lists every project in one flat grid, ordered by domain, with no per-domain headings', async ({ page }) => {
    await openGallery(page);
    await expect(tiles(page)).toHaveCount(PROJECTS);
    await expect(status(page)).toHaveText(`All ${PROJECTS} projects`);
    await expect(page.getByRole('heading', { level: 2, name: 'Projects' })).toBeVisible();
    await expect(page.locator('[data-gallery]')).toContainText(`All ${PROJECTS} run in your browser`);
    // Tiles' titles are h3s directly under the one h2: there is nothing between them.
    await expect(page.locator('[data-gallery] h3')).toHaveCount(PROJECTS);
    await expect(page.locator('[data-gallery-grid] h2, [data-gallery-grid] section')).toHaveCount(0);
    const hues = await tiles(page).evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-hue'))));
    expect([...hues].sort((a, b) => a - b)).toEqual(hues);
    // Within a domain, by name.
    const byDomain = await tiles(page).evaluateAll((els) =>
      els.map((e) => ({ hue: e.getAttribute('data-hue'), name: e.querySelector('h3')!.textContent!.trim() })),
    );
    for (let i = 1; i < byDomain.length; i++) {
      if (byDomain[i]!.hue === byDomain[i - 1]!.hue) expect(byDomain[i - 1]!.name.localeCompare(byDomain[i]!.name)).toBeLessThanOrEqual(0);
    }
  });

  test('the area rows carry their colour and counts that add up', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openGallery(page);
    const rows = page.locator('[data-gallery-filters] [data-area]:not([data-area="all"])');
    expect(await rows.count()).toBe(11);
    let total = 0;
    for (const row of await rows.all()) {
      await expect(row).toHaveAttribute('data-hue', /^\d+$/);
      total += Number(await row.locator('span').last().textContent());
    }
    expect(total).toBe(PROJECTS);
    await expect(area(page, 'all')).toHaveAttribute('aria-pressed', 'true');
    await expect(area(page, 'fractals')).toContainText('Fractals');
    await expect(area(page, 'discrete-maths')).toContainText('Discrete maths'); // the short label, not the long name
  });

  test('tiles show the domain once, a serif title, a clamped summary and mono languages; only demos are marked', async ({ page }) => {
    await openGallery(page);
    const tile = page.locator('[data-project-card="lorenz-attractor"]');
    await expect(tile.locator('p').first()).toHaveText('Dynamical systems');
    await expect(tile.locator('h3 a')).toHaveAttribute('href', /\/lorenz-attractor\//);
    const fonts = await tile.evaluate((el) => ({
      title: getComputedStyle(el.querySelector('h3')!).fontFamily,
      lang: getComputedStyle(el.querySelector('ul')!.querySelector('li')!).fontFamily,
      clamp: getComputedStyle(el.querySelector('p:nth-of-type(2)')!).webkitLineClamp,
    }));
    expect(fonts.title).toMatch(/Source Serif/i);
    expect(fonts.lang).toMatch(/JetBrains Mono/i);
    expect(fonts.clamp).toBe('2');
    // The 16:10 picture.
    const media = await tile.locator('img, svg').first().evaluate((el) => (el.parentElement as HTMLElement).getBoundingClientRect());
    expect(media.width / media.height).toBeGreaterThan(1.5);
    expect(media.width / media.height).toBeLessThan(1.7);
    // Five live demos carry the marker; nothing says "Interactive" any more.
    await expect(page.locator('[data-badge="demo"]')).toHaveCount(5);
    await expect(page.locator('[data-project-card="fractal-gh"] [data-badge="demo"]')).toBeVisible();
    await expect(page.locator('[data-gallery]').getByText('Interactive', { exact: true })).toHaveCount(0);
  });

  test('a tile is hover and focus coloured by its domain, and never lifts or scales', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openGallery(page);
    const tile = page.locator('[data-project-card="lorenz-attractor"]');
    await tile.scrollIntoViewIfNeeded();
    const before = await tile.boundingBox();
    const resting = await tile.evaluate((el) => getComputedStyle(el).borderTopColor);
    await tile.hover();
    await page.waitForTimeout(300);
    const after = await tile.boundingBox();
    expect(after).toEqual(before);
    expect(await tile.evaluate((el) => getComputedStyle(el).transform)).toBe('none');
    expect(await tile.evaluate((el) => getComputedStyle(el).borderTopColor)).not.toBe(resting);
  });
});

test.describe('filters', () => {
  test('area rows multi-select, switch off again, and "All areas" resets', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openGallery(page);
    await area(page, 'fractals').click();
    await expect(area(page, 'fractals')).toHaveAttribute('aria-pressed', 'true');
    await expect(area(page, 'all')).toHaveAttribute('aria-pressed', 'false');
    await expect(tiles(page)).toHaveCount(FRACTALS);
    await expect(status(page)).toHaveText(`${FRACTALS} of ${PROJECTS} projects`);
    await area(page, 'cryptography').click();
    await expect(tiles(page)).toHaveCount(FRACTALS + 3);
    await expect(status(page)).toHaveText(`${FRACTALS + 3} of ${PROJECTS} projects`);
    for (const hue of await tiles(page).evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('data-hue')))])) expect(['2', '6']).toContain(hue);
    await area(page, 'fractals').click();
    await expect(tiles(page)).toHaveCount(3);
    await area(page, 'fractals').click();
    await area(page, 'all').click();
    await expect(tiles(page)).toHaveCount(PROJECTS);
    await expect(area(page, 'all')).toHaveAttribute('aria-pressed', 'true');
    expect(params(page).has('domain')).toBe(false);
  });

  test('exactly one area shows its header row with a link to the domain page', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openGallery(page);
    await expect(page.locator('[data-domain-head]')).toHaveCount(0);
    await area(page, 'fractals').click();
    const head = page.locator('[data-domain-head="fractals"]');
    await expect(head).toContainText('Fractal geometry');
    await expect(head.getByRole('link', { name: /Domain page/ })).toHaveAttribute('href', '/domains/fractals/');
    await expect(head).toHaveAttribute('data-hue', '2');
    await area(page, 'cryptography').click();
    await expect(page.locator('[data-domain-head]')).toHaveCount(0);
  });

  test('the filters and the URL round trip: ?domain=a,b&lang=&runs=&q= are restored on load and written back', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openGallery(page);
    await area(page, 'fractals').click();
    await area(page, 'cryptography').click();
    await page.locator('input[data-lang="Python"]').check();
    expect(params(page).get('domain')).toBe('fractals,cryptography');
    expect(params(page).get('lang')).toBe('Python');
    const count = await tiles(page).count();
    await page.reload();
    await page.locator('[data-gallery]').scrollIntoViewIfNeeded();
    await expect(page.locator('[data-gallery][data-ready="true"]')).toBeVisible({ timeout: 15_000 });
    await expect(area(page, 'fractals')).toHaveAttribute('aria-pressed', 'true');
    await expect(area(page, 'cryptography')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('input[data-lang="Python"]')).toBeChecked();
    await expect(tiles(page)).toHaveCount(count);
    // The hero links here with ?domain=<id>#projects, a search and a run mode come the same way.
    await openGallery(page, '/?domain=cryptography&q=aes#projects');
    await expect(area(page, 'cryptography')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-gallery-search]')).toHaveValue('aes');
    expect(await tiles(page).count()).toBeGreaterThan(0);
    for (const tile of await tiles(page).all()) await expect(tile.locator('p').first()).toHaveText('Cryptography');
    await openGallery(page, '/?runs=demo,explorer');
    await expect(page.locator('input[data-runs="demo"]')).toBeChecked();
    await expect(page.locator('input[data-runs="explorer"]')).toBeChecked();
    // Unknown values are ignored.
    await openGallery(page, '/?domain=nope&lang=Cobol&runs=x');
    await expect(tiles(page)).toHaveCount(PROJECTS);
  });

  test('"Runs as" and "Language" are plain checkboxes that narrow the grid with live counts', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openGallery(page);
    const demo = page.locator('input[data-runs="demo"]');
    await demo.check();
    await expect(tiles(page)).toHaveCount(5);
    await expect(page.locator('[data-badge="demo"]')).toHaveCount(5);
    expect(params(page).get('runs')).toBe('demo');
    await demo.uncheck();
    await page.locator('input[data-runs="explorer"]').check();
    const explorers = await tiles(page).count();
    expect(explorers).toBeGreaterThan(5);
    await expect(page.locator('[data-project-card="lorenz-attractor"]')).toBeVisible();
    await page.locator('input[data-runs="explorer"]').uncheck();
    await expect(tiles(page)).toHaveCount(PROJECTS);

    // Language: the count beside it is the number of tiles it leaves.
    const python = page.locator('input[data-lang="Python"]');
    const label = python.locator('xpath=ancestor::label');
    const n = Number(await label.locator('span').last().textContent());
    await python.check();
    await expect(tiles(page)).toHaveCount(n);
    for (const li of await page.locator('[data-project-card] ul li:first-child').allTextContents()) expect(li.length).toBeGreaterThan(0);
    // Facets combine: Python and a domain, with the other counts following.
    await area(page, 'fractals').click();
    await expect(tiles(page)).toHaveCount(2);
    await python.uncheck();
    await expect(tiles(page)).toHaveCount(FRACTALS);
    // A language past the first few is behind "Show more" and stays visible once chosen.
    await area(page, 'all').click();
    await page.getByRole('button', { name: /^Show \d+ more$/ }).click();
    await page.locator('input[data-lang="Go"]').check();
    await expect(tiles(page)).toHaveCount(1);
    await expect(page.locator('[data-project-card="physarum"]')).toBeVisible();
  });

  test('search answers as you type, matches names, topics and languages, with Esc to clear', async ({ page }) => {
    await openGallery(page);
    const search = page.locator('[data-gallery-search]');
    await search.pressSequentially('mandel', { delay: 20 });
    const names = await page.locator('[data-project-card] h3').allTextContents();
    expect(names).toEqual(expect.arrayContaining(['Mandelbrot Coloring', 'Mandelbrot Set Explorer']));
    expect(params(page).get('q')).toBe('mandel');
    await search.fill('mandelbrot python');
    await expect(tiles(page)).toHaveCount(1);
    await expect(page.locator('[data-project-card] h3')).toHaveText('Mandelbrot Set Explorer');
    // Concept names are searchable too (not shown on the tile).
    await search.fill('lorenz system');
    await expect(page.locator('[data-project-card="lorenz-attractor"]')).toBeVisible();
    await search.press('Escape');
    await expect(search).toHaveValue('');
    await expect(tiles(page)).toHaveCount(PROJECTS);
  });

  test('active filters show as removable chips, with Clear all, and the count is a polite live region', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openGallery(page);
    await expect(status(page)).toHaveAttribute('role', 'status');
    await expect(status(page)).toHaveAttribute('aria-live', 'polite');
    await expect(page.getByRole('list', { name: 'Active filters' })).toHaveCount(0);
    await area(page, 'fractals').click();
    await page.locator('input[data-lang="Python"]').check();
    await page.locator('[data-gallery-search]').fill('set');
    const chips = page.getByRole('list', { name: 'Active filters' }).getByRole('button');
    await expect(chips).toHaveCount(3);
    await expect(chips.first()).toHaveAccessibleName('Remove filter: Fractals');
    await chips.first().click();
    await expect(area(page, 'fractals')).toHaveAttribute('aria-pressed', 'false');
    await expect(chips).toHaveCount(2);
    await page.getByRole('button', { name: 'Clear all' }).first().click();
    await expect(tiles(page)).toHaveCount(PROJECTS);
    await expect(page.locator('[data-gallery-search]')).toHaveValue('');
    await expect(page.locator('input[data-lang="Python"]')).not.toBeChecked();
    await expect(status(page)).toHaveText(`All ${PROJECTS} projects`);
  });

  test('nothing matching gives an empty state that can be cleared', async ({ page }) => {
    await openGallery(page);
    await page.locator('[data-gallery-search]').fill('zzzz-nothing');
    await expect(tiles(page)).toHaveCount(0);
    await expect(status(page)).toHaveText(`0 of ${PROJECTS} projects`);
    const empty = page.locator('[data-gallery-empty]');
    await expect(empty).toContainText('No project matches');
    await empty.getByRole('button', { name: 'Clear filters' }).click();
    await expect(tiles(page)).toHaveCount(PROJECTS);
    await expect(page.locator('[data-gallery-search]')).toHaveValue('');
    await expect(empty).toHaveCount(0);
    // Filters that exclude each other give the same state.
    await page.setViewportSize({ width: 1440, height: 900 });
    await area(page, 'calculus').click();
    await page.locator('input[data-runs="demo"]').check();
    await expect(page.locator('[data-gallery-empty]')).toBeVisible();
  });
});

test.describe('layout', () => {
  test('at 1440px the rail sits beside a multi-column grid, stays put while it scrolls, and 33 tiles fit in 3,500px', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openGallery(page);
    const rail = page.locator('[data-gallery-filters]');
    await expect(rail).toBeVisible();
    await expect(page.locator('[data-gallery-filters-button]')).toBeHidden();
    const railBox = (await rail.boundingBox())!;
    expect(railBox.width).toBeGreaterThan(220);
    expect(railBox.width).toBeLessThan(280);
    const grid = (await page.locator('[data-gallery-grid]').boundingBox())!;
    expect(grid.x).toBeGreaterThan(railBox.x + railBox.width);
    expect(grid.height, 'grid height').toBeLessThan(3500);
    const xs = await tiles(page).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
    expect(new Set(xs).size).toBeGreaterThanOrEqual(3);
    // Sticky: after scrolling deep into the grid the rail is still in view.
    await page.evaluate(() => {
      const layout = document.querySelector('[data-gallery-filters]')!.parentElement!;
      window.scrollTo(0, layout.getBoundingClientRect().top + window.scrollY + 1200);
    });
    await page.waitForTimeout(200);
    const moved = (await rail.boundingBox())!;
    expect(moved.y).toBeGreaterThanOrEqual(0);
    expect(moved.y).toBeLessThan(200);
  });

  test('on a tablet the rail becomes a Filters button and tiles sit in two columns', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1000 });
    await openGallery(page);
    await expect(page.locator('[data-gallery-filters]')).toBeHidden();
    await expect(page.locator('[data-gallery-filters-button]')).toBeVisible();
    const xs = await tiles(page).evaluateAll((els) => els.slice(0, 6).map((e) => Math.round(e.getBoundingClientRect().left)));
    expect(new Set(xs).size).toBe(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  test('at 390px: search and Filters button side by side, compact one-column tiles, nothing overflows', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const scheme of ['light', 'dark'] as const) {
      await setTheme(page, scheme);
      await openGallery(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `overflow (${scheme})`).toBeLessThanOrEqual(0);
    }
    const search = (await page.locator('[data-gallery-search]').boundingBox())!;
    const button = (await page.locator('[data-gallery-filters-button]').boundingBox())!;
    expect(Math.abs(search.y - button.y)).toBeLessThan(10);
    expect(button.height).toBeGreaterThanOrEqual(44);
    const first = (await tiles(page).first().boundingBox())!;
    expect(first.height).toBeLessThan(180);
    const xs = await tiles(page).evaluateAll((els) => els.slice(0, 5).map((e) => Math.round(e.getBoundingClientRect().left)));
    expect(new Set(xs).size).toBe(1);
  });
});

test.describe('the phone sheet', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('Filters opens a dialog; Esc and Close dismiss it, focus returns, the page does not scroll behind it', async ({ page }) => {
    await openGallery(page);
    const button = page.locator('[data-gallery-filters-button]');
    const sheet = page.getByRole('dialog', { name: 'Filters' });
    await expect(sheet).toHaveCount(0);
    await button.click();
    await expect(sheet).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(sheet.getByRole('button', { name: 'Close' })).toBeFocused();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
    // The sheet holds the same rail.
    await expect(sheet.locator('[data-area]')).toHaveCount(12);
    await expect(sheet.locator('input[data-runs]')).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(button).toBeFocused();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe('hidden');

    await button.click();
    await page.getByRole('dialog', { name: 'Filters' }).getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(button).toBeFocused();
  });

  test('focus stays inside the open sheet, choices apply live, "Show N projects" closes it, chips sit under the search', async ({ page }) => {
    await openGallery(page);
    const button = page.locator('[data-gallery-filters-button]');
    await button.click();
    const sheet = page.getByRole('dialog', { name: 'Filters' });
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      expect(await sheet.evaluate((el) => el.contains(document.activeElement)), `tab ${i}`).toBe(true);
    }
    await sheet.locator('[data-area="fractals"]').click();
    await sheet.locator('[data-area="cryptography"]').click();
    await expect(sheet.getByRole('button', { name: `Show ${FRACTALS + 3} projects` })).toBeVisible();
    await sheet.getByRole('button', { name: `Show ${FRACTALS + 3} projects` }).click();
    await expect(sheet).toHaveCount(0);
    await expect(tiles(page)).toHaveCount(FRACTALS + 3);
    await expect(button).toContainText('2'); // the active count
    const chips = page.getByRole('list', { name: 'Active filters' });
    await expect(chips.getByRole('button')).toHaveCount(2);
    const search = (await page.locator('[data-gallery-search]').boundingBox())!;
    const chipBox = (await chips.boundingBox())!;
    expect(chipBox.y).toBeGreaterThan(search.y);
    // Clicking the scrim closes it as well.
    await button.click();
    await page.mouse.click(195, 20);
    await expect(page.getByRole('dialog', { name: 'Filters' })).toHaveCount(0);
  });
});

test.describe('keyboard', () => {
  test('the rail and the search are operable without a mouse', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openGallery(page);
    await page.locator('[data-gallery-search]').focus();
    await page.keyboard.type('prime');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-gallery-search]')).toHaveValue('');
    await area(page, 'dynamical-systems').focus();
    await expect(area(page, 'dynamical-systems')).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Enter');
    await expect(area(page, 'dynamical-systems')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    await expect(page.locator('[data-gallery-filters] [aria-pressed="true"]')).toHaveCount(2);
    await expect(tiles(page)).toHaveCount(4 + FRACTALS); // Dynamical systems, then Fractals
    // A checkbox takes Space.
    const python = page.locator('input[data-lang="Python"]');
    await python.focus();
    await page.keyboard.press('Space');
    await expect(python).toBeChecked();
    // Removing a chip with the keyboard keeps focus in the page.
    const chip = page.getByRole('list', { name: 'Active filters' }).getByRole('button').first();
    await chip.focus();
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
  });

  test('every tile is one tab stop that reaches its page', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openGallery(page);
    const link = page.locator('[data-project-card="lorenz-attractor"] h3 a');
    await link.focus();
    await expect(link).toBeFocused();
    const outline = await page.locator('[data-project-card="lorenz-attractor"]').evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(outline).toBe('solid');
    expect(await page.locator('[data-project-card] a').count()).toBe(PROJECTS);
  });
});

test.describe('tiles', () => {
  test('every tile links to a page that exists, with a thumbnail from the image pipeline', async ({ page, request }) => {
    await page.goto('/');
    const cards = await tiles(page).all();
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

  test('a tile with a clip plays it only while hovered, never with reduced motion', async ({ page, browser }) => {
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

  test('without JavaScript every project link is in the page and the filters stay out of the way', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 2, name: 'Projects' })).toBeVisible();
    await expect(page.locator('[data-project-card] h3 a[href^="/"]')).toHaveCount(PROJECTS);
    await expect(page.locator('[data-gallery-filters]')).toBeHidden();
    await expect(page.locator('[data-gallery-search]')).toBeHidden();
    await context.close();
  });
});

test.describe('accessibility', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`axe finds nothing serious in the ${scheme} theme, also with filters on`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await setTheme(page, scheme);
      await openGallery(page);
      expect(await axeViolations(page), 'axe').toEqual([]);
      await area(page, 'fractals').click();
      await area(page, 'optimisation').click();
      await page.locator('input[data-lang="Python"]').check();
      await page.locator('[data-gallery-search]').fill('a');
      expect(await axeViolations(page), 'axe (filtered, two areas)').toEqual([]);
      await area(page, 'optimisation').click();
      await expect(page.locator('[data-domain-head]')).toBeVisible();
      expect(await axeViolations(page), 'axe (one area)').toEqual([]);
      await page.locator('[data-gallery-search]').fill('zzzz-nothing');
      expect(await axeViolations(page), 'axe (empty)').toEqual([]);
    });

    test(`axe finds nothing serious in the ${scheme} theme on a phone, with the sheet open`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await setTheme(page, scheme);
      await openGallery(page, '/?domain=fractals');
      expect(await axeViolations(page), 'axe (phone)').toEqual([]);
      await page.locator('[data-gallery-filters-button]').click();
      await expect(page.getByRole('dialog', { name: 'Filters' })).toBeVisible();
      await page.waitForTimeout(300);
      expect(await axeViolations(page), 'axe (sheet)').toEqual([]);
    });
  }
});
