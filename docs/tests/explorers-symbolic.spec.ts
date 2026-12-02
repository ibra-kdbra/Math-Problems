/**
 * The symbolic and cryptographic explorers on their project pages: differentiator, equa-plot, jpeg-codec,
 * dnslib, cryptographic-clang, cryptography-analysis and solvatore, all workbenches: the main picture on the
 * stage, the inputs in the panel, the secondary views as tabs in the frame header. Each one
 * renders, reacts to its controls, logs no errors, passes axe in both themes, fits a 375 px screen, honours
 * reduced motion, opens its panel beside the stage (a sheet on a phone), goes full screen, keeps its text at
 * 12 px or more and shows a static picture without JavaScript. The mathematics is checked in
 * explorers-symbolic-math.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { axeViolations, canvasFingerprint, canvasHasInk, setTheme, watchErrors } from './helpers';

interface Spec {
  id: string;
  path: string;
  title: string;
  /** Selector of the main picture (a canvas or an svg inside the stage). */
  picture: string;
}

const SPECS: Spec[] = [
  { id: 'differentiator', path: '/equations-field/differentiator/', title: 'Differentiator explorer', picture: '[data-explorer-frame] canvas[role="img"]' },
  { id: 'equa-plot', path: '/equations-field/equa-plot/', title: 'Equa Plot explorer', picture: '[data-explorer-frame] canvas[role="img"]' },
  { id: 'jpeg-codec', path: '/encoder-decoder/img-encoding/', title: 'JPEG explorer', picture: '[data-explorer-frame] canvas[role="img"]' },
  { id: 'dnslib', path: '/encoder-decoder/dnslib/', title: 'DNS message explorer', picture: '[data-explorer-frame] svg[data-stage-surface]' },
  { id: 'cryptographic-clang', path: '/security-algorithms/cryptographic-clang/', title: 'Cryptography explorer', picture: '[data-explorer-frame] svg[data-stage-surface]' },
  { id: 'cryptography-analysis', path: '/security-algorithms/cryptography-analysis/', title: 'Benchmark explorer', picture: '[data-explorer-frame] svg[data-stage-surface]' },
  { id: 'solvatore', path: '/security-algorithms/solvatore/', title: 'Division property explorer', picture: '[data-explorer-frame] svg[data-stage-surface]' },
];

async function openExplorer(page: Page, spec: Spec) {
  await page.goto(spec.path, { waitUntil: 'networkidle' });
  await page.locator('#explorer').scrollIntoViewIfNeeded();
  await expect(page.locator(`[data-explorer="${spec.id}"]`)).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 3, name: new RegExp(spec.title) }).first()).toBeVisible();
}

const frame = (page: Page) => page.locator('[data-explorer-frame]');
const readoutValue = (page: Page, label: string) => page.locator('dl dt', { hasText: label }).first().locator('xpath=following-sibling::dd[1]//*[@data-testid="readout-value"]');
const svgFingerprint = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const html = document.querySelector(sel)!.innerHTML;
    let hash = 0;
    for (let i = 0; i < html.length; i++) hash = (hash * 31 + html.charCodeAt(i)) | 0;
    return `${html.length}:${hash}`;
  }, selector);

for (const spec of SPECS) {
  test.describe(`${spec.id}: common behaviour`, () => {
    test.use({ viewport: { width: 1280, height: 1400 } });

    test('renders, has a picture and logs no errors', async ({ page }) => {
      const errors = watchErrors(page);
      await openExplorer(page, spec);
      await expect(page.locator(spec.picture).first()).toBeVisible();
      if (spec.picture.includes('canvas')) await expect.poll(() => canvasHasInk(page, spec.picture, 200)).toBe(true);
      else expect(await page.locator(spec.picture).first().evaluate((el) => el.querySelectorAll('rect, circle, path, text').length)).toBeGreaterThan(10);
      expect(errors).toEqual([]);
    });

    test('is accessible in the light and the dark theme', async ({ page }) => {
      for (const theme of ['light', 'dark'] as const) {
        await setTheme(page, theme);
        await openExplorer(page, spec);
        expect(await axeViolations(page), theme).toEqual([]);
      }
    });

    test('has no horizontal overflow at 375 px', async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 800 });
      await openExplorer(page, spec);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      const box = await frame(page).boundingBox();
      expect(box!.width).toBeLessThanOrEqual(375);
      expect(await axeViolations(page)).toEqual([]);
    });

    test('with reduced motion nothing plays by itself', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openExplorer(page, spec);
      const play = page.getByRole('button', { name: 'Play' });
      if (await play.count()) await expect(play.first()).toBeVisible();
      await expect(frame(page)).toBeVisible();
    });

    test('without JavaScript the page shows the title, summary and a picture', async ({ browser }) => {
      const context = await browser.newContext({ javaScriptEnabled: false });
      const page = await context.newPage();
      await page.goto(spec.path);
      const skeleton = page.locator('[data-explorer-skeleton]');
      await expect(skeleton).toContainText(spec.title.replace(/:.*/, ''));
      await expect(skeleton.locator('svg[role="img"]')).toBeVisible();
      await expect(skeleton).toContainText('needs JavaScript');
      await context.close();
    });
  });
}

