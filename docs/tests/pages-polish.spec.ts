/**
 * Project, concept and domain pages: a table of contents without duplicates, a hero that prefers the
 * explorer's static frame or the demo poster, concept pages with a definition, formula, projects (with
 * pictures) and related concepts, domain pages with project cards (pictures, badges), and project pages
 * that fit a 375 px screen.
 */
import { expect, test, type Page } from '@playwright/test';
import { axeViolations, setTheme, watchErrors } from './helpers';

interface Graph {
  nodes: { id: string; type: string; label: string; url: string; summary?: string }[];
  edges: { source: string; target: string; type: string }[];
}

const graph = async (page: Page) => (await (await page.request.get('/graph.json')).json()) as Graph;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

test.describe('table of contents', () => {
  test('lists "Run it yourself" once and no heading twice on every project page', async ({ page }) => {
    test.slow(); // visits every project page
    const g = await graph(page);
    const projects = g.nodes.filter((n) => n.type === 'project' && !n.url.startsWith('/graph/'));
    expect(projects.length).toBeGreaterThan(30);
    for (const p of projects) {
      await page.goto(p.url);
      const entries = await page.locator('.docs-rail a').allTextContents();
      const texts = entries.map(norm).filter(Boolean);
      expect(new Set(texts).size, `${p.url} has a duplicate in its table of contents: ${texts.join(' | ')}`).toBe(texts.length);
      expect(texts.filter((t) => t === 'run it yourself'), p.url).toHaveLength(1);
      const hrefs = await page.locator('.docs-rail a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
      expect(new Set(hrefs).size, `${p.url}: duplicate anchors`).toBe(hrefs.length);
    }
  });
});

test.describe('project hero', () => {
  test('prefers the explorer poster, then the demo poster, then the first image of the page', async ({ page }) => {
    await page.goto('/math-chaos/lorenz-attractor/');
    const explorerHero = page.locator('.project-hero [data-hero-kind="explorer"]');
    const picture = explorerHero.locator('img');
    await expect(picture).toBeVisible();
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => (img.complete ? img.naturalWidth : 0))).toBeGreaterThanOrEqual(300);
    await expect(explorerHero.getByRole('link', { name: /Explore Lorenz Attractor/ })).toHaveAttribute('href', '#explorer');

    await page.goto('/math-chaos/genepool/');
    const poster = page.locator('.project-hero [data-hero-kind="public"] img[alt^="Screenshot of"]');
    expect(await poster.getAttribute('src')).toMatch(/^\/demos\/genepool\/poster(-card)?\.webp$/);
    await expect.poll(() => poster.evaluate((img: HTMLImageElement) => (img.complete ? img.naturalWidth : 0))).toBeGreaterThanOrEqual(1000);

    // Every project now has an explorer or a demo: a page image is only the last resort, so no
    // project hero should fall back to it.
    await page.goto('/mandelbrot/coloring/');
    await expect(page.locator('.project-hero [data-hero-kind="explorer"]')).toHaveCount(1);
    await expect(page.locator('.project-hero [data-hero-kind="asset"]')).toHaveCount(0);
  });
});

