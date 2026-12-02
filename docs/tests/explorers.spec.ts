/**
 * The explorer registry (src/islands/registry.ts, ExplorerHost) and the Lorenz explorer on its
 * project page: automatic discovery, lazy loading per chunk, static fallback, interaction, theme,
 * reduced motion, accessibility and phone width.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { axeViolations, canvasFingerprint, canvasHasInk, setTheme, watchErrors } from './helpers';

const PAGE = '/math-chaos/lorenz-attractor/';
const CANVAS = '[data-explorer-frame] canvas[role="img"][tabindex="0"]';

async function openExplorer(page: Page) {
  await page.goto(PAGE, { waitUntil: 'networkidle' });
  await page.locator('#explorer').scrollIntoViewIfNeeded();
  await expect(page.locator('[data-explorer="lorenz-attractor"]')).toHaveAttribute('data-state', 'ready');
  await expect(page.locator(CANVAS)).toBeVisible();
}

/** A live value of the HUD (or the Values section) by its exact label. */
const readout = (page: Page, label: string) => page.locator('dl dt', { hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd[1]//*[@data-testid="readout-value"]');

/** Opens a panel section (they start closed unless essential) and returns its button. */
async function openSection(page: Page, name: string) {
  const button = page.getByRole('button', { name: new RegExp(`^${name}`) }).first();
  if ((await button.getAttribute('aria-expanded')) === 'false') await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  return button;
}

test.describe('explorer registry', () => {
  test('an explorer is hydrated only when it scrolls into view and loads as its own chunk', async ({ page }) => {
    const scripts: string[] = [];
    page.on('response', (r) => {
      if (r.url().endsWith('.js')) scripts.push(r.url());
    });
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto(PAGE, { waitUntil: 'networkidle' });
    await expect(page.locator('[data-explorer="lorenz-attractor"]')).toHaveAttribute('data-state', 'loading');
    const before = scripts.length;
    await page.locator('#explorer').scrollIntoViewIfNeeded();
    await expect(page.locator('[data-explorer="lorenz-attractor"]')).toHaveAttribute('data-state', 'ready');
    expect(scripts.length).toBeGreaterThan(before);
    // Which built files hold the explorer: not the host, and nothing else.
    const dist = join(process.cwd(), 'dist', '_astro');
    const holders = readdirSync(dist)
      .filter((f) => f.endsWith('.js'))
      .filter((f) => readFileSync(join(dist, f), 'utf8').includes('Lorenz explorer'));
    expect(holders.length).toBeGreaterThan(0);
    expect(holders.some((f) => f.startsWith('ExplorerHost'))).toBe(false);
    for (const f of holders) expect(scripts.some((s) => s.endsWith(f))).toBe(true);
  });

  test('without JavaScript the page shows the title, summary and a static picture', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(PAGE);
    const skeleton = page.locator('[data-explorer-skeleton]');
    await expect(skeleton).toContainText('Lorenz explorer');
    await expect(skeleton).toContainText('sensitive dependence');
    await expect(skeleton.getByRole('img', { name: /Lorenz attractor, front view/ })).toBeVisible();
    await expect(skeleton.locator('polyline')).not.toHaveCount(0);
    await expect(skeleton).toContainText('needs JavaScript');
    await context.close();
  });

  test('pages that are not projects have no Explore section', async ({ page }) => {
    // every project now has an explorer or a live demo, so a guide page is the case without one
    await page.goto('/getting-started/introduction/');
    await expect(page.locator('#explore')).toHaveCount(0);
    await expect(page.locator('[data-explorer]')).toHaveCount(0);
    await expect(page.locator('h1')).toHaveCount(1);
  });

  test('the page lists Explore in "On this page" and the hero links to it', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(PAGE);
    await expect(page.locator('[data-toc] a', { hasText: 'Explore' }).first()).toBeVisible();
    await page.locator('.project-hero a', { hasText: 'Explore it' }).click();
    await expect(page).toHaveURL(/#explorer$/);
  });
});

test.describe('Lorenz explorer', () => {
  // Tall enough to see the stage and the controls together (the loop pauses while the stage is off screen).
  test.use({ viewport: { width: 1280, height: 1700 } });

  test('renders, animates and logs no errors', async ({ page }) => {
    const errors = watchErrors(page);
    await openExplorer(page);
    await expect(page.getByRole('heading', { level: 3, name: 'Lorenz explorer' })).toBeVisible();
    await expect(page.locator('[data-explorer-frame] .katex').first()).toBeVisible();
    await expect.poll(() => canvasHasInk(page, CANVAS, 500)).toBe(true);
    const t0 = parseFloat((await readout(page, 'Time').textContent()) ?? '0');
    await expect.poll(async () => parseFloat((await readout(page, 'Time').textContent()) ?? '0')).toBeGreaterThan(t0 + 1);
    expect(errors).toEqual([]);
  });

  test('canvas is sharp and the stage is the hero beside a docked panel', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openExplorer(page);
    const box = (await page.locator(CANVAS).boundingBox())!;
    const panel = (await page.getByRole('group', { name: 'Controls' }).boundingBox())!;
    expect(box.width).toBeGreaterThan(panel.width * 1.8);
    expect(box.height).toBeGreaterThan(380);
    expect(panel.x).toBeGreaterThan(box.x + box.width - 2); // docked at the right of the stage
    expect(Math.abs(panel.height - box.height)).toBeLessThan(4); // as tall as the stage
    const px = await page.locator(CANVAS).evaluate((c: HTMLCanvasElement) => c.width);
    expect(px).toBe(Math.round(box.width * Math.min(await page.evaluate(() => devicePixelRatio), 2)));
  });

  test('the parameter sliders change the equations and the picture', async ({ page }) => {
    await openExplorer(page);
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.getByRole('button', { name: 'Restart the simulation' }).click();
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Step the simulation forward' }).click();
    const before = await canvasFingerprint(page, CANVAS);
    const strip = await page.locator('[data-explorer-frame] [class*="caption"]').innerText();
    expect(strip).toContain('σ');
    await openSection(page, 'Model');
    const model = page.getByRole('region', { name: 'Model', exact: true });
    expect(await model.innerText()).toContain('10.00');

    const rho = page.getByRole('textbox', { name: 'Rayleigh number, value' });
    await rho.fill('45');
    await rho.press('Enter');
    await expect(page.getByRole('slider', { name: 'Rayleigh number' })).toHaveValue('45');
    await expect(model).toContainText('45.00');
    await expect(model).toContainText('44.00'); // z of C+- is rho - 1
    await expect(model).toContainText('10.83'); // sqrt(beta (rho - 1))
    await page.getByRole('button', { name: 'Step the simulation forward' }).click();
    await expect.poll(() => canvasFingerprint(page, CANVAS)).not.toBe(before);

    await openSection(page, 'Trajectories');
    await openSection(page, 'Integration');
    for (const name of ['Prandtl number', 'Geometry factor', 'Step size', 'Trail length', 'Number of trajectories', 'Initial separation']) {
      await expect(page.getByRole('slider', { name })).toBeVisible();
    }
  });

  test('presets set the parameters', async ({ page }) => {
    await openExplorer(page);
    await page.getByRole('button', { name: /^Periodic/ }).click();
    await expect(page.getByRole('textbox', { name: 'Rayleigh number, value' })).toHaveValue('100.50');
    await expect(page.getByRole('button', { name: /^Periodic/ })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: /^Transient/ }).click();
    await expect(page.getByRole('textbox', { name: 'Rayleigh number, value' })).toHaveValue('21.00');
    await page.getByRole('button', { name: /^Classic/ }).click();
    await expect(page.getByRole('textbox', { name: 'Rayleigh number, value' })).toHaveValue('28.00');
    await expect(page.getByRole('textbox', { name: 'Geometry factor, value' })).toHaveValue('2.67');
    // Editing a parameter leaves the preset.
    await page.getByRole('textbox', { name: 'Prandtl number, value' }).fill('12');
    await page.getByRole('textbox', { name: 'Prandtl number, value' }).press('Enter');
    await expect(page.getByRole('button', { name: /^Classic/ })).toHaveAttribute('aria-pressed', 'false');
  });

  test('nearby trajectories separate: the divergence readout grows from its starting value', async ({ page }) => {
    await openExplorer(page);
    await page.getByRole('button', { name: 'Restart the simulation' }).click();
    await page.getByRole('combobox', { name: 'Speed' }).selectOption('4');
    await expect.poll(async () => parseFloat((await readout(page, 'Separation').textContent()) ?? '0'), { timeout: 20_000 }).toBeGreaterThan(0.5);
  });

  test('drag rotates, the wheel and buttons zoom, the keyboard works', async ({ page }) => {
    await openExplorer(page);
    await page.getByRole('button', { name: 'Pause' }).click();
    await openSection(page, 'View');
    await page.getByRole('switch', { name: 'Rotate slowly' }).click();
    await page.waitForTimeout(100);
    const canvas = page.locator(CANVAS);
    const box = (await canvas.boundingBox())!;
    const base = await canvasFingerprint(page, CANVAS);

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2 + 20, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => canvasFingerprint(page, CANVAS)).not.toBe(base);

    const rotated = await canvasFingerprint(page, CANVAS);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const scrollY = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, -400);
    await expect.poll(() => canvasFingerprint(page, CANVAS)).not.toBe(rotated);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY); // the wheel zooms, the page does not scroll

    const zoomed = await canvasFingerprint(page, CANVAS);
    await page.getByRole('button', { name: 'Zoom out' }).click();
    await expect.poll(() => canvasFingerprint(page, CANVAS)).not.toBe(zoomed);

    await canvas.focus();
    const keyed = await canvasFingerprint(page, CANVAS);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => canvasFingerprint(page, CANVAS)).not.toBe(keyed);
    await page.keyboard.press('0');
    await page.getByRole('button', { name: 'Reset the view' }).click();
  });

  test('pinch zooms on touch screens', async ({ browser }) => {
    const context = await browser.newContext({ hasTouch: true, viewport: { width: 500, height: 800 } });
    const page = await context.newPage();
    await openExplorer(page);
    await page.getByRole('button', { name: 'Pause' }).click();
    const box = (await page.locator(CANVAS).boundingBox())!;
    const before = await canvasFingerprint(page, CANVAS);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const client = await context.newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: { x: number; y: number }[]) => client.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    await touch('touchStart', [{ x: cx - 30, y: cy }, { x: cx + 30, y: cy }]);
    for (let i = 1; i <= 6; i++) await touch('touchMove', [{ x: cx - 30 - i * 12, y: cy }, { x: cx + 30 + i * 12, y: cy }]);
    await touch('touchEnd', []);
    await expect.poll(() => canvasFingerprint(page, CANVAS)).not.toBe(before);
    await context.close();
  });

  test('colours follow the theme', async ({ page }) => {
    await setTheme(page, 'light');
    await openExplorer(page);
    await page.getByRole('button', { name: 'Pause' }).click();
    await openSection(page, 'View');
    await page.getByRole('switch', { name: 'Rotate slowly' }).click();
    const light = await canvasFingerprint(page, CANVAS);
    await page.locator('[data-theme-toggle]').click();
    await page.locator('[data-theme-toggle]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect.poll(() => canvasFingerprint(page, CANVAS)).not.toBe(light);
  });

  test('reduced motion: a finished static picture, paused, and Play starts it', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openExplorer(page);
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await expect.poll(() => canvasHasInk(page, CANVAS, 2000)).toBe(true);
    const t = await readout(page, 'Time').textContent();
    expect(parseFloat(t ?? '0')).toBeGreaterThan(5); // pre-rolled, not an empty start
    await page.waitForTimeout(600);
    expect(await readout(page, 'Time').textContent()).toBe(t);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(async () => parseFloat((await readout(page, 'Time').textContent()) ?? '0')).toBeGreaterThan(parseFloat(t ?? '0') + 1);
  });

  test('pauses when scrolled away', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await openExplorer(page);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(600);
    const t = await page.evaluate(() => document.querySelector('[data-testid="readout-value"]')?.textContent);
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => document.querySelector('[data-testid="readout-value"]')?.textContent)).toBe(t);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe is clean (${scheme})`, async ({ page }) => {
      await setTheme(page, scheme);
      await openExplorer(page);
      expect(await axeViolations(page)).toEqual([]);
    });
  }

  test('works at 375 px without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await setTheme(page, 'dark');
    await openExplorer(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const frame = (await page.locator('[data-explorer-frame]').boundingBox())!;
    expect(frame.x + frame.width).toBeLessThanOrEqual(375);
    expect(await axeViolations(page)).toEqual([]);
  });

  test('snapshot and fullscreen are offered', async ({ page }) => {
    await openExplorer(page);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save a PNG snapshot' }).click()]);
    expect(download.suggestedFilename()).toBe('lorenz-attractor.png');
    await expect(page.getByRole('button', { name: 'Full screen' })).toBeVisible();
  });
});

test.describe('workbench frame (Lorenz)', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('the panel folds to a rail, unfolds, and the choice is remembered', async ({ page }) => {
    await openExplorer(page);
    const panel = page.getByRole('group', { name: 'Controls' });
    await expect(panel.getByRole('slider', { name: 'Rayleigh number' })).toBeVisible();
    const open = (await panel.boundingBox())!.width;
    await page.getByRole('button', { name: 'Hide controls' }).click();
    await expect(page.getByRole('slider', { name: 'Rayleigh number' })).toBeHidden();
    await expect.poll(async () => (await panel.boundingBox())!.width).toBeLessThan(open / 3);
    await expect(page.getByRole('button', { name: 'Show controls' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('mp-explorer-panel-open'))).toBe('0');

    // A reload comes back with the panel folded: the choice is the visitor's.
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('#explorer').scrollIntoViewIfNeeded();
    await expect(page.locator('[data-explorer="lorenz-attractor"]')).toHaveAttribute('data-state', 'ready');
    await expect(page.getByRole('button', { name: 'Show controls' })).toBeVisible();
    await expect(page.getByRole('slider', { name: 'Rayleigh number' })).toBeHidden();
    await page.getByRole('button', { name: 'Show controls' }).click();
    await expect(page.getByRole('slider', { name: 'Rayleigh number' })).toBeVisible();
  });

  test('the HUD shows the key values and can be hidden', async ({ page }) => {
    await openExplorer(page);
    const hud = page.getByRole('group', { name: 'Live values' });
    await expect(hud.getByText('Time', { exact: true })).toBeVisible();
    await expect(hud.getByText('Separation', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Hide live values' }).click();
    await expect(hud.getByText('Separation', { exact: true })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Show values' })).toBeVisible();
    await page.getByRole('button', { name: 'Show values' }).click();
    await expect(hud.getByText('Separation', { exact: true })).toBeVisible();
  });

  test('full-screen workbench: fills the viewport, locks the page, traps focus, Esc returns focus', async ({ page }) => {
    await openExplorer(page);
    const opener = page.getByRole('button', { name: 'Full screen' });
    await opener.focus();
    await opener.click();
    const frame = page.locator('[data-explorer-frame]');
    await expect(frame).toHaveAttribute('data-workbench', 'true');
    await expect(page.getByRole('dialog', { name: 'Lorenz explorer' })).toBeVisible();
    const box = (await frame.boundingBox())!;
    expect(box.width).toBe(1280);
    expect(box.height).toBe(900);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
    await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
    // The panel is still beside the stage and the controls still work.
    await expect(page.getByRole('slider', { name: 'Rayleigh number' })).toBeVisible();
    // Tab never leaves the frame.
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[data-explorer-frame]')))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(frame).not.toHaveAttribute('data-workbench', 'true');
    await expect(page.getByRole('button', { name: 'Full screen' })).toBeFocused();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe('hidden');
  });

  test('the close button leaves the workbench, and F opens it from the canvas', async ({ page }) => {
    await openExplorer(page);
    await page.locator(CANVAS).focus();
    await page.keyboard.press('f');
    await expect(page.locator('[data-explorer-frame]')).toHaveAttribute('data-workbench', 'true');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.locator('[data-explorer-frame]')).not.toHaveAttribute('data-workbench', 'true');
  });

  test('a typed value is cancelled by the first Escape and does not close the workbench', async ({ page }) => {
    await openExplorer(page);
    await page.getByRole('button', { name: 'Full screen' }).click();
    const field = page.getByRole('textbox', { name: 'Rayleigh number, value' });
    await field.fill('77');
    await field.press('Escape');
    await expect(page.locator('[data-explorer-frame]')).toHaveAttribute('data-workbench', 'true');
    await expect(field).toHaveValue('28.00');
    await field.press('Escape');
    await expect(page.locator('[data-explorer-frame]')).not.toHaveAttribute('data-workbench', 'true');
  });
});

test.describe('workbench frame on a phone (Lorenz, 390 px)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('controls open in a bottom sheet over the stage, from a Controls button', async ({ page }) => {
    await openExplorer(page);
    const button = page.getByRole('button', { name: 'Controls', exact: true });
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('slider', { name: 'Rayleigh number' })).toBeHidden();
    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    const slider = page.getByRole('slider', { name: 'Prandtl number' });
    await expect(slider).toBeVisible();
    // The sheet lies over the lower part of the stage, not below it (both measured once the sheet is open:
    // clicking the button may scroll the page).
    // The sheet slides in, so wait until its bottom edge has settled on the stage's.
    const stageGroup = page.getByRole('group', { name: /Lorenz attractor, three-dimensional/ });
    const sheetGroup = page.getByRole('group', { name: 'Controls' });
    await expect
      .poll(async () => {
        const st = (await stageGroup.boundingBox())!;
        const sh = (await sheetGroup.boundingBox())!;
        return sh.y + sh.height - (st.y + st.height);
      })
      .toBeLessThanOrEqual(1);
    const stage = (await stageGroup.boundingBox())!;
    const sheet = (await sheetGroup.boundingBox())!;
    expect(sheet.y).toBeGreaterThan(stage.y);
    expect(sheet.width).toBeLessThanOrEqual(390);
    // A preset changes a parameter while the picture stays on screen.
    await page.getByRole('button', { name: /^Periodic/ }).click();
    await page.getByRole('button', { name: 'Close controls' }).click();
    await expect(page.getByRole('slider', { name: 'Prandtl number' })).toBeHidden();
    await expect(button).toBeFocused();
  });

  test('has no horizontal overflow with the sheet open and in full screen', async ({ page }) => {
    await openExplorer(page);
    await page.getByRole('button', { name: 'Controls', exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Full screen' }).click();
    const box = (await page.locator('[data-explorer-frame]').boundingBox())!;
    expect([box.width, box.height]).toEqual([390, 844]);
    await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  test('a vertical swipe on the stage scrolls the page', async ({ page }) => {
    await openExplorer(page);
    const touchAction = await page.locator(CANVAS).evaluate((c) => getComputedStyle(c.parentElement!).touchAction);
    expect(touchAction).toBe('pan-y');
  });
});

test.describe('loading placeholder', () => {
  test('never grows wider than a 375 px screen, whatever the stage shape', async ({ browser }) => {
    const { sitemapPaths } = await import('./helpers');
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 375, height: 800 } });
    const page = await context.newPage();
    const wide: string[] = [];
    for (const path of sitemapPaths()) {
      await page.goto(path);
      if ((await page.locator('[data-explorer-skeleton]').count()) === 0) continue;
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const frame = (await page.locator('[data-explorer-skeleton]').first().boundingBox())!;
      if (overflow > 0 || frame.width > 375) wide.push(`${path} (${overflow}px)`);
    }
    await context.close();
    expect(wide).toEqual([]);
  });
});
