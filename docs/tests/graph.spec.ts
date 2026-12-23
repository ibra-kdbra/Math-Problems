/**
 * Knowledge graph (issues #385, #386, #387): the dataset matches the repository's model, the graph
 * island (canvas, search, filters, panel, minimap, keyboard, touch, URL state) works, and concept pages
 * link back to every project that uses them.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { axeViolations, canvasHasInk, setTheme, watchErrors } from './helpers';

interface Graph {
  nodes: { id: string; type: string; label: string; url: string }[];
  edges: { source: string; target: string; type: string }[];
}

test('graph.json is well formed', async ({ request }) => {
  const graph = (await (await request.get('/graph.json')).json()) as Graph;
  const ids = new Set(graph.nodes.map((n) => n.id));
  expect(ids.size, 'unique ids').toBe(graph.nodes.length);
  for (const e of graph.edges) {
    expect(ids.has(e.source), `edge source ${e.source}`).toBe(true);
    expect(ids.has(e.target), `edge target ${e.target}`).toBe(true);
  }
  const types = new Set(graph.nodes.map((n) => n.type));
  expect([...types].sort()).toEqual(['concept', 'domain', 'project']);
  for (const p of graph.nodes.filter((n) => n.type === 'project')) {
    expect(graph.edges.some((e) => e.source === p.id && e.type === 'uses'), `${p.id} uses a concept`).toBe(true);
  }
});

test('graph.json has the same nodes and edges as scripts/validate_manifests.py --graph', async ({ request }) => {
  let reference: Graph;
  try {
    const out = join(mkdtempSync(join(tmpdir(), 'graph-')), 'graph.json');
    execFileSync('python3', ['../scripts/validate_manifests.py', '--graph', out], { stdio: 'pipe' });
    reference = JSON.parse(readFileSync(out, 'utf8')) as Graph;
  } catch {
    test.skip(true, 'python3 with pyyaml and jsonschema is not available');
    return;
  }
  const graph = (await (await request.get('/graph.json')).json()) as Graph;
  const key = (n: Graph['nodes'][number]) => `${n.id}|${n.type}|${n.label}`;
  expect(graph.nodes.map(key).sort()).toEqual(reference.nodes.map(key).sort());
  const edge = (e: Graph['edges'][number]) => `${e.source}>${e.target}|${e.type}`;
  expect(graph.edges.map(edge).sort()).toEqual(reference.edges.map(edge).sort());
});

test('every node of the graph has a page', async ({ request }) => {
  const graph = (await (await request.get('/graph.json')).json()) as Graph;
  for (const n of graph.nodes) {
    const response = await request.get(n.url);
    expect(response.status(), n.url).toBe(200);
  }
});

test('concept pages link back to every project that uses them', async ({ page, request }) => {
  const graph = (await (await request.get('/graph.json')).json()) as Graph;
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  for (const id of ['concept:lorenz-system', 'concept:escape-time-algorithm', 'concept:metaheuristics']) {
    const concept = byId.get(id);
    if (!concept) continue;
    await page.goto(concept.url);
    const users = graph.edges.filter((e) => e.type === 'uses' && e.target === id).map((e) => byId.get(e.source)!);
    for (const p of users) {
      await expect(page.locator(`.card-list a[href="${p.url}"]`), `${id} -> ${p.id}`).toHaveCount(1);
    }
  }
});

interface EngineState {
  hovered: string | null;
  selected: string | null;
  lit: number;
  visible: number;
  k: number;
  x: number;
  y: number;
  width: number;
  height: number;
  animating: boolean;
}
interface EngineStats {
  frames: number;
  drawMs: number;
  maxDrawMs: number;
  labels: number;
  k: number;
}
type EngineHandle = {
  screenPos(id: string): { x: number; y: number; r: number } | null;
  state(): EngineState;
  stats(): EngineStats;
  nodes: { id: string }[];
};

const CANVAS = '[data-graph-canvas] canvas';

/** The engine object the island attaches to its canvas (see engine.ts). */
async function state(page: Page): Promise<EngineState> {
  return page.evaluate((sel) => (document.querySelector(sel) as unknown as { __engine: EngineHandle }).__engine.state(), CANVAS);
}
async function stats(page: Page): Promise<EngineStats> {
  return page.evaluate((sel) => (document.querySelector(sel) as unknown as { __engine: EngineHandle }).__engine.stats(), CANVAS);
}
async function nodeCount(page: Page): Promise<number> {
  return page.evaluate((sel) => (document.querySelector(sel) as unknown as { __engine: EngineHandle }).__engine.nodes.length, CANVAS);
}