/** Switch the stage to another view with the tabs in the frame header (View, Chart). */
const showView = (page: Page, name: string, group = 'View') => page.getByRole('group', { name: group, exact: true }).getByRole('button', { name, exact: true }).click();
/** Open a closed section of the panel by its title (its button also carries a summary). */
const openSection = async (page: Page, title: RegExp) => {
  const toggle = page.getByRole('button', { name: title });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
};

for (const spec of SPECS) {
  test.describe(`${spec.id}: the workbench`, () => {
    test('desktop: the panel sits beside the stage, full screen opens and closes', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openExplorer(page, spec);
      const panel = (await page.getByRole('group', { name: 'Controls', exact: true }).boundingBox())!;
      const box = (await frame(page).boundingBox())!;
      expect(panel.x).toBeGreaterThan(box.x + box.width * 0.6); // docked at the right of the stage
      expect(panel.width).toBeLessThan(box.width * 0.4);
      const opener = page.getByRole('button', { name: 'Full screen' });
      await opener.focus();
      await opener.click();
      await expect(frame(page)).toHaveAttribute('data-workbench', 'true');
      await expect(page.getByRole('button', { name: 'Exit full screen' })).toBeVisible();
      await expect(page.getByRole('group', { name: 'Controls', exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(frame(page)).not.toHaveAttribute('data-workbench', 'true');
      await expect(page.getByRole('button', { name: 'Full screen' })).toBeFocused();
    });

    test('phone: the controls open in a sheet from a Controls button', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openExplorer(page, spec);
      const button = page.getByRole('button', { name: 'Controls', exact: true });
      await expect(button).toBeVisible();
      await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'true');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await page.getByRole('button', { name: 'Close controls' }).click();
      await expect(button).toBeFocused();
    });

    test('no text below 12 px in the frame, in the panel or in a drawing', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openExplorer(page, spec);
      const small = await frame(page).evaluate((root) => {
        const found: string[] = [];
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const text = n.textContent?.trim();
          const el = n.parentElement;
          if (!text || !el || el.closest('.katex, .sr-only, [hidden], [inert]')) continue;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          let size = parseFloat(getComputedStyle(el).fontSize);
          if (el instanceof SVGElement) {
            const m = (el as unknown as SVGGraphicsElement).getScreenCTM();
            size *= m ? Math.hypot(m.a, m.b) : 1;
          }
          if (size < 11.95) found.push(`${size.toFixed(1)}px: ${text.slice(0, 30)}`);
        }
        return found.slice(0, 8);
      });
      expect(small).toEqual([]);
    });
  });
}

test.describe('differentiator', () => {
  test.use({ viewport: { width: 1280, height: 1800 } });
  const SPEC = SPECS[0]!;
  const results = (page: Page) => page.locator('[data-testid="differentiator-results"]');
  const tex = (page: Page) => results(page).locator('annotation').allTextContents();
  const formula = (page: Page) => page.getByRole('textbox', { name: 'f(x) =' });

  test('the default formula gives its derivatives, Taylor polynomial and tangent', async ({ page }) => {
    await openExplorer(page, SPEC);
    await showView(page, 'Results');
    const all = (await tex(page)).join('\n');
    expect(all).toContain("f'(x) =");
    expect(all).toContain("f''(x) =");
    expect(all).toContain('T_{5}(x)');
    expect(all).toContain('y = ');
    // the first derivative is also the formula strip under the stage
    await expect(page.getByRole('group', { name: 'Governing formula' })).toContainText("f′(x)");
  });

  test('a typed formula: the README example gives the project’s polynomial', async ({ page }) => {
    await openExplorer(page, SPEC);
    await formula(page).fill('(x - 3)^2 * (7 - x) + x^2');
    await page.getByRole('slider', { name: 'Expansion point' }).fill('0');
    await showView(page, 'Results');
    await expect(results(page)).toContainText('f(x)');
    await expect.poll(async () => (await tex(page)).join('\n')).toContain('63-51x+14x^{2}-x^{3}');
  });

  test('examples are chips: one sets the formula and the expansion point', async ({ page }) => {
    await openExplorer(page, SPEC);
    await page.getByRole('button', { name: 'Cubic', exact: true }).click();
    await expect(formula(page)).toHaveValue('(x - 3)^2 * (7 - x) + x^2');
    await expect(page.getByRole('group', { name: 'Live values' })).toContainText('Point a');
  });

  test('derivative rules are named, with the rule in KaTeX', async ({ page }) => {
    await openExplorer(page, SPEC);
    await formula(page).fill('sin(x)*x');
    await showView(page, 'Steps');
    await expect(page.getByText('Product rule').first()).toBeVisible();
    await expect(page.getByText('Chain rule for sin').first()).toBeVisible();
    await expect(page.locator('[class*="stepRule"] .katex').first()).toBeVisible();
  });

  test('errors carry their column and the last good result stays', async ({ page }) => {
    await openExplorer(page, SPEC);
    const field = formula(page);
    await field.fill('sin(x');
    const error = page.locator('[class*="textError"]');
    await expect(error).toContainText('expected');
    await expect(error).toContainText('column 6');
    await expect(error).toContainText('^');
    await showView(page, 'Results');
    await expect(results(page)).toContainText('f(x)'); // the previous result is still shown
    await field.fill('2x');
    await expect(error).toContainText('column 2');
  });

  test('the tree is drawn and a step highlights its sub-tree', async ({ page }) => {
    await openExplorer(page, SPEC);
    await formula(page).fill('sin(x)*x');
    await showView(page, 'Steps');
    const tree = page.locator('[data-testid="expression-tree"] svg');
    await expect(tree).toBeVisible();
    expect(await tree.locator('g[class*="treeNode"]').count()).toBeGreaterThanOrEqual(4);
    const step = page.locator('li[data-rule="product"]').first();
    await step.hover();
    await expect(tree.locator('[data-on]').first()).toBeVisible();
  });

  test('the simplification rewrites are listed in their own view', async ({ page }) => {
    await openExplorer(page, SPEC);
    await showView(page, 'Simplify');
    await expect(page.getByRole('list', { name: /Simplification rewrites/ })).toBeVisible();
  });

  test('order and point change the polynomial and the plot', async ({ page }) => {
    await openExplorer(page, SPEC);
    await formula(page).fill('exp(x)');
    const before = await canvasFingerprint(page, SPEC.picture);
    await page.getByRole('slider', { name: 'Taylor order' }).fill('2');
    await expect.poll(() => canvasFingerprint(page, SPEC.picture)).not.toBe(before);
    await page.getByRole('slider', { name: 'Expansion point' }).fill('0');
    await showView(page, 'Results');
    await expect.poll(async () => (await tex(page)).join('\n')).toContain('T_{2}(x) = 1+x+\\frac{1}{2}x^{2}');
    await expect(page.locator('table').filter({ hasText: 'f(k)(a)' }).first()).toBeVisible();
  });

  test('plot toggles, fit and keyboard pan change the picture', async ({ page }) => {
    await openExplorer(page, SPEC);
    const before = await canvasFingerprint(page, SPEC.picture);
    await openSection(page, /^Curves/);
    await page.getByRole('switch', { name: 'Tangent' }).click();
    await expect.poll(() => canvasFingerprint(page, SPEC.picture)).not.toBe(before);
    const mid = await canvasFingerprint(page, SPEC.picture);
    await page.locator(SPEC.picture).focus();
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => canvasFingerprint(page, SPEC.picture)).not.toBe(mid);
    const panned = await canvasFingerprint(page, SPEC.picture);
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect.poll(() => canvasFingerprint(page, SPEC.picture)).not.toBe(panned);
  });
});

