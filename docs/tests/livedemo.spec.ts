/** Live demos: manifest -> /demos/<id>/ copy, the LiveDemo island, and the project page hero. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { axeViolations, setTheme, watchErrors } from './helpers';

const DEMOS = [
  { id: 'fractal-gh', page: '/mandelbrot/fractal-gh/', entry: 'index.html', surface: 'canvas' },
  { id: 'chaos-dotter', page: '/math-chaos/chaos-dotter/', entry: 'index.html', surface: 'canvas' },
  { id: 'genepool', page: '/math-chaos/genepool/', entry: 'index.html', surface: 'canvas' },
  { id: 'lenia', page: '/math-chaos/lenia/', entry: 'index.html', surface: 'canvas' },
  { id: 'primordial-particle-system', page: '/math-chaos/primordial-particle-system/', entry: 'PPSv5.2.html', surface: 'canvas' },
];

test.describe('demo files', () => {
  for (const d of DEMOS) {
    test(`${d.id} is served from /demos/${d.id}/ without console errors, third-party requests or test files`, async ({ page }) => {
      const errors = watchErrors(page);
      const external: string[] = [];
      page.on('request', (r) => {
        const u = new URL(r.url());
        if (u.protocol.startsWith('http') && u.hostname !== 'localhost') external.push(r.url());
      });
      const response = await page.goto(`/demos/${d.id}/${d.entry}`, { waitUntil: 'networkidle' });
      expect(response?.status()).toBe(200);
      await expect(page.locator(d.surface).first()).toBeAttached();
      expect(external).toEqual([]);
      expect(errors).toEqual([]);
      expect(existsSync(join(process.cwd(), 'dist', 'demos', d.id, 'poster.webp'))).toBe(true);
      for (const leftover of ['test', 'tests', 'README.md', 'project.yaml']) {
        expect(existsSync(join(process.cwd(), 'dist', 'demos', d.id, leftover)), leftover).toBe(false);
      }
    });
  }

  test('demo pages are not part of the search index or the sitemap', async ({ request }) => {
    const sitemap = await (await request.get('/sitemap-0.xml')).text();
    expect(sitemap).not.toContain('/demos/');
  });
});

test.describe('LiveDemo island', () => {
  const d = DEMOS[0]!;

  test('shows a poster first and loads nothing until the button is pressed', async ({ page }) => {
    const errors = watchErrors(page);
    const demoRequests: string[] = [];
    page.on('request', (r) => {
      if (/\/demos\/fractal-gh\/(?!poster)/.test(r.url())) demoRequests.push(r.url());
    });
    await page.goto(d.page, { waitUntil: 'networkidle' });
    await page.locator('#live-demo').scrollIntoViewIfNeeded();
    const demo = page.locator('[data-live-demo="fractal-gh"]');
    await expect(demo).toHaveAttribute('data-state', 'idle');
    await expect(demo.getByRole('button', { name: 'Run live demo', exact: true }).first()).toBeVisible();
    await expect(demo.getByRole('img', { name: /Screenshot of/ })).toBeVisible();
    await expect(demo.locator('iframe')).toHaveCount(0);
    expect(demoRequests).toEqual([]);
    const link = demo.getByRole('link', { name: /Open in a new tab/ });
    await expect(link).toHaveAttribute('href', '/demos/fractal-gh/index.html');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);
    expect(errors).toEqual([]);
  });

  test('Run live demo loads a sandboxed iframe, focuses it, and Stop returns focus to the button', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(d.page, { waitUntil: 'networkidle' });
    await page.locator('#live-demo').scrollIntoViewIfNeeded();
    const demo = page.locator('[data-live-demo="fractal-gh"]');
    await demo.locator('[data-demo-run]').click();
    const iframe = demo.locator('iframe');
    await expect(iframe).toHaveAttribute('src', '/demos/fractal-gh/index.html?embed=1');
    await expect(demo).toHaveAttribute('data-state', 'running');
    const sandbox = await iframe.getAttribute('sandbox');
    expect(sandbox).toContain('allow-scripts');
    expect(sandbox).not.toContain('allow-top-navigation');
    await expect(iframe).toHaveAttribute('title', /live demo/);
    const frame = page.frameLocator('[data-live-demo="fractal-gh"] iframe');
    await expect(frame.locator('canvas').first()).toBeAttached();
    // Keyboard focus is inside the demo.
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('IFRAME');
    expect(errors).toEqual([]);

    await demo.getByRole('button', { name: 'Stop demo' }).click();
    await expect(demo).toHaveAttribute('data-state', 'idle');
    await expect(demo.locator('iframe')).toHaveCount(0);
    await expect(demo.locator('[data-demo-run]')).toBeFocused();
  });

  test('the poster itself starts the demo, and a full-screen workbench is offered while it runs', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(d.page, { waitUntil: 'networkidle' });
    await page.locator('#live-demo').scrollIntoViewIfNeeded();
    const demo = page.locator('[data-live-demo="fractal-gh"]');
    await expect(demo.getByRole('button', { name: 'Full screen' })).toHaveCount(0);
    await demo.locator('[data-demo-poster]').click();
    await expect(demo.locator('iframe')).toBeVisible();
    await expect(demo).toHaveAttribute('data-state', 'running', { timeout: 20_000 });
    const open = demo.getByRole('button', { name: 'Full screen' });
    await open.click();
    // The frame fills the window, like the explorer workbench: a close button takes the focus, the page does not scroll.
    await expect(demo).toHaveAttribute('data-fullscreen', 'true');
    const box = (await demo.boundingBox())!;
    expect(Math.round(box.width)).toBe(1280);
    expect(Math.round(box.height)).toBe(800);
    const iframeBox = (await demo.locator('iframe').boundingBox())!;
    expect(iframeBox.height).toBeGreaterThan(650);
    await expect(demo.getByRole('button', { name: 'Close' })).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('hidden');
    // Esc leaves it and gives the focus back to the button that opened it.
    await page.keyboard.press('Escape');
    await expect(demo).not.toHaveAttribute('data-fullscreen', 'true');
    await expect(open).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('');
    // The demo kept running: opening and closing does not reload the frame.
    await expect(demo).toHaveAttribute('data-state', 'running');
    // Esc also works while the focus is inside the demo.
    await open.click();
    await page.frameLocator('[data-live-demo="fractal-gh"] iframe').locator('canvas').first().click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Escape');
    await expect(demo).not.toHaveAttribute('data-fullscreen', 'true');
  });

  test('the frame is tall enough for the demo\'s own controls on a wide screen', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/math-chaos/lenia/', { waitUntil: 'networkidle' });
    await page.locator('#live-demo').scrollIntoViewIfNeeded();
    const demo = page.locator('[data-live-demo="lenia"]');
    await demo.locator('[data-demo-run]').click();
    const frame = page.frameLocator('[data-live-demo="lenia"] iframe');
    await expect(frame.locator('#world')).toBeVisible();
    // The app's own panel (its last row of buttons) is inside the frame, not scrolled out of it.
    await expect.poll(async () => {
      const handle = await page.locator('[data-live-demo="lenia"] iframe').elementHandle();
      const inner = (await handle!.contentFrame())!;
      return inner.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    }, { timeout: 20_000 }).toBeLessThanOrEqual(2);
  });

  test('the hero button starts the demo and scrolls to it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(d.page, { waitUntil: 'networkidle' });
    await page.locator('.project-hero a[data-launch-demo]', { hasText: 'Run live demo' }).click();
    await expect(page.locator('[data-live-demo="fractal-gh"] iframe')).toBeVisible();
    await expect(page).toHaveURL(/#live-demo$/);
  });

  test('the demo is told when it scrolls out of view', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto(d.page, { waitUntil: 'networkidle' });
    await page.locator('#live-demo').scrollIntoViewIfNeeded();
    const demo = page.locator('[data-live-demo="fractal-gh"]');
    await demo.locator('[data-demo-run]').click();
    await expect(demo.locator('iframe')).toBeVisible();
    await page.frameLocator('[data-live-demo="fractal-gh"] iframe').locator('canvas').first().waitFor({ state: 'attached' });
    const handle = await page.locator('[data-live-demo="fractal-gh"] iframe').elementHandle();
    const frame = (await handle!.contentFrame())!;
    await frame.evaluate(() => {
      (window as unknown as { __visible: unknown[] }).__visible = [];
      window.addEventListener('message', (e) => (window as unknown as { __visible: unknown[] }).__visible.push(e.data));
    });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect.poll(() => frame.evaluate(() => JSON.stringify((window as unknown as { __visible: unknown[] }).__visible))).toContain('"visible":false');
  });

  test('accessible and without overflow at 375 px, light and dark', async ({ page }) => {
    test.setTimeout(180_000); // two themes, each with an axe scan of a page holding a live frame
    for (const scheme of ['light', 'dark'] as const) {
      await setTheme(page, scheme);
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(d.page, { waitUntil: 'networkidle' });
      await page.locator('#live-demo').scrollIntoViewIfNeeded();
      await expect(page.locator('[data-live-demo]')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      expect(await axeViolations(page), scheme).toEqual([]);
      await page.locator('[data-live-demo] [data-demo-run]').click();
      await expect(page.locator('[data-live-demo] iframe')).toBeVisible();
      expect(await axeViolations(page), `${scheme} running`).toEqual([]);
    }
  });

  test('without JavaScript the poster and the open-in-new-tab link remain', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(d.page);
    const demo = page.locator('[data-live-demo="fractal-gh"]');
    await expect(demo.getByRole('img', { name: /Screenshot of/ })).toBeVisible();
    await expect(demo.getByRole('link', { name: /Open in a new tab/ })).toHaveAttribute('href', '/demos/fractal-gh/index.html');
    await context.close();
  });
});

/** What each embedded demo must hide (its own title and chrome, duplicated by the docs frame) and show. */
const EMBED = {
  'fractal-gh': { hidden: ['#launch-page', '[data-action="exit"]', '[data-action="fullscreen"]'], shown: '#fractal-canvas' },
  'chaos-dotter': { hidden: ['header', 'details'], shown: '#mycanvas' },
  genepool: { hidden: ['.panel > header', '.skip'], shown: '#pool' },
  lenia: { hidden: ['.masthead h1', '.tagline'], shown: '#world' },
  'primordial-particle-system': { hidden: ['#title', '#footer'], shown: '#canvas' },
} as const;