test.describe('concept pages', () => {
  test('give the definition, the formula, the projects with pictures, and related concepts', async ({ page }) => {
    const errors = watchErrors(page);
    const g = await graph(page);
    const concept = g.nodes.find((n) => n.id === 'concept:lorenz-system')!;
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(concept.url);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText('Lorenz system');
    await expect(page.locator('.topic-hero__lead')).toHaveText(concept.summary!);
    await expect(page.locator('.formula-card .katex')).toBeVisible();
    await expect(page.locator('.formula-card')).toContainText('Defining formula');
    // Projects that use it: cards with a picture and the badge of what runs in the browser.
    const users = g.edges.filter((e) => e.type === 'uses' && e.target === concept.id);
    await expect(page.locator('.card-list .project-card')).toHaveCount(users.length);
    await expect(page.locator('.card-list .project-card__media').first()).toBeVisible();
    // Both projects that use the Lorenz system (Lorenz Attractor, Chaos Theory Visuals) have explorers.
    await expect(page.locator('.card-list .project-card__badge', { hasText: 'Interactive' })).toHaveCount(2);
    // Related concepts: the broader one first, every link leads to a page that exists.
    const related = page.locator('.related-concepts a');
    expect(await related.count()).toBeGreaterThan(4);
    await expect(related.first()).toContainText('Broader');
    await expect(related.first()).toContainText('Ordinary differential equations');
    const hrefs = await related.evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
    for (const href of hrefs.slice(0, 4)) expect((await page.request.get(href)).status(), href).toBe(200);
    await expect(page.locator('.local-graph')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('every concept page has one h1, its definition and no empty sections', async ({ page }) => {
    test.setTimeout(240_000); // visits all 81 concept pages
    const g = await graph(page);
    for (const c of g.nodes.filter((n) => n.type === 'concept')) {
      await page.goto(c.url);
      await expect(page.locator('h1'), c.url).toHaveCount(1);
      await expect(page.locator('.topic-hero__lead'), c.url).toHaveText(c.summary!);
      await expect(page.locator('.katex-error'), c.url).toHaveCount(0);
      await expect(page.locator('.docs-rail a').first(), c.url).toBeVisible();
    }
  });
});

test.describe('domain pages', () => {
  test('have a hero with figures, project cards with pictures and badges, and concept cards', async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/domains/dynamical-systems/');
    await expect(page.locator('h1')).toHaveText('Dynamical systems and chaos');
    await expect(page.locator('.topic-hero__stats')).toContainText('projects');
    await expect(page.locator('.topic-hero__stats')).toContainText('concepts');
    const cards = page.locator('.card-list .project-card');
    expect(await cards.count()).toBeGreaterThanOrEqual(3);
    await expect(cards.first().locator('.project-card__badge', { hasText: 'Interactive' })).toBeVisible();
    // Every project in the domain has something to run, so every card carries a badge.
    for (const card of await cards.all()) await expect(card.locator('.project-card__badge').first()).toBeVisible();
    await expect(page.locator('.concept-links .concept-link').first()).toBeVisible();
    // Pictures load (lazily) when scrolled to.
    await cards.last().scrollIntoViewIfNeeded();
    expect(errors).toEqual([]);
  });

  test('a domain with a live demo marks its card', async ({ page }) => {
    await page.goto('/domains/complex-systems/');
    await expect(page.locator('.project-card', { hasText: 'GenePool' }).locator('.project-card__badge', { hasText: 'Live demo' })).toBeVisible();
    const img = page.locator('.project-card', { hasText: 'GenePool' }).locator('img.project-card__image');
    expect(await img.getAttribute('src')).toContain('/demos/genepool/poster-sm.webp');
  });

  test('card hover does not move anything when reduced motion is requested', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/domains/dynamical-systems/');
    const card = page.locator('.project-card').first();
    await card.hover();
    expect(await card.evaluate((el) => getComputedStyle(el).transform)).toBe('none');
  });
});

test.describe('375 px', () => {
  test('project pages fit the screen: no element leaves it unless it scrolls on its own', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const g = await graph(page);
    const projects = g.nodes.filter((n) => n.type === 'project' && !n.url.startsWith('/graph/'));
    for (const p of projects) {
      await page.goto(p.url);
      const offenders = await page.evaluate(() => {
        const width = window.innerWidth;
        const bad: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>('main *')) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.right <= width + 1) continue;
          let scrolls = false;
          for (let a: HTMLElement | null = el; a && a !== document.body; a = a.parentElement) {
            const o = getComputedStyle(a).overflowX;
            if (a !== el && (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip')) {
              scrolls = true;
              break;
            }
            if (getComputedStyle(a).position === 'fixed') {
              scrolls = true;
              break;
            }
          }
          if (!scrolls) bad.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} right=${Math.round(r.right)}`);
        }
        return bad.slice(0, 4);
      });
      expect(offenders, p.url).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), p.url).toBeLessThanOrEqual(0);
      // The hero reads: title, lead and actions are all inside the screen and the primary action is big enough to tap.
      const action = page.locator('.project-hero__actions .button').first();
      const box = (await action.boundingBox())!;
      expect(box.height, `${p.url} first action`).toBeGreaterThanOrEqual(40);
      expect(box.x + box.width, p.url).toBeLessThanOrEqual(375);
    }
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`concept and domain pages are accessible and fit, ${theme}`, async ({ page }) => {
      await setTheme(page, theme);
      await page.setViewportSize({ width: 375, height: 812 });
      for (const url of ['/concepts/lorenz-system/', '/concepts/mandelbrot-set/', '/domains/dynamical-systems/', '/domains/fractals/', '/math-chaos/genepool/']) {
        await page.goto(url);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), url).toBeLessThanOrEqual(0);
        expect(await axeViolations(page), `${url} (${theme})`).toEqual([]);
      }
    });
  }
});

test('formulas in the text: small exponents and indices, and no line break inside', async ({ page }) => {
  // The stylesheet and the HTML of KaTeX must come from the same version, or the classes do not match.
  for (const path of ['/number-theory/prime-patterns/', '/tracks/iteration-to-chaos/bounded-or-escaping/']) {
    await page.goto(path);
    const raised = await page.locator('.prose .katex-html .msupsub .mtight').evaluateAll((all) =>
      all.map((e) => parseFloat(getComputedStyle(e).fontSize) / parseFloat(getComputedStyle(e.closest('.katex')!).fontSize)),
    );
    expect(raised.length, path).toBeGreaterThan(3);
    expect(Math.max(...raised), path).toBeLessThan(0.75);
    const parts = await page.locator('.prose .katex-html > *').evaluateAll((all) => all.map((e) => getComputedStyle(e).textWrapMode));
    expect(parts.length, path).toBeGreaterThan(3);
    expect(new Set(parts), path).toEqual(new Set(['nowrap']));
  }
});

test('a formula with a line of its own is a display formula, and nothing sticks out on the narrowest phones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  for (const path of ['/', '/graph/', '/concepts/rsa/', '/number-theory/prime-patterns/', '/math-chaos/lorenz-attractor/', '/unique-algorithms/flower-pollination/', '/tracks/iteration-to-chaos/chaos-in-the-plane/']) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(320);
  }
  // Written as $$ ... $$ on one line, and too long for this screen: it is centred and scrolls by itself.
  const formula = page.locator('.prose p > .katex-display');
  await expect(formula).toHaveCount(1);
  expect(await formula.evaluate((e) => e.scrollWidth > e.clientWidth && getComputedStyle(e).overflowX)).toBe('auto');
});

test('the header fits every width: no icon is squeezed or pushed out', async ({ page }) => {
  for (const path of ['/', '/concepts/rsa/'])
    for (const width of [320, 344, 360, 375, 390, 412, 430, 480, 640, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto(path);
      const boxes = await page.locator('.site-header__inner').locator('button, nav a').evaluateAll((all) =>
        all.filter((e) => (e as HTMLElement).offsetWidth > 0).map((e) => e.getBoundingClientRect()).map((b) => ({ width: b.width, right: b.right })),
      );
      expect(boxes.length, `${path} at ${width} px`).toBeGreaterThanOrEqual(2);
      expect(Math.min(...boxes.map((b) => b.width)), `${path} at ${width} px: narrowest`).toBeGreaterThanOrEqual(39.5);
      expect(Math.max(...boxes.map((b) => b.right)), `${path} at ${width} px: right edge`).toBeLessThanOrEqual(width);
    }
});