test.describe('equa-plot', () => {
  test.use({ viewport: { width: 1280, height: 1900 } });
  const SPEC = SPECS[1]!;

  test('tan(x) is drawn in pieces: poles leave gaps', async ({ page }) => {
    await openExplorer(page, SPEC);
    await expect(readoutValue(page, 'Pieces drawn')).toHaveText(/^(9|10)$/); // sinc is one piece, tan(x) on [-10, 10] has 7
    const text = await readoutValue(page, 'Pieces drawn').textContent();
    expect(Number(text)).toBeGreaterThanOrEqual(7);
  });

  test('the language: a conditional, a loop and an error with its caret', async ({ page }) => {
    await openExplorer(page, SPEC);
    const first = page.getByRole('textbox', { name: 'f1(x) =' });
    const before = await canvasFingerprint(page, SPEC.picture);
    await first.fill('x < 0 ? -x : x^2');
    await expect.poll(() => canvasFingerprint(page, SPEC.picture)).not.toBe(before);
    await first.fill('2x');
    const error = page.locator('[class*="textError"]').first();
    await expect(error).toContainText('column 2');
    await expect(error).toContainText("missing operator before 'x'");
    await expect(error).toContainText('^');
    await first.fill('s := 0; for (var k := 1; k <= 9; k += 2) s += sin(k*x)/k; s');
    await expect(page.locator('[class*="textError"]')).toHaveCount(0);
  });

  test('parameters get sliders that move the curve', async ({ page }) => {
    await openExplorer(page, SPEC);
    // the Parameters example opens the Parameters section with a slider for a and for b
    await page.getByRole('button', { name: 'Parameters', exact: true }).click();
    await expect(page.getByRole('slider', { name: 'a', exact: true })).toBeVisible();
    await expect(page.getByRole('slider', { name: 'b', exact: true })).toBeVisible();
    const before = await canvasFingerprint(page, SPEC.picture);
    await page.getByRole('textbox', { name: 'a, value' }).fill('3');
    await page.getByRole('textbox', { name: 'a, value' }).press('Enter');
    await expect.poll(() => canvasFingerprint(page, SPEC.picture)).not.toBe(before);
    await page.getByRole('textbox', { name: 'New parameter' }).fill('x');
    await page.getByRole('button', { name: 'Add parameter' }).click();
    await expect(page.getByText("cannot be a parameter name")).toBeVisible();
  });

  test('several functions, a derivative overlay, pan, zoom and the range fields', async ({ page }) => {
    await openExplorer(page, SPEC);
    await page.getByRole('button', { name: 'Add function' }).click();
    await expect(page.getByRole('textbox', { name: 'f3(x) =' })).toBeVisible();
    const before = await canvasFingerprint(page, SPEC.picture);
    await page.getByRole('switch', { name: 'Derivative' }).first().click();
    await expect.poll(() => canvasFingerprint(page, SPEC.picture)).not.toBe(before);
    const xRange = await readoutValue(page, 'x range').textContent();
    const box = (await page.locator(SPEC.picture).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -400);
    await expect.poll(async () => readoutValue(page, 'x range').textContent()).not.toBe(xRange);
    await openSection(page, /^View/);
    await page.getByRole('textbox', { name: 'x min' }).fill('-1');
    await page.getByRole('textbox', { name: 'x min' }).press('Enter');
    await page.getByRole('textbox', { name: 'x max' }).fill('1');
    await page.getByRole('textbox', { name: 'x max' }).press('Enter');
    await expect.poll(async () => readoutValue(page, 'x range').textContent()).toContain('[−1, 1]');
    await page.getByRole('button', { name: 'Reset view' }).click();
    await expect.poll(async () => readoutValue(page, 'x range').textContent()).toContain('[−10, 10]');
  });

  test('the values at the cursor are in the HUD', async ({ page }) => {
    await openExplorer(page, SPEC);
    const box = (await page.locator(SPEC.picture).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2);
    await expect.poll(async () => readoutValue(page, 'f1').textContent()).not.toBe('–');
  });

  test('examples replace the functions and set parameters', async ({ page }) => {
    await openExplorer(page, SPEC);
    await page.getByRole('button', { name: 'Fourier sum', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'f1(x) =' })).toHaveValue(/for \(var k/);
    await page.getByRole('button', { name: 'Gamma', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'f1(x) =' })).toHaveValue('gamma(x)');
  });
});

