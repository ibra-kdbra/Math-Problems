/**
 * The island toolkit (src/islands/kit), exercised on /kit-gallery/: components, hooks, theme
 * following, reduced motion, pausing off screen, the worker helper, accessibility and phone width.
 */
import { expect, test } from '@playwright/test';
import { axeViolations, canvasFingerprint, canvasHasInk, setTheme, watchErrors } from './helpers';

const PAGE = '/kit-gallery/';
const CANVAS = '[data-testid="gallery-canvas"]';

async function ready(page: import('@playwright/test').Page) {
  await page.goto(PAGE, { waitUntil: 'networkidle' });
  await expect(page.locator('[data-explorer-frame]')).toBeVisible();
  await expect(page.locator(CANVAS)).toBeVisible();
  await page.waitForFunction((sel) => Number(document.querySelector<HTMLElement>(sel)?.dataset.frames ?? 0) > 3, CANVAS);
}

const frames = (page: import('@playwright/test').Page) => page.locator(CANVAS).evaluate((c) => Number((c as HTMLElement).dataset.frames ?? 0));

test.describe('kit gallery', () => {
  test('renders every component without console errors, and is not indexed', async ({ page, request }) => {
    const errors = watchErrors(page);
    await ready(page);
    await expect(page.locator('h3', { hasText: 'Kit gallery' })).toBeVisible();
    await expect(page.locator('.katex').first()).toBeVisible();
    await expect(page.getByRole('slider', { name: 'Frequency' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Shape' })).toBeVisible();
    await page.getByRole('button', { name: /^Display/ }).click(); // a closed section until opened
    await expect(page.getByRole('switch', { name: 'Thick lines' })).toBeVisible();
    await expect(page.getByRole('toolbar', { name: 'simulation playback' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Legend' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Full screen' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save a PNG snapshot' })).toBeVisible();
    expect(await page.locator('meta[name="robots"]').getAttribute('content')).toBe('noindex');
    expect(await (await request.get('/sitemap-0.xml')).text()).not.toContain('kit-gallery');
    expect(errors).toEqual([]);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe is clean in the ${scheme} theme`, async ({ page }) => {
      await setTheme(page, scheme);
      await ready(page);
      expect(await axeViolations(page)).toEqual([]);
    });
  }

  test('has no horizontal overflow at 375 px and stays accessible', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await ready(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    expect(await axeViolations(page)).toEqual([]);
    const box = await page.locator('[data-explorer-frame] [role="group"][aria-label="Wave plot"]').boundingBox();
    expect(box!.width).toBeLessThanOrEqual(375);
  });

  test('the stage reserves its aspect ratio (no layout shift) and the canvas is sharp', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 900 });
    await ready(page);
    const stage = page.getByRole('group', { name: 'Wave plot' });
    const box = (await stage.boundingBox())!;
    const surface = (await page.locator(CANVAS).boundingBox())!;
    // Beside the docked panel the stage keeps at least the frame's floor height; its width is what is left.
    expect(surface.height).toBeGreaterThanOrEqual(400);
    expect(surface.width).toBeGreaterThan(450);
    const backing = await page.locator(CANVAS).evaluate((c: HTMLCanvasElement) => ({ w: c.width, h: c.height, dpr: window.devicePixelRatio }));
    expect(backing.w).toBe(Math.round(surface.width * Math.min(backing.dpr, 2)));
    expect(box.width).toBeGreaterThan(300);
  });

  test('sliders, the number field, select and switch change the output', async ({ page }) => {
    await ready(page);
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.waitForTimeout(100);
    const before = await canvasFingerprint(page, CANVAS);

    const slider = page.getByRole('slider', { name: 'Frequency' });
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('textbox', { name: 'Frequency, value' })).toHaveValue('2.2');
    await expect.poll(() => canvasFingerprint(page, CANVAS)).not.toBe(before);

    const number = page.getByRole('textbox', { name: 'Amplitude, value' });
    await number.fill('0.9');
    await number.press('Enter');
    await expect(page.getByRole('slider', { name: 'Amplitude' })).toHaveValue('0.9');
    // Out-of-range input is clamped on commit.
    await number.fill('7');
    await number.press('Enter');
    await expect(number).toHaveValue('1.00');

    const afterAmp = await canvasFingerprint(page, CANVAS);
    await page.getByRole('combobox', { name: 'Shape' }).selectOption('saw');
    await expect.poll(() => canvasFingerprint(page, CANVAS)).not.toBe(afterAmp);

    await page.getByRole('button', { name: /^Display/ }).click();
    const toggle = page.getByRole('switch', { name: 'Thick lines' });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.press('Space');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
  });

  test('a logarithmic slider covers its range and reports the real value', async ({ page }) => {
    await ready(page);
    const slider = page.getByRole('slider', { name: 'Sieve limit' });
    await slider.focus();
    await page.keyboard.press('Home');
    await expect(page.getByRole('textbox', { name: 'Sieve limit, value' })).toHaveValue('1000');
    await page.keyboard.press('End');
    await expect(page.getByRole('textbox', { name: 'Sieve limit, value' })).toHaveValue('20000000');
    await expect(slider).toHaveAttribute('aria-valuetext', '20000000');
  });

  test('play, pause, step and reset', async ({ page }) => {
    await ready(page);
    const play = page.getByRole('button', { name: /^(Pause|Play)$/ });
    await expect(play).toHaveText('Pause');
    await play.click();
    await expect(play).toHaveText('Play');
    // Pausing draws one last still picture, a frame or two later: count after it.
    await page.evaluate(() => new Promise<void>((done) => {
      let left = 10;
      const next = () => (left-- > 0 ? void requestAnimationFrame(next) : done());
      next();
    }));
    const stopped = await frames(page);
    await page.waitForTimeout(400);
    expect(await frames(page)).toBe(stopped);
    await page.getByRole('button', { name: 'Step the simulation forward' }).click();
    expect(await frames(page)).toBe(stopped + 1);
    await page.getByRole('button', { name: 'Restart the simulation' }).click();
    await play.click();
    await expect.poll(() => frames(page)).toBeGreaterThan(stopped + 5);
  });

  test('the loop pauses when the stage is scrolled out of view and when the tab is hidden', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 600 });
    await ready(page);
    await page.setViewportSize({ width: 1000, height: 200 });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(400);
    const away = await frames(page);
    await page.waitForTimeout(500);
    expect(await frames(page)).toBe(away);
    await page.locator(CANVAS).scrollIntoViewIfNeeded();
    await expect.poll(() => frames(page)).toBeGreaterThan(away + 3);

    // Hidden tab: drive the Page Visibility state directly.
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(200);
    const hidden = await frames(page);
    await page.waitForTimeout(400);
    expect(await frames(page)).toBe(hidden);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect.poll(() => frames(page)).toBeGreaterThan(hidden + 3);
  });

  test('reduced motion starts paused, with a static frame and a Play button', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(PAGE, { waitUntil: 'networkidle' });
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await expect.poll(() => canvasHasInk(page, CANVAS)).toBe(true);
    const f = await frames(page);
    await page.waitForTimeout(500);
    expect(await frames(page)).toBe(f);
    await expect(page.getByText('Reduced motion: paused until you press Play.')).toBeVisible();
    // The visitor may still start it explicitly.
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => frames(page)).toBeGreaterThan(f + 3);
  });

  test('colours follow the theme switch live', async ({ page }) => {
    await setTheme(page, 'light');
    await ready(page);
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByText('light', { exact: true })).toBeVisible();
    const light = await canvasFingerprint(page, CANVAS);
    // Header toggle: system -> light -> dark.
    await page.locator('[data-theme-toggle]').click();
    await page.locator('[data-theme-toggle]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByText('dark', { exact: true })).toBeVisible();
    await expect.poll(() => canvasFingerprint(page, CANVAS)).not.toBe(light);
  });

  test('the site tokens switch with data-theme (light-dark() resolves per scheme)', async ({ page }) => {
    await ready(page);
    const stageBg = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--stage-bg').trim());
    expect(await stageBg()).toContain('light-dark(');
    const body = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.evaluate(() => (document.documentElement.dataset.theme = 'light'));
    const light = await body();
    await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
    expect(await body()).not.toBe(light);
  });

  test('the Web Worker helper answers a request off the main thread', async ({ page }) => {
    await ready(page);
    await expect(page.getByRole('button', { name: 'Count primes' })).toBeEnabled();
    await page.getByRole('button', { name: 'Count primes' }).click();
    await expect(page.getByText('78,498')).toBeVisible(); // pi(10^6)
    await page.getByRole('slider', { name: 'Sieve limit' }).focus();
    await page.keyboard.press('Home');
    await page.getByRole('button', { name: 'Count primes' }).click();
    await expect(page.getByText('168', { exact: true })).toBeVisible(); // pi(1000)
  });

  test('the snapshot button saves a PNG and full screen opens the workbench (stage and panel)', async ({ page }) => {
    await ready(page);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save a PNG snapshot' }).click()]);
    expect(download.suggestedFilename()).toBe('kit-gallery.png');
    await page.getByRole('button', { name: 'Full screen' }).click();
    const frame = page.locator('[data-explorer-frame]');
    await expect(frame).toHaveAttribute('data-workbench', 'true');
    const viewport = page.viewportSize()!;
    const box = (await frame.boundingBox())!;
    expect([box.width, box.height]).toEqual([viewport.width, viewport.height]);
    await expect(page.getByRole('slider', { name: 'Frequency' })).toBeVisible();
    await page.getByRole('button', { name: 'Exit full screen' }).click();
    await expect(frame).not.toHaveAttribute('data-workbench', 'true');
  });

  test('the workbench has a docked, foldable panel, a HUD and a Values section', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await ready(page);
    const panel = page.getByRole('group', { name: 'Controls' });
    await expect(panel).toBeVisible();
    // Presets first, then the sections; essential open, advanced closed.
    await expect(panel.getByRole('button', { name: 'Calm' })).toBeVisible();
    await expect(panel.getByRole('button', { name: /^Wave/ })).toHaveAttribute('aria-expanded', 'true');
    await expect(panel.getByRole('button', { name: /^Display/ })).toHaveAttribute('aria-expanded', 'false');
    await expect(panel.getByRole('button', { name: /^Model/ })).toHaveAttribute('aria-expanded', 'false');
    await expect(panel.getByRole('button', { name: /^About this model/ })).toHaveAttribute('aria-expanded', 'false');
    await expect(panel.getByRole('button', { name: /^Keys/ })).toHaveAttribute('aria-expanded', 'false');
    await expect(panel.getByRole('region', { name: 'Values', exact: true })).toContainText('Colour scheme');
    // The HUD sits over the stage and hides.
    await expect(page.getByRole('group', { name: 'Live values' })).toContainText('Phase');
    await page.getByRole('button', { name: 'Hide live values' }).click();
    await expect(page.getByRole('group', { name: 'Live values' })).not.toContainText('Phase');
    await page.getByRole('button', { name: 'Show values' }).click();
    // Fold and unfold the panel.
    await page.getByRole('button', { name: 'Hide controls' }).click();
    await expect(page.getByRole('slider', { name: 'Frequency' })).toBeHidden();
    await page.getByRole('button', { name: 'Show controls' }).click();
    await expect(page.getByRole('slider', { name: 'Frequency' })).toBeVisible();
    // A preset moves the sliders; touching one leaves the preset.
    await page.getByRole('button', { name: 'Busy' }).click();
    await expect(page.getByRole('textbox', { name: 'Frequency, value' })).toHaveValue('6.0');
    await expect(page.getByRole('button', { name: 'Busy' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('textbox', { name: 'Amplitude, value' }).fill('0.2');
    await page.getByRole('textbox', { name: 'Amplitude, value' }).press('Enter');
    await expect(page.getByRole('button', { name: 'Busy' })).toHaveAttribute('aria-pressed', 'false');
  });

  test('on a narrow container the panel is a bottom sheet opened by a Controls button', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await ready(page);
    await expect(page.getByRole('slider', { name: 'Frequency' })).toBeHidden();
    const button = page.getByRole('button', { name: 'Controls', exact: true });
    await button.click();
    await expect(page.getByRole('slider', { name: 'Frequency' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('slider', { name: 'Frequency' })).toBeHidden();
    await expect(button).toBeFocused();
  });

  test('controls have visible keyboard focus', async ({ page }) => {
    await ready(page);
    const slider = page.getByRole('slider', { name: 'Amplitude' });
    await slider.focus();
    await expect(slider).toBeFocused();
    const button = page.getByRole('button', { name: 'Pause' });
    await button.focus();
    expect(await button.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
    // Tab order reaches the controls in reading order: stage tools, the HUD, transport, then the panel.
    await page.getByRole('button', { name: 'Full screen' }).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Hide live values' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: /^(Pause|Play)$/ })).toBeFocused();
  });
});
