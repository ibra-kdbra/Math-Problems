/**
 * Force-directed layouts computed at build time with d3-force (deterministic: d3-force seeds its own
 * random source). The full-graph layout seeds the interactive /graph/ page so the first frame is
 * already a stable picture; local layouts render as static SVG on project and concept pages.
 */
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';
import type { EdgeType, GraphEdge, GraphNode, Knowledge, NodeType } from './knowledge';

export interface LaidOutNode extends GraphNode {
  x: number;
  y: number;
  degree: number;
  hue: number;
}

interface SimNode extends SimulationNodeDatum {
  id: string;
  type: NodeType;
  degree: number;
}

type SimLink = SimulationLinkDatum<SimNode> & { type: EdgeType };

export const NODE_RADIUS: Record<NodeType, (degree: number) => number> = {
  domain: (d) => 11 + Math.min(6, Math.sqrt(d) * 1.1),
  project: (d) => 5.5 + Math.min(4, Math.sqrt(d)),
  concept: (d) => 3.5 + Math.min(3.5, Math.sqrt(d) * 0.9),
};

const LINK_DISTANCE: Record<EdgeType, number> = {
  'in-domain': 70,
  broader: 34,
  uses: 46,
  related: 60,
};

export interface LayoutOptions {
  ticks?: number;
  charge?: number;
  /** Extra collision padding (room for labels). */
  padding?: number;
  /** Pin this node at the origin. */
  focus?: string;
}

export function layout(nodes: GraphNode[], edges: GraphEdge[], k: Knowledge, options: LayoutOptions = {}): LaidOutNode[] {
  const { ticks = 400, charge = -140, padding = 4, focus } = options;
  const degree = new Map<string, number>();
  for (const e of edges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }
  const sim: SimNode[] = nodes.map((n) => ({
    id: n.id,
    type: n.type,
    degree: degree.get(n.id) ?? 0,
    ...(n.id === focus ? { fx: 0, fy: 0 } : {}),
  }));
  const links: SimLink[] = edges.map((e) => ({ source: e.source, target: e.target, type: e.type }));

  const simulation = forceSimulation<SimNode>(sim)
    .force(
      'link',
      forceLink<SimNode, SimLink>(links)
        .id((d) => d.id)
        .distance((l) => LINK_DISTANCE[l.type])
        .strength((l) => (l.type === 'in-domain' ? 0.35 : l.type === 'related' ? 0.25 : 0.6)),
    )
    .force(
      'charge',
      forceManyBody<SimNode>().strength((d) => (d.type === 'domain' ? charge * 4 : d.type === 'project' ? charge * 1.3 : charge)),
    )
    .force('collide', forceCollide<SimNode>((d) => NODE_RADIUS[d.type](d.degree) + padding).iterations(2))
    .force('x', forceX<SimNode>(0).strength(0.05))
    .force('y', forceY<SimNode>(0).strength(0.07))
    .stop();
  for (let i = 0; i < ticks; i++) simulation.tick();

  return nodes.map((n, i) => {
    const s = sim[i]!;
    const domainId = n.type === 'domain' ? n.id.slice('domain:'.length) : n.domain;
    return {
      ...n,
      x: Math.round((s.x ?? 0) * 10) / 10,
      y: Math.round((s.y ?? 0) * 10) / 10,
      degree: s.degree,
      hue: domainId ? (k.domainById.get(domainId)?.hue ?? 1) : 1,
    };
  });
}

let fullLayout: LaidOutNode[] | undefined;

/** Layout of the whole knowledge graph (cached for the build). */
export function fullGraphLayout(k: Knowledge): LaidOutNode[] {
  fullLayout ??= layout(k.graph.nodes, k.graph.edges, k, { ticks: 500 });
  return fullLayout;
}

/**
 * The neighbourhood of `focus` up to `depth` links. Domain nodes are included but not expanded
 * (expanding a domain would pull in every concept of that domain).
 */