test.describe('jpeg-codec', () => {
  test.use({ viewport: { width: 1280, height: 2000 } });
  const SPEC = SPECS[2]!;

  test('quality changes the file size and PSNR; the block shows 64 cells in every grid', async ({ page }) => {
    await openExplorer(page, SPEC);
    const sizeAt = async (q: string) => {
      await page.getByRole('slider', { name: 'Quality' }).fill(q);
      await expect.poll(async () => (await readoutValue(page, 'File size').textContent()) ?? '').not.toBe('');
      await page.waitForTimeout(300);
      return (await readoutValue(page, 'File size').textContent())!;
    };
    const low = await sizeAt('10');
    const high = await sizeAt('95');
    const bytes = (s: string) => (s.includes('kB') ? parseFloat(s) * 1024 : parseFloat(s));
    expect(bytes(high)).toBeGreaterThan(bytes(low) * 3);
    const psnr = async () => parseFloat((await readoutValue(page, 'PSNR').textContent()) ?? '0');
    const highPsnr = await psnr();
    await sizeAt('10');
    await page.waitForTimeout(300);
    expect(await psnr()).toBeLessThan(highPsnr - 5);
    await showView(page, 'Block');
    for (const name of ['DCT coefficients', 'Quantised coefficients', 'Reconstructed block', 'Error']) {
      await expect(page.getByRole('table', { name: new RegExp(name) }).locator('td')).toHaveCount(64);
    }
  });

  test('quality 100 reconstructs the block almost exactly (DCT round trip)', async ({ page }) => {
    await openExplorer(page, SPEC);
    await page.getByRole('slider', { name: 'Quality' }).fill('100');
    await page.waitForTimeout(400);
    await showView(page, 'Block');
    const errors = page.getByRole('table', { name: /^Error/ }).locator('td');
    const values = (await errors.allTextContents()).map((t) => Number(t.replace('−', '-')));
    expect(Math.max(...values.map(Math.abs))).toBeLessThanOrEqual(1.5);
    await showView(page, 'Picture');
    expect(parseFloat((await readoutValue(page, 'PSNR').textContent()) ?? '0')).toBeGreaterThan(35); // 4:2:0 subsampling of the sharp colour edges limits it
  });

  test('the code view lists the run-length and Huffman symbols of the block', async ({ page }) => {
    await openExplorer(page, SPEC);
    await showView(page, 'Code');
    const rows = page.getByRole('group', { name: 'Run-length and Huffman code of the block' }).locator('tbody tr');
    expect(await rows.count()).toBeGreaterThan(1);
    await expect(rows.first()).toContainText('DC difference');
    await expect(rows.last()).toContainText('End of block');
  });

  test('draw a block: the DC coefficient of a flat block is 8 times its level shift', async ({ page }) => {
    await openExplorer(page, SPEC);
    await page.getByRole('button', { name: 'Draw my own' }).click();
    await page.getByRole('button', { name: 'Flat' }).click();
    const dct = page.getByRole('table', { name: /DCT coefficients/ }).locator('td');
    await expect(dct.first()).toHaveText('176'); // 8 * (150 - 128)
    for (let i = 1; i < 64; i++) await expect(dct.nth(i)).toHaveText(/^(0|−0)$/);
    await page.getByRole('button', { name: 'Checkerboard' }).click();
    await expect(page.getByRole('table', { name: /Block editor/ }).locator('button').first()).toBeVisible();
    // painting a cell changes the samples
    const cell = page.getByRole('button', { name: /^Row 1, column 1, value/ });
    await cell.focus();
    await page.getByRole('slider', { name: 'Brush value' }).fill('0');
    await cell.press('Enter');
    await expect(cell).toHaveAccessibleName(/value 0/);
  });

  test('the file that can be saved is a real JPEG that the browser decodes', async ({ page }) => {
    await openExplorer(page, SPEC);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save as .jpg' }).click()]);
    const path = await download.path();
    const bytes = readFileSync(path!);
    expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);
    expect([bytes[bytes.length - 2], bytes[bytes.length - 1]]).toEqual([0xff, 0xd9]);
    const size = await page.evaluate(async (data) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(data)], { type: 'image/jpeg' }));
      return [bitmap.width, bitmap.height];
    }, [...bytes]);
    expect(size).toEqual([192, 128]);
  });

  test('clicking the picture moves the block', async ({ page }) => {
    await openExplorer(page, SPEC);
    const label = page.getByText(/^Block column/);
    const before = await label.textContent();
    const box = (await page.locator(SPEC.picture).boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.5);
    await expect.poll(async () => label.textContent()).not.toBe(before);
  });
});