async function openGraph(page: Page, search = '') {
  await page.goto(`/graph/${search}`);
  await expect(page.locator('[data-graph-app][data-ready]')).toHaveCount(1);
  await settle(page);
}

/** Waits until the camera tween and fades are over. */
async function settle(page: Page) {
  await expect.poll(async () => (await state(page)).animating, { timeout: 8000 }).toBe(false);
}

/** Page coordinates of a node's centre. */
async function nodePoint(page: Page, id: string) {
  const pos = await page.evaluate(([sel, nodeId]) => (document.querySelector(sel!) as unknown as { __engine: EngineHandle }).__engine.screenPos(nodeId!), [CANVAS, id]);
  const box = (await page.locator(CANVAS).boundingBox())!;
  return { x: box.x + pos!.x, y: box.y + pos!.y };
}

test.describe('graph page', () => {
  test('draws every node and edge on a canvas without errors', async ({ page, request }) => {
    const errors = watchErrors(page);
    const graph = (await (await request.get('/graph.json')).json()) as Graph;
    await openGraph(page);
    expect(await nodeCount(page)).toBe(graph.nodes.length);
    expect(await canvasHasInk(page, CANVAS, 2000)).toBe(true);
    await expect(page.locator('[data-graph-app] h1')).toHaveText('Knowledge graph');
    expect((await stats(page)).labels).toBeGreaterThan(8);
    expect(errors).toEqual([]);
  });

  test('is cheap to draw and idle when nothing moves', async ({ page }) => {
    await openGraph(page);
    const before = await stats(page);
    await page.waitForTimeout(600);
    const after = await stats(page);
    expect(after.frames, 'no frames while idle').toBe(before.frames);
    expect(before.drawMs, 'average draw time in ms').toBeLessThan(8);
  });

  test('hover highlights the neighbourhood and click focuses the node with a panel', async ({ page }) => {
    await openGraph(page);
    let p = await nodePoint(page, 'project:lorenz-attractor');
    await page.mouse.move(p.x, p.y);
    await expect.poll(async () => (await state(page)).hovered).toBe('project:lorenz-attractor');
    expect((await state(page)).lit).toBeGreaterThan(3);
    await page.mouse.click(p.x, p.y);
    const panel = page.locator('[data-graph-panel]');
    await expect(panel).toHaveAttribute('data-node', 'project:lorenz-attractor');
    await expect(panel.locator('[data-panel-title]')).toHaveText('Lorenz Attractor');
    await expect(panel.locator('[data-graph-open]')).toHaveAttribute('href', '/math-chaos/lorenz-attractor/');
    expect(new URL(page.url()).searchParams.get('focus')).toBe('project:lorenz-attractor');
    await settle(page);
    // The camera framed the node, in the part of the stage the panel leaves free.
    expect((await state(page)).k).toBeGreaterThan(1.2);
    p = await nodePoint(page, 'project:lorenz-attractor');
    const box = (await page.locator('[data-graph-stage]').boundingBox())!;
    expect(p.x).toBeGreaterThan(box.x);
    expect(p.x).toBeLessThan(box.x + box.width * 0.75);
    // A neighbour in the panel moves the focus.
    await panel.getByRole('button', { name: 'Lorenz system' }).click();
    await expect(panel.locator('[data-panel-title]')).toHaveText('Lorenz system');
    await panel.getByRole('button', { name: 'Close panel' }).click();
    await expect(panel).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get('focus')).toBeNull();
  });

  test('double click opens the page', async ({ page }) => {
    await openGraph(page);
    const p = await nodePoint(page, 'project:lorenz-attractor');
    await Promise.all([page.waitForURL('**/math-chaos/lorenz-attractor/'), page.mouse.dblclick(p.x, p.y)]);
  });

  test('double click also opens the page of a node that the panel covers after the first click', async ({ page, request }) => {
    const graph = (await (await request.get('/graph.json')).json()) as Graph;
    await openGraph(page);
    // The project furthest to the right, where the panel opens.
    const id = await page.evaluate((sel) => {
      const engine = (document.querySelector(sel) as unknown as { __engine: EngineHandle }).__engine;
      const x = (n: { id: string }) => engine.screenPos(n.id)!.x;
      return engine.nodes.filter((n) => n.id.startsWith('project:')).sort((a, b) => x(b) - x(a))[0]!.id;
    }, CANVAS);
    const p = await nodePoint(page, id);
    await page.mouse.click(p.x, p.y);
    const panel = page.locator('[data-graph-panel]');
    await expect(panel).toHaveAttribute('data-node', id);
    const cover = (await panel.boundingBox())!;
    expect(p.x).toBeGreaterThan(cover.x);
    expect(p.y).toBeGreaterThan(cover.y);
    await openGraph(page);
    const url = graph.nodes.find((n) => n.id === id)!.url;
    await Promise.all([page.waitForURL(`**${url}`), page.mouse.dblclick(p.x, p.y)]);
  });

  test('the URL restores the focused node, from ?focus= and from the hash', async ({ page }) => {
    await openGraph(page, '?focus=project:lenia');
    await expect(page.locator('[data-graph-panel] [data-panel-title]')).toHaveText('Lenia');
    await page.goto('/graph/#concept:lorenz-system');
    await expect(page.locator('[data-graph-panel] [data-panel-title]')).toHaveText('Lorenz system');
  });

  test('search is a keyboard combobox', async ({ page }) => {
    await openGraph(page);
    const input = page.locator('[data-graph-search]');
    await input.fill('lorenz sys');
    const options = page.locator('[data-graph-results] [role="option"]');
    await expect(options.first()).toContainText('Lorenz system');
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    await input.fill('lorenz');
    await expect(options).toHaveCount(3);
    await input.press('ArrowDown');
    await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
    await input.press('ArrowUp');
    await input.press('ArrowUp');
    await expect(options.nth(2)).toHaveAttribute('aria-selected', 'true');
    await input.press('Enter');
    const chosen = await page.locator('[data-graph-panel]').getAttribute('data-node');
    expect(chosen).toMatch(/^(project|concept):/);
    expect(new URL(page.url()).searchParams.get('focus')).toBe(chosen);
    await input.fill('zzzzqq');
    await expect(page.locator('[data-graph-results]')).toContainText('No node matches');
    await input.press('Escape');
    await expect(input).toHaveValue('');
  });

  test('filters hide nodes', async ({ page }) => {
    await openGraph(page);
    const total = (await state(page)).visible;
    await page.uncheck('[data-graph-type="concept"]');
    await expect.poll(async () => (await state(page)).visible).toBeLessThan(total - 50);
    await page.check('[data-graph-type="concept"]');
    await page.click('[data-graph-domains="none"]');
    await expect.poll(async () => (await state(page)).visible).toBe(0);
    await page.click('[data-graph-domains="all"]');
    await expect.poll(async () => (await state(page)).visible).toBe(total);
    await page.uncheck('[data-graph-domain="cryptography"]');
    await expect.poll(async () => (await state(page)).visible).toBeLessThan(total);
  });

  test('the keyboard moves between nodes, zooms and clears', async ({ page }) => {
    await openGraph(page);
    await page.locator('[data-graph-canvas]').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('[data-graph-panel]')).toHaveCount(1);
    const first = await page.locator('[data-graph-panel]').getAttribute('data-node');
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => page.locator('[data-graph-panel]').getAttribute('data-node')).not.toBe(first);
    const k0 = (await state(page)).k;
    await page.keyboard.press('+');
    await expect.poll(async () => (await state(page)).k).toBeGreaterThan(k0 * 1.2);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-graph-panel]')).toHaveCount(0);
    await page.keyboard.press('0');
    await expect.poll(async () => (await state(page)).selected).toBeNull();
  });

  test('wheel zooms, drag pans, the buttons and the minimap move the view', async ({ page }) => {
    await openGraph(page);
    const box = (await page.locator(CANVAS).boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const s0 = await state(page);
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, -400);
    await expect.poll(async () => (await state(page)).k).toBeGreaterThan(s0.k * 1.3);
    const s1 = await state(page);
    // Drag from an empty spot.
    const start = { x: box.x + box.width - 30, y: box.y + box.height - 30 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x - 120, start.y - 60, { steps: 6 });
    await page.mouse.up();
    const s2 = await state(page);
    expect(s1.x - s2.x).toBeGreaterThan(100);
    await page.click('[data-graph-zoom="in"]');
    await expect.poll(async () => (await state(page)).k).toBeGreaterThan(s2.k * 1.3);
    await page.click('[data-graph-zoom="reset"]');
    await expect.poll(async () => Math.abs((await state(page)).k - s0.k)).toBeLessThan(0.05);
    // The minimap recentres the view.
    const mini = (await page.locator('[data-graph-minimap]').boundingBox())!;
    const before = await state(page);
    await page.mouse.click(mini.x + mini.width * 0.85, mini.y + mini.height * 0.25);
    await expect.poll(async () => Math.abs((await state(page)).x - before.x)).toBeGreaterThan(20);
  });

  test('two fingers pinch to zoom', async ({ page }) => {
    await openGraph(page);
    const box = (await page.locator(CANVAS).boundingBox())!;
    const k0 = (await state(page)).k;
    await page.evaluate(
      ({ x, y }) => {
        const c = document.querySelector('[data-graph-canvas] canvas')!;
        const fire = (type: string, id: number, cx: number, cy: number) =>
          c.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: cx, clientY: cy, bubbles: true, isPrimary: id === 1 }));
        fire('pointerdown', 1, x - 40, y);
        fire('pointerdown', 2, x + 40, y);
        for (let i = 1; i <= 8; i++) {
          fire('pointermove', 1, x - 40 - i * 12, y);
          fire('pointermove', 2, x + 40 + i * 12, y);
        }
        fire('pointerup', 1, x - 136, y);
        fire('pointerup', 2, x + 136, y);
      },
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    );
    expect((await state(page)).k).toBeGreaterThan(k0 * 2);
  });

  test('the list view links every node', async ({ page, request }) => {
    const graph = (await (await request.get('/graph.json')).json()) as Graph;
    await page.goto('/graph/');
    await expect(page.locator('.graph-list li[id^="list-"]')).toHaveCount(graph.nodes.length);
    await page.getByRole('link', { name: 'List view' }).first().click();
    await expect(page.locator('#graph-list')).toBeInViewport();
  });

  test('works on a phone: no overflow, filters open, panel as a sheet', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openGraph(page, '?focus=project:lenia');
    await expect(page.locator('[data-graph-panel] [data-panel-title]')).toHaveText('Lenia');
    await expect(page.locator('[data-graph-stage]')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page.locator('[data-graph-filters]')).toBeHidden();
    await page.getByRole('button', { name: 'Filters' }).click();
    await expect(page.locator('[data-graph-filters]')).toBeVisible();
    const sheet = (await page.locator('[data-graph-panel]').boundingBox())!;
    expect(sheet.x).toBeGreaterThanOrEqual(0);
    expect(sheet.x + sheet.width).toBeLessThanOrEqual(375);
  });

  test('reduced motion: the camera jumps and nothing is left running', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openGraph(page);
    const overview = (await state(page)).k;
    const p = await nodePoint(page, 'project:lenia');
    await page.mouse.click(p.x, p.y);
    await expect(page.locator('[data-graph-panel]')).toHaveCount(1);
    await expect.poll(async () => (await state(page)).animating).toBe(false);
    // How close it gets depends on how far away the neighbours of the project are.
    expect((await state(page)).k).toBeGreaterThan(1.2 * overview);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`is accessible in the ${theme} theme`, async ({ page }) => {
      await setTheme(page, theme);
      await openGraph(page, '?focus=project:lorenz-attractor');
      expect(await axeViolations(page)).toEqual([]);
    });
  }

  test('follows the theme switch', async ({ page }) => {
    await setTheme(page, 'light');
    await openGraph(page);
    const sample = () =>
      page.evaluate((sel) => {
        const c = document.querySelector(sel) as HTMLCanvasElement;
        const d = c.getContext('2d')!.getImageData(4, 4, 1, 1).data;
        return d[0]! + d[1]! + d[2]!;
      }, CANVAS);
    const light = await sample();
    await setTheme(page, 'dark');
    await expect.poll(sample).toBeLessThan(light - 200);
  });
});