export function localSubgraph(k: Knowledge, focus: string, depth: number): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const keep = new Set([focus]);
  let frontier = [focus];
  for (let i = 0; i < depth; i++) {
    const next: string[] = [];
    for (const id of frontier) {
      if (id !== focus && id.startsWith('domain:')) continue;
      for (const n of k.neighbours.get(id) ?? []) {
        if (!keep.has(n)) {
          keep.add(n);
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  const nodes = k.graph.nodes.filter((n) => keep.has(n.id));
  const edges = k.graph.edges.filter((e) => keep.has(e.source) && keep.has(e.target));
  return { nodes, edges };
}

export interface RadialNode extends GraphNode {
  x: number;
  y: number;
  ring: number;
  angle: number;
  degree: number;
  hue: number;
}

const TYPE_ORDER: Record<string, number> = { domain: 0, concept: 1, project: 2 };

/**
 * A radial layout for local graphs: the focus in the centre, its direct neighbours on an inner
 * ring and second-hop nodes on an outer ring, each placed near the neighbours it hangs from.
 * Domain nodes other than the focus are not expanded.
 */
export function radialLayout(
  k: Knowledge,
  focus: string,
  depth: number,
  radii: { r1x: number; r1y: number; r2x: number; r2y: number },
): { nodes: RadialNode[]; edges: GraphEdge[] } {
  const ring = new Map<string, number>([[focus, 0]]);
  let frontier = [focus];
  for (let d = 1; d <= depth; d++) {
    const next: string[] = [];
    for (const id of frontier) {
      if (id !== focus && id.startsWith('domain:')) continue;
      for (const n of k.neighbours.get(id) ?? []) {
        if (!ring.has(n)) {
          ring.set(n, d);
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  const byId = new Map(k.graph.nodes.map((n) => [n.id, n]));
  const degree = (id: string) => k.neighbours.get(id)?.size ?? 0;
  const hueOf = (n: GraphNode) => {
    const d = n.type === 'domain' ? n.id.slice('domain:'.length) : n.domain;
    return d ? (k.domainById.get(d)?.hue ?? 1) : 1;
  };
  const angle = new Map<string, number>([[focus, 0]]);

  const ring1 = [...ring].filter(([, r]) => r === 1).map(([id]) => byId.get(id)!);
  ring1.sort((a, b) => TYPE_ORDER[a.type]! - TYPE_ORDER[b.type]! || a.label.localeCompare(b.label));
  ring1.forEach((n, i) => angle.set(n.id, -Math.PI / 2 + (2 * Math.PI * (i + 0.5)) / ring1.length));

  const ring2 = [...ring].filter(([, r]) => r === 2).map(([id]) => byId.get(id)!);
  const preferred = new Map<string, number>();
  for (const n of ring2) {
    let sx = 0;
    let sy = 0;
    for (const m of k.neighbours.get(n.id) ?? []) {
      const a = angle.get(m);
      if (a !== undefined && ring.get(m) === 1) {
        sx += Math.cos(a);
        sy += Math.sin(a);
      }
    }
    preferred.set(n.id, Math.atan2(sy, sx));
  }
  ring2.sort((a, b) => preferred.get(a.id)! - preferred.get(b.id)! || a.label.localeCompare(b.label));
  if (ring2.length) {
    // Rotate the evenly spaced slots so that nodes sit as close as possible to their parents.
    const n2 = ring2.length;
    let best = 0;
    let bestCost = Infinity;
    for (let offset = 0; offset < 72; offset++) {
      const shift = (offset / 72) * 2 * Math.PI;
      let cost = 0;
      ring2.forEach((n, i) => {
        const a = -Math.PI + shift + (2 * Math.PI * (i + 0.5)) / n2;
        const diff = Math.atan2(Math.sin(a - preferred.get(n.id)!), Math.cos(a - preferred.get(n.id)!));
        cost += diff * diff;
      });
      if (cost < bestCost) {
        bestCost = cost;
        best = shift;
      }
    }
    ring2.forEach((n, i) => angle.set(n.id, -Math.PI + best + (2 * Math.PI * (i + 0.5)) / n2));
  }

  const nodes: RadialNode[] = [...ring.keys()].map((id) => {
    const n = byId.get(id)!;
    const r = ring.get(id)!;
    const a = angle.get(id)!;
    const rx = r === 0 ? 0 : r === 1 ? radii.r1x : radii.r2x;
    const ry = r === 0 ? 0 : r === 1 ? radii.r1y : radii.r2y;
    return { ...n, ring: r, angle: a, x: Math.round(Math.cos(a) * rx * 10) / 10, y: Math.round(Math.sin(a) * ry * 10) / 10, degree: degree(id), hue: hueOf(n) };
  });
  const keep = new Set(ring.keys());
  const edges = k.graph.edges.filter((e) => keep.has(e.source) && keep.has(e.target));
  return { nodes, edges };
}