test.describe('dnslib', () => {
  test.use({ viewport: { width: 1280, height: 2200 } });
  const SPEC = SPECS[3]!;

  test('the composed answer is encoded with pointers and decodes back to itself', async ({ page }) => {
    await openExplorer(page, SPEC);
    await expect(readoutValue(page, 'Decodes back')).toHaveText('exactly');
    expect(Number(await readoutValue(page, 'Pointers').textContent())).toBeGreaterThan(0);
    const size = Number(await readoutValue(page, 'Size').textContent());
    const plain = Number(await readoutValue(page, 'Without compression').textContent());
    expect(plain).toBeGreaterThan(size);
    // switching compression off removes the pointers and grows the message
    await openSection(page, /^Encoding/);
    await page.getByRole('switch', { name: 'Compress names' }).click();
    await expect(readoutValue(page, 'Pointers')).toHaveText('0');
    expect(Number(await readoutValue(page, 'Size').textContent())).toBe(plain);
  });

  test('hovering a byte describes its field and highlights it; a pointer is explained', async ({ page }) => {
    await openExplorer(page, SPEC);
    const detail = page.getByRole('region', { name: 'The field under the cursor' });
    const live = page.getByRole('group', { name: 'Live values' });
    await page.locator(`${SPEC.picture} g`).filter({ hasText: /^1a$/ }).first().hover();
    await expect(live).toContainText('Header, ID'); // the field and its value are in the live-values box
    await expect(live).toContainText('6699');
    await expect(detail).toContainText('Bytes 0 to 1');
    expect(await page.locator(`${SPEC.picture} path[marker-end]`).count()).toBeGreaterThan(0);
    // the Fields view lists a pointer and hovering its row shows the explanation
    await showView(page, 'Fields');
    const row = page.locator('tr', { hasText: 'pointer' }).first();
    await row.hover();
    await expect(detail).toContainText('Pointer:');
    await expect(detail).toContainText('has the top two bits 11');
  });

  test('editing the form: an invalid record is reported, a type change fills the syntax', async ({ page }) => {
    await openExplorer(page, SPEC);
    await openSection(page, /^Records/);
    const data = page.getByRole('textbox', { name: 'Record 2 data' });
    await data.fill('999.1.1.1');
    await expect(page.getByText("'999.1.1.1' is not an IPv4 address")).toBeVisible();
    await data.fill('192.0.2.77');
    await expect(page.getByText('is not an IPv4 address')).toHaveCount(0);
    await page.getByLabel('Record 2 type').selectOption('MX');
    await expect(data).toHaveValue('10 mail.example.org');
    await page.getByRole('button', { name: 'Query with EDNS' }).click();
    await openSection(page, /^EDNS\(0\)/);
    await expect(page.getByRole('switch', { name: 'Add an OPT record' })).toHaveAttribute('aria-checked', 'true');
    await showView(page, 'Fields');
    await expect(page.locator('tr', { hasText: 'UDP payload size' }).first()).toBeVisible();
  });

  test('decode hex: a valid message, then errors marked at their byte', async ({ page }) => {
    await openExplorer(page, SPEC);
    await page.getByRole('button', { name: 'Decode hex' }).click();
    await expect(page.getByRole('status').filter({ hasText: /^Decoding these bytes/ })).toHaveCount(0);
    await showView(page, 'Dig');
    await expect(page.getByLabel('The decoded message, in the layout of dig')).toContainText('www.example.org.');
    await page.getByRole('button', { name: 'Pointer to itself' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Error at byte 12');
    await expect(alert).toContainText('compression pointer does not point backwards');
    await showView(page, 'Bytes');
    await expect(page.locator(`${SPEC.picture} g[data-error]`)).toHaveCount(1);
    await page.getByRole('button', { name: 'Trailing byte' }).click();
    await expect(page.getByRole('alert')).toContainText('trailing data after the last record');
    await page.getByRole('button', { name: 'Reserved label type' }).click();
    await expect(page.getByRole('alert')).toContainText('unsupported label type');
    await page.getByRole('textbox', { name: 'Bytes in hex' }).fill('12 34 zz');
    await expect(page.getByRole('alert')).toContainText('not hexadecimal');
  });
});

test.describe('cryptographic-clang', () => {
  test.use({ viewport: { width: 1280, height: 2200 } });
  const SPEC = SPECS[4]!;
  const tab = (page: Page, name: string) => page.getByRole('group', { name: 'Algorithm' }).getByRole('button', { name, exact: true });

  test('AES: the FIPS-197 vectors are recognised and the rounds can be stepped', async ({ page }) => {
    await openExplorer(page, SPEC);
    await expect(page.getByRole('status').filter({ hasText: 'Matches C.1 AES-128' })).toContainText('69c4e0d86a7b0430d8cdb78070b4c55a');
    await page.getByRole('button', { name: 'FIPS-197 appendix B' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Matches FIPS-197 appendix B' })).toContainText('3925841d02dc09fbdc118597196a0b32');
    await page.getByRole('button', { name: 'C.3 AES-256' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Matches C.3 AES-256' })).toContainText('8ea2b7ca516745bfeafc49904b496089');
    await expect(readoutValue(page, 'Rounds')).toHaveText('14');
    const before = await svgFingerprint(page, SPEC.picture);
    await openSection(page, /^Round\b/);
    await page.getByRole('slider', { name: 'Round' }).fill('5');
    await expect.poll(() => svgFingerprint(page, SPEC.picture)).not.toBe(before);
    await page.getByRole('button', { name: 'Step the round animation forward' }).click();
  });

  test('AES: appendix B round 1 states are on screen', async ({ page }) => {
    await openExplorer(page, SPEC);
    await page.getByRole('button', { name: 'FIPS-197 appendix B' }).click();
    await openSection(page, /^Round\b/);
    await page.getByRole('slider', { name: 'Round' }).fill('1');
    const text = (await page.locator(SPEC.picture).textContent())!;
    // after SubBytes the first column is d4 27 11 ae (FIPS-197 appendix B, round 1)
    expect(text).toContain('d4');
    expect(text.replace(/\s+/g, '')).toContain('d42711ae');
  });

  test('AES: a bad key is explained, the avalanche reaches about half of the bits', async ({ page }) => {
    await openExplorer(page, SPEC);
    const bits = Number(await readoutValue(page, 'Differing output bits').textContent());
    expect(bits).toBeGreaterThan(40);
    expect(bits).toBeLessThan(90);
    await showView(page, 'Spread');
    await expect(page.getByRole('img', { name: /Number of differing bits between the two encryptions/ })).toBeVisible();
    await page.getByRole('textbox', { name: 'Key (hex)' }).fill('0011');
    await expect(page.getByText(/The key has 2 bytes; it needs 16 or 24 or 32/).first()).toBeVisible();
    await page.getByRole('textbox', { name: 'Key (hex)' }).fill('zz');
    await expect(page.getByText('The key must be hexadecimal').first()).toBeVisible();
  });

  test('AES: the key schedule lists every round key', async ({ page }) => {
    await openExplorer(page, SPEC);
    await showView(page, 'Keys');
    await expect(page.getByRole('table', { name: 'Key schedule: the round keys' }).locator('tbody tr')).toHaveCount(11);
  });

  test('textbook RSA: p = 61, q = 53, e = 17 and the warnings', async ({ page }) => {
    await openExplorer(page, SPEC);
    await tab(page, 'Textbook RSA').click();
    await page.getByRole('button', { name: /p = 61, q = 53/ }).click();
    await expect(readoutValue(page, 'Modulus')).toHaveText('3233');
    await expect(readoutValue(page, 'Totient')).toHaveText('3120');
    await expect(page.getByRole('status').filter({ hasText: 'Encrypt' })).toContainText('2790');
    await expect(page.getByRole('status').filter({ hasText: 'Encrypt' })).toContainText('the message again');
    await showView(page, 'Pitfalls');
    const weaknesses = page.getByRole('table', { name: 'Weaknesses of unpadded RSA' });
    await expect(weaknesses.getByRole('cell', { name: 'Deterministic' })).toBeVisible();
    await expect(weaknesses.getByRole('cell', { name: 'Malleable' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Prime p' }).fill('60');
    await expect(page.getByRole('alert')).toContainText('not a prime');
    await page.getByRole('textbox', { name: 'Prime p' }).fill('61');
    await page.getByRole('textbox', { name: 'Message m (a number below n)' }).fill('4000');
    await expect(page.getByRole('alert').first()).toContainText('smaller than the modulus');
  });

  test('textbook RSA: the steps view shows square-and-multiply and the Euclidean algorithm', async ({ page }) => {
    await openExplorer(page, SPEC);
    await tab(page, 'Textbook RSA').click();
    await showView(page, 'Steps');
    await expect(page.getByRole('table', { name: 'Square and multiply steps' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Extended Euclidean algorithm' })).toBeVisible();
  });

  test('signature: accepted, then rejected after a change', async ({ page }) => {
    await openExplorer(page, SPEC);
    await tab(page, 'Signature').click();
    await expect(page.getByRole('status').filter({ hasText: 'Verification succeeds' })).toBeVisible();
    await page.getByRole('button', { name: 'Change the message after signing' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Verification fails' })).toContainText('message changed');
    await page.getByRole('button', { name: /The message was changed/ }).click();
    await page.getByRole('button', { name: 'Flip one bit of the signature' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Verification fails' })).toContainText('signature');
    await expect(readoutValue(page, 'SHA-256 of the message')).toHaveText('b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9');
  });

  test('OAEP: a new seed gives another ciphertext, a wrong label fails', async ({ page }) => {
    await openExplorer(page, SPEC);
    await tab(page, 'OAEP').click();
    await expect(page.getByRole('status').filter({ hasText: 'Decryption succeeds' })).toContainText('attack at dawn');
    await showView(page, 'Ciphertext');
    const cipher = page.getByLabel('Ciphertext in hexadecimal', { exact: true });
    const first = await cipher.textContent();
    expect(first).toHaveLength(512);
    await openSection(page, /^Seed/);
    await page.getByRole('button', { name: 'New random seed' }).click();
    await expect.poll(async () => cipher.textContent()).not.toBe(first);
    await expect(page.getByText(/Completely different/)).toBeVisible();
    await page.getByRole('button', { name: 'Decrypt with the wrong label' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Decryption fails' })).toContainText('label hash');
    await page.getByRole('button', { name: /Decrypting with the wrong label/ }).click();
    await page.getByRole('button', { name: 'Flip one ciphertext bit' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Decryption fails' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('x'.repeat(200));
    await expect(page.getByText(/200 bytes: at most 190/)).toBeVisible();
  });

  test('changing the algorithm keeps the full-screen workbench open', async ({ page }) => {
    await openExplorer(page, SPEC);
    await page.getByRole('button', { name: 'Full screen' }).click();
    await tab(page, 'Signature').click();
    await expect(frame(page)).toHaveAttribute('data-workbench', 'true');
    await expect(page.getByRole('status').filter({ hasText: 'Verification succeeds' })).toBeVisible();
  });
});

test.describe('cryptography-analysis', () => {
  test.use({ viewport: { width: 1280, height: 2000 } });
  const SPEC = SPECS[5]!;
  const rows = (page: Page) => page.getByRole('group', { name: 'Data table' }).locator('tbody tr');
  const table = (page: Page) => page.getByRole('button', { name: 'Show the values as a table' });

  test('times: ML-KEM is the fastest to encapsulate and the table lists the same algorithms', async ({ page }) => {
    await openExplorer(page, SPEC);
    await expect(readoutValue(page, 'Fastest')).toHaveText('ML-KEM-512');
    await table(page).click();
    expect(await rows(page).count()).toBe(Number(await readoutValue(page, 'Algorithms').textContent()));
    await expect(rows(page).first()).toContainText('ML-KEM-512');
    await expect(page.getByLabel('The selected algorithm')).toContainText('median 6.40');
  });

  test('filters: classical only, a category and groups change what is shown', async ({ page }) => {
    await openExplorer(page, SPEC);
    await table(page).click();
    const all = await rows(page).count();
    await page.getByRole('group', { name: 'Kind' }).getByRole('button', { name: 'Classical' }).click();
    await expect.poll(() => rows(page).count()).toBeLessThan(all);
    for (const t of await rows(page).locator('td:first-child').allTextContents()) expect(t).toMatch(/RSA|ECDSA/);
    await page.getByRole('group', { name: 'Kind' }).getByRole('button', { name: 'All' }).click();
    await openSection(page, /^Security level/);
    await page.getByRole('button', { name: 'category 5' }).click();
    await expect.poll(() => rows(page).count()).toBeLessThan(all);
    await page.getByRole('button', { name: 'category 5' }).click();
    await openSection(page, /^Groups/);
    await page.getByRole('button', { name: 'FrodoKEM' }).click();
    await expect.poll(() => rows(page).count()).toBeLessThan(all);
    await expect(rows(page).filter({ hasText: 'FrodoKEM' })).toHaveCount(0);
  });

  test('operations and message sizes: key generation of RSA is orders of magnitude slower', async ({ page }) => {
    await openExplorer(page, SPEC);
    await page.getByLabel('Operation').selectOption('keygen');
    await expect(readoutValue(page, 'Slowest')).toContainText('RSA-4096');
    await page.getByLabel('Operation').selectOption('forward');
    await page.getByLabel('Message size').selectOption('766');
    await expect(page.getByLabel('Message size')).toHaveValue('766');
  });

  test('sizes and the classical against post-quantum plot', async ({ page }) => {
    await openExplorer(page, SPEC);
    await showView(page, 'Sizes', 'Chart');
    await table(page).click();
    await expect(page.getByRole('group', { name: 'Data table' }).locator('th', { hasText: 'Public key' })).toBeVisible();
    await table(page).click();
    await expect(readoutValue(page, 'Smallest key')).toBeVisible();
    await showView(page, 'Trade-off', 'Chart');
    const picture = page.locator(SPEC.picture);
    expect(await picture.locator('circle').count()).toBeGreaterThan(5);
    expect(await picture.locator('rect[rx="2"]').count()).toBeGreaterThan(2); // classical algorithms are squares
    const before = await svgFingerprint(page, SPEC.picture);
    await page.getByLabel('Task').selectOption('signature');
    await expect.poll(() => svgFingerprint(page, SPEC.picture)).not.toBe(before);
  });

  test('the arrow keys move through the algorithms and the selected one is described', async ({ page }) => {
    await openExplorer(page, SPEC);
    await page.getByRole('img', { name: /median time per algorithm/ }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByLabel('The selected algorithm')).toContainText('ML-KEM-768');
  });

  test('values come from the committed results; a CSV of the filtered rows can be saved', async ({ page }) => {
    await openExplorer(page, SPEC);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download these rows/ }).click()]);
    const csv = readFileSync((await download.path())!, 'utf8');
    expect(csv.split('\n')[0]).toContain('median_us');
    expect(csv).toContain('ML-KEM-512,keygen');
    await expect(page.getByText('Machine, compiler and library versions of the run')).toBeVisible();
  });
});

test.describe('solvatore', () => {
  test.use({ viewport: { width: 1280, height: 2400 } });
  const SPEC = SPECS[6]!;
  const status = (page: Page) => page.getByRole('status').filter({ hasText: /^(After|After \d)/ });

  test('one constant bit and 4 rounds: output bits 0, 4, 8 and 12 are balanced', async ({ page }) => {
    await openExplorer(page, SPEC);
    await expect(status(page)).toContainText('4 output bits are balanced: 0, 4, 8, 12');
    await showView(page, 'Bits');
    await expect(page.getByRole('button', { name: 'bit 0 balanced' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'bit 1 trail exists' })).toBeVisible();
  });

  test('rounds and constant bits change the result as in the project', async ({ page }) => {
    await openExplorer(page, SPEC);
    await page.getByRole('slider', { name: 'Rounds' }).fill('3');
    await expect(status(page)).toContainText('16 output bits are balanced');
    await page.getByRole('slider', { name: 'Rounds' }).fill('5');
    await expect(status(page)).toContainText('no output bit is balanced');
    await page.getByRole('slider', { name: 'Rounds' }).fill('4');
    await page.getByRole('button', { name: /Input bit 1, cell 0: constant/ }).click();
    await page.getByRole('button', { name: /Input bit 0, cell 0: active/ }).click();
    // the project: constant bit 0 keeps all 16 output bits balanced for 4 rounds
    await expect(status(page)).toContainText('with bit 0 constant, 16 output bits are balanced');
  });

  test('a trail is drawn for an unbalanced bit and none for a balanced one', async ({ page }) => {
    await openExplorer(page, SPEC);
    await showView(page, 'Bits');
    await page.getByRole('button', { name: 'bit 5 trail exists' }).click(); // opens its trail
    await page.getByRole('slider', { name: 'Round shown' }).fill('4');
    await expect(page.getByText(/Round 4 of the trail/)).toBeVisible();
    await expect(page.locator(`${SPEC.picture} circle[data-target]`)).toHaveCount(1);
    const last = await svgFingerprint(page, SPEC.picture);
    await page.getByRole('slider', { name: 'Round shown' }).fill('2');
    await expect(page.getByText(/Round 2 of the trail/)).toBeVisible();
    await expect.poll(() => svgFingerprint(page, SPEC.picture)).not.toBe(last);
    await showView(page, 'Bits');
    await page.getByRole('button', { name: 'bit 4 balanced' }).click();
    await expect(page.getByText(/is balanced after 4 rounds: no trail reaches it/)).toBeVisible();
  });

  test('the check by encryption confirms the balanced bits for every key', async ({ page }) => {
    await openExplorer(page, SPEC);
    await showView(page, 'Check');
    await page.getByRole('button', { name: 'Run the check' }).click();
    const table = page.getByRole('region', { name: 'Check by encryption' }).locator('tbody tr');
    await expect(table).toHaveCount(16);
    await expect(table.nth(0)).toContainText('12 of 12 keys');
    await expect(table.nth(0)).toContainText('balanced: confirmed');
    await expect(page.getByText('CONTRADICTED')).toHaveCount(0);
  });

  test('the scan lists every single constant bit and selecting a cell loads it', async ({ page }) => {
    await openExplorer(page, SPEC);
    await showView(page, 'Scan');
    await page.getByRole('button', { name: /Scan 16 bits/ }).click();
    const scan = page.getByRole('region', { name: 'Scan of single constant bits' });
    await expect(scan.locator('tbody tr')).toHaveCount(5, { timeout: 30_000 });
    // three rounds balance every bit, four keep bits 0, 4, 8, 12 for constant bits 1 to 3
    await expect(scan.getByRole('button', { name: /^Constant bit 1, 4 rounds: 4 balanced bits/ })).toHaveText('4');
    await expect(scan.getByRole('button', { name: /^Constant bit 0, 4 rounds: 16 balanced bits/ })).toHaveText('16');
    await expect(scan.getByRole('button', { name: /^Constant bit 0, 5 rounds: 0 balanced bits/ })).toHaveText('0');
    await scan.getByRole('button', { name: /^Constant bit 2, 4 rounds/ }).click();
    await expect(page.getByRole('button', { name: /Input bit 2, cell 0: constant/ })).toBeVisible();
  });

  test('the rules and the S-box table are shown with KaTeX', async ({ page }) => {
    await openExplorer(page, SPEC);
    await showView(page, 'Rules');
    await expect(page.getByText('COPY', { exact: true })).toBeVisible();
    await expect(page.getByText('AND', { exact: true })).toBeVisible();
    expect(await page.locator('[aria-label="The rules"] .katex').count()).toBeGreaterThanOrEqual(4);
    await expect(page.getByRole('group', { name: 'Division trail table of the PRESENT S-box' }).locator('tbody tr')).toHaveCount(16);
  });
});