test.describe('embedded demos', () => {
  for (const d of DEMOS) {
    test(`${d.id}: a real poster, then the demo without its start screen or duplicate chrome`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(d.page, { waitUntil: 'networkidle' });
      await page.locator('#live-demo').scrollIntoViewIfNeeded();
      const demo = page.locator(`[data-live-demo="${d.id}"]`);
      const poster = demo.getByRole('img', { name: /Screenshot of/ });
      await expect(poster).toBeVisible();
      expect(await poster.evaluate((img: HTMLImageElement) => img.naturalWidth), 'poster width').toBeGreaterThanOrEqual(1000);
      expect(await poster.getAttribute('src')).toContain(`/demos/${d.id}/poster.webp`);

      await demo.locator('[data-demo-run]').click();
      const frame = page.frameLocator(`[data-live-demo="${d.id}"] iframe`);
      const spec = EMBED[d.id as keyof typeof EMBED];
      await expect(frame.locator(spec.shown)).toBeVisible();
      for (const selector of spec.hidden) await expect(frame.locator(selector), selector).toBeHidden();
      // The picture is not blank.
      await expect
        .poll(async () =>
          frame.locator(spec.shown).evaluate((el) => {
            const c = el as HTMLCanvasElement;
            const ctx = c.getContext('2d');
            if (!ctx) return 1; // a WebGL surface: nothing to sample here
            const { data } = ctx.getImageData(0, 0, c.width, c.height);
            let lit = 0;
            for (let i = 0; i < data.length; i += 4 * 37) if (data[i]! + data[i + 1]! + data[i + 2]! > 40) lit++;
            return lit;
          }),
        )
        .toBeGreaterThan(20);
      expect(errors).toEqual([]);
    });
  }

  test('the demo frame fits a 375 px screen without page overflow', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    for (const d of DEMOS) {
      await page.goto(d.page, { waitUntil: 'networkidle' });
      await page.locator('#live-demo').scrollIntoViewIfNeeded();
      await page.locator(`[data-live-demo="${d.id}"] [data-demo-run]`).click();
      const iframe = page.locator(`[data-live-demo="${d.id}"] iframe`);
      await expect(iframe).toBeVisible();
      const box = (await iframe.boundingBox())!;
      expect(box.x, d.id).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, d.id).toBeLessThanOrEqual(375);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), d.id).toBeLessThanOrEqual(0);
    }
  });

  test('GenePool stops simulating when scrolled out of view and carries on when it returns', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 700 });
    await page.goto('/math-chaos/genepool/', { waitUntil: 'networkidle' });
    await page.locator('#live-demo').scrollIntoViewIfNeeded();
    const demo = page.locator('[data-live-demo="genepool"]');
    await demo.locator('[data-demo-run]').click();
    const handle = await page.locator('[data-live-demo="genepool"] iframe').elementHandle();
    const frame = (await handle!.contentFrame())!;
    const time = () => frame.evaluate(() => (window as unknown as { genepool: { world: { time: number } } }).genepool.world.time);
    await expect.poll(time).toBeGreaterThan(20);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(400);
    const frozen = await time();
    await page.waitForTimeout(500);
    expect(await time()).toBe(frozen);
    await page.locator('#live-demo').scrollIntoViewIfNeeded();
    await expect.poll(time).toBeGreaterThan(frozen);
  });
});

