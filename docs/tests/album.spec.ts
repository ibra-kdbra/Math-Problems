/**
 * Screenshot albums (src/components/Album.astro): justified rows packed at build time, so the pictures
 * of one row share one height and top edge and never overflow the column; and the viewer steps through
 * an album with the keyboard.
 */
import { expect, test, type Page } from '@playwright/test';

const PAGES = [
  '/mandelbrot/fractal-gh/',
  '/math-chaos/lenia/',
  '/math-chaos/genepool/',
  '/equations-field/differentiator/',
  '/unique-algorithms/bat-searching/',
  '/pyspace/ray-marching/',
  '/sorting-algorithms/sorting-visualization/',
  '/unique-algorithms/path-planning/',
];

/** Rows of an album: the frames grouped by their top edge. */
async function rows(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-album]')].map((album) => {
      const width = (album.querySelector('.album__grid') as HTMLElement).getBoundingClientRect().width;
      const frames = [...album.querySelectorAll('.album__frame')].map((f) => f.getBoundingClientRect());
      const byTop = new Map<number, DOMRect[]>();
      for (const r of frames) {
        const key = [...byTop.keys()].find((k) => Math.abs(k - r.top) < 2) ?? r.top;
        byTop.set(key, [...(byTop.get(key) ?? []), r]);
      }
      return { width, cols: Number((album as HTMLElement).dataset.cols), count: frames.length, rows: [...byTop.values()].map((row) => ({ heights: row.map((r) => r.height), right: Math.max(...row.map((r) => r.right)), left: Math.min(...row.map((r) => r.left)) })) };
    }),
  );
}

test.describe('albums', () => {
  for (const path of PAGES) {
    test(`${path}: the pictures of a row share one height and the row fits the column`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(path);
      const albums = await rows(page);
      expect(albums.length).toBeGreaterThan(0);
      for (const album of albums) {
        for (const row of album.rows) {
          expect(Math.max(...row.heights) - Math.min(...row.heights), `${path}: heights in a row`).toBeLessThanOrEqual(1.5);
          expect(row.right - row.left, `${path}: a row stays inside its column`).toBeLessThanOrEqual(album.width + 1);
        }
        // A wide page puts several pictures on a row unless the album asks for one per row.
        if (album.cols > 1 && album.count > 2) expect(album.rows.some((r) => r.heights.length > 1), `${path}: some row holds several pictures`).toBe(true);
      }
    });
  }

  test('on a phone every picture has a row of its own and nothing overflows', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/mandelbrot/fractal-gh/');
    const albums = await rows(page);
    for (const album of albums) for (const row of album.rows) expect(row.heights.length).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  test('the viewer steps through an album with the arrow keys and returns focus to the last picture', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/mandelbrot/fractal-gh/');
    const pictures = page.locator('[data-album] .album__open');
    const total = await pictures.count();
    expect(total).toBeGreaterThan(2);
    await pictures.nth(0).click();
    const dialog = page.getByRole('dialog', { name: 'Image viewer' });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.lightbox__count')).toHaveText(`1 of ${total}`);
    await page.keyboard.press('ArrowRight');
    await expect(dialog.locator('.lightbox__count')).toHaveText(`2 of ${total}`);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(dialog.locator('.lightbox__count')).toHaveText(`${total} of ${total}`);
    await dialog.getByRole('button', { name: 'Next picture' }).click();
    await expect(dialog.locator('.lightbox__count')).toHaveText(`1 of ${total}`);
    await expect.poll(() => dialog.locator('.lightbox__img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(400);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(pictures.nth(1)).toBeFocused();
  });
});
