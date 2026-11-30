/**
 * Knowledge graph (issues #385, #386, #387): the dataset matches the repository's model, the graph
 * page renders and responds to hover, search, filters and clicks, and concept pages link back to
 * every project that uses them.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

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

test.describe('graph page', () => {
  test('renders every node and edge', async ({ page, request }) => {
    const graph = (await (await request.get('/graph.json')).json()) as Graph;
    await page.goto('/graph/');
    await expect(page.locator('[data-graph-app][data-ready]')).toHaveCount(1);
    await expect(page.locator('.gn')).toHaveCount(graph.nodes.length);
    await expect(page.locator('.ge')).toHaveCount(graph.edges.length);
  });

  test('hover highlights the neighbourhood and click opens the page', async ({ page }) => {
    await page.goto('/graph/');
    const dot = page.locator('.gn[data-id="project:lorenz-attractor"] .gn-dot');
    await dot.hover();
    await expect(page.locator('[data-graph-viewport].is-focused')).toHaveCount(1);
    await expect(page.locator('[data-card-title]')).toHaveText('Lorenz Attractor');
    expect(await page.locator('.gn.is-lit').count()).toBeGreaterThan(3);
    await Promise.all([page.waitForURL('**/math-chaos/lorenz-attractor/'), dot.click()]);
  });

  test('search selects a node and filters hide nodes', async ({ page }) => {
    await page.goto('/graph/');
    await page.fill('[data-graph-search]', 'lorenz sys');
    await expect(page.locator('[data-graph-results] [role="option"]').first()).toContainText('Lorenz system');
    await page.keyboard.press('Enter');
    await expect(page.locator('.gn.is-current')).toHaveAttribute('data-id', 'concept:lorenz-system');
    await expect(page.locator('[data-card-link]')).toHaveAttribute('href', '/concepts/lorenz-system/');
    expect(new URL(page.url()).searchParams.get('focus')).toBe('concept:lorenz-system');

    await page.uncheck('[data-graph-type="concept"]');
    await expect(page.locator('.gn--concept:visible')).toHaveCount(0);
    await expect(page.locator('.gn--project:visible').first()).toBeVisible();
    await page.click('[data-graph-domains="none"]');
    await expect(page.locator('.gn:visible')).toHaveCount(0);
  });

  test('the list view links every node', async ({ page, request }) => {
    const graph = (await (await request.get('/graph.json')).json()) as Graph;
    await page.goto('/graph/');
    await expect(page.locator('.graph-list li[id^="list-"]')).toHaveCount(graph.nodes.length);
  });

  test('works on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/graph/?focus=project:lenia');
    await expect(page.locator('.gn.is-current')).toHaveAttribute('data-id', 'project:lenia');
    await expect(page.locator('[data-graph-stage]')).toBeInViewport();
  });
});