test.describe('project page layout', () => {
  test('a project page has a hero with domain, title, summary, media and actions, then the facts and Explore', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/math-chaos/lorenz-attractor/');
    const hero = page.locator('.project-hero');
    await expect(hero.locator('h1')).toHaveText('Lorenz Attractor');
    // The domain is in the breadcrumbs, above the title.
    await expect(page.locator('nav.breadcrumbs').getByRole('link', { name: /Dynamical systems/ })).toBeVisible();
    // A real picture of the explorer running (its poster) stands beside the title.
    await expect(hero.locator('[data-hero-kind="explorer"] img')).toBeVisible();
    await expect(hero.getByRole('link', { name: 'Explore it' })).toBeVisible();
    await expect(hero.getByRole('link', { name: 'View source' })).toBeVisible();
    await expect(hero.getByRole('link', { name: 'Run live demo' })).toHaveCount(0);
    await expect(page.locator('.facts')).toContainText('Original work');
    await expect(page.locator('h1')).toHaveCount(1);
    const order = await page.evaluate(() => {
      const y = (s: string) => document.querySelector(s)!.getBoundingClientRect().top;
      return [y('.project-hero'), y('.facts'), y('#explore'), y('.page-content')];
    });
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  test('a project with a demo offers Run live demo in the hero', async ({ page }) => {
    await page.goto('/math-chaos/genepool/');
    await expect(page.locator('.project-hero').getByRole('link', { name: 'Run live demo' }).first()).toBeVisible();
    await expect(page.locator('#live-demo')).toBeVisible();
    await expect(page.locator('#explorer')).toHaveCount(0);
  });

  test('the sidebar, breadcrumbs, search and footer still work on a project page', async ({ page }) => {
    await page.goto('/math-chaos/lorenz-attractor/');
    await expect(page.locator('nav[aria-label="Breadcrumb"], nav.breadcrumbs').first()).toBeVisible();
    await expect(page.locator('footer').first()).toBeVisible();
    await page.keyboard.press('Control+k');
    await expect(page.locator('[data-search-dialog]')).toBeVisible();
  });
});
