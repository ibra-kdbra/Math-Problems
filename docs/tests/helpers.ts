import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

const dist = join(process.cwd(), 'dist');

/** Every page listed in the built sitemap, as a path. */
export function sitemapPaths(): string[] {
  const file = join(dist, 'sitemap-0.xml');
  if (!existsSync(file)) throw new Error('dist/sitemap-0.xml not found: run `npm run build` before the tests');
  const xml = readFileSync(file, 'utf8');
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]!).pathname);
}

/** Serious and critical axe violations (WCAG 2.1 A/AA), formatted for an assertion message. */
export async function axeViolations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
}

/** Record console errors, uncaught exceptions and failed requests on a page. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`exception: ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`);
  });
  page.on('requestfailed', (r) => {
    const failure = r.failure()?.errorText ?? '';
    // Media requests are aborted by the browser when a page navigates or a video is paused.
    if (!/ERR_ABORTED/.test(failure)) errors.push(`request failed: ${r.url()} ${failure}`);
  });
  return errors;
}

export async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.emulateMedia({ colorScheme: theme });
}

/** A cheap fingerprint of a canvas's pixels, to see whether a drawing changed. */
export async function canvasFingerprint(page: Page, selector: string): Promise<string> {
  return page.evaluate((sel) => {
    const canvas = document.querySelector<HTMLCanvasElement>(sel)!;
    const data = canvas.toDataURL();
    let hash = 0;
    for (let i = 0; i < data.length; i += 7) hash = (hash * 31 + data.charCodeAt(i)) | 0;
    return `${data.length}:${hash}`;
  }, selector);
}

/** True when the canvas has at least `min` non-transparent pixels. */
export async function canvasHasInk(page: Page, selector: string, min = 50): Promise<boolean> {
  return page.evaluate(
    ([sel, minimum]) => {
      const canvas = document.querySelector<HTMLCanvasElement>(sel as string)!;
      const ctx = canvas.getContext('2d')!;
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      let n = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]! > 0 && ++n >= (minimum as number)) return true;
      return false;
    },
    [selector, min] as const,
  );
}
