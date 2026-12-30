/**
 * The download buttons of the project pages: every file of the latest release has one, projects without a download
 * have none, and the button for the visitor's own system is marked.
 */
import { expect, test, type Page } from '@playwright/test';
import release from '../src/data/release.json' with { type: 'json' };
import { downloadsOf, LATEST_RELEASE_URL } from '../src/lib/downloads';
import { fileSize } from '../src/lib/format';
import { axeViolations, setTheme } from './helpers';

interface Graph {
  nodes: { id: string; type: string; url: string }[];
}

const PAGE = '/linear-algebra/linear-maps/';
const button = (page: Page, platform: string) => page.locator(`.download[data-platform="${platform}"]`);

test('file sizes read well', () => {
  expect([400, 39_257, 999_600, 1_610_162, 9_960_000, 49_773_435].map(fileSize)).toEqual(['1 KB', '39 KB', '1.0 MB', '1.6 MB', '10 MB', '50 MB']);
});

test('every file of the release has a button on its project page, and no other page has one', async ({ request }) => {
  const graph = (await (await request.get('/graph.json')).json()) as Graph;
  const projects = graph.nodes.filter((n) => n.type === 'project');
  const linked: string[] = [];
  await Promise.all(
    projects.map(async ({ id, url }) => {
      const html = await (await request.get(url)).text();
      const files = [...html.matchAll(/href="([^"]*\/releases\/latest\/download\/([^"]+))"/g)];
      for (const [, href, file] of files) {
        expect(href).toBe(`${LATEST_RELEASE_URL}/download/${file}`);
        linked.push(file!);
      }
      const expected = downloadsOf(id.replace('project:', '')).length;
      expect(files, url).toHaveLength(expected);
      // The section, the button in the hero and the table of contents come and go together.
      expect(html.includes('id="download"'), url).toBe(expected > 0);
      expect(html.includes('href="#download"'), url).toBe(expected > 0);
    }),
  );
  expect(linked.sort()).toEqual(Object.keys(release.files).sort());
});

test('the hero button leads to the section', async ({ page }) => {
  await page.goto(PAGE);
  await page.locator('.project-hero').getByRole('link', { name: 'Download', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Download', exact: true })).toBeInViewport();
  await expect(page.locator('.download')).toHaveCount(3);
  const tops = await page.locator('.download').evaluateAll((all) => all.map((a) => Math.round(a.getBoundingClientRect().top)));
  expect(new Set(tops).size, 'the three buttons share a row').toBe(1);
  const size = fileSize(release.files['linear-maps-macos-arm64.zip']);
  await expect(page.getByRole('link', { name: `Download for macOS Apple silicon · ${size}`, exact: true })).toBeVisible();
  await expect(page.locator('[data-toc] a[href="#download"]').first()).toHaveText('Download');
});

test('a page says which systems have no download', async ({ page }) => {
  await page.goto('/encoder-decoder/dnslib/');
  await expect(page.locator('.download')).toHaveCount(1);
  await expect(page.getByText('There is no download for Windows or macOS yet.')).toBeVisible();
  await page.goto(PAGE);
  await expect(page.getByText('There is no download for')).toHaveCount(0);
});

const SYSTEMS: [name: string, userAgent: string, platform: string | null][] = [
  ['Windows', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36', 'windows'],
  ['macOS', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', 'macos'],
  ['Linux', 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 'linux'],
  ['an iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1', null],
  ['Android', 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36', null],
];
for (const [name, userAgent, platform] of SYSTEMS) {
  test(`marks the right button on ${name}`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ userAgent, baseURL });
    const page = await context.newPage();
    await page.goto(PAGE);
    await page.waitForLoadState('load');
    await expect(page.locator('.download[data-yours]')).toHaveCount(platform ? 1 : 0);
    if (platform) {
      await expect(button(page, platform)).toHaveAttribute('data-yours', '');
      await expect(button(page, platform)).toHaveAccessibleName(/^Download for \S+ \(your system\) /);
    }
    await context.close();
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`is accessible, ${theme}`, async ({ page }) => {
    await setTheme(page, theme);
    await page.goto(PAGE);
    await expect(page.locator('.download[data-yours]')).toHaveCount(1);
    expect(await axeViolations(page)).toEqual([]);
  });
}
