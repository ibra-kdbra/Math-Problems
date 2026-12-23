/**
 * The knowledge-graph engine: Canvas 2D rendering, a live d3-force simulation, camera, hit testing,
 * label placement with collision avoidance and level of detail, and pointer gestures (pan, wheel,
 * pinch, node dragging, inertia). It knows nothing about React; the island drives it through the
 * methods below and listens to `onSelect`, `onOpen` and `onHover`.
 *
 * The loop only runs while something moves (camera tween, inertia, simulation, fades), so an idle graph
 * costs nothing. Everything is drawn in CSS pixels on a canvas scaled to devicePixelRatio (capped at 2).
 */
import { forceSimulation, type Simulation, type SimulationLinkDatum } from 'd3-force';
import { applyClusterForces } from '../../lib/graph-layout';
import type { EdgeType, GraphData, GraphNodeData, NodeType } from './types';

export type RGB = readonly [number, number, number];

export interface GraphColors {
  bg: RGB;
  bg2: RGB;
  grid: string;
  ink: RGB;
  muted: RGB;
  edge: string;
  edgeStrong: RGB;
  accent: RGB;
  /** `--domain-1 ... --domain-11`. */
  domain: RGB[];
  font: string;
}

export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface EngineOptions {
  reducedMotion: boolean;
  onSelect?: (id: string | null) => void;
  onOpen?: (id: string) => void;
  onHover?: (id: string | null) => void;
}

export interface EngineStats {
  frames: number;
  drawMs: number;
  maxDrawMs: number;
  labels: number;
  k: number;
}

interface GNode extends GraphNodeData {
  // d3-force fields
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  fx?: number | null;
  fy?: number | null;
  index?: number;
  /** Fade towards `visT` (filters), `dimT` (outside the focused group), `hovT` (hover scale), `la` (label). */
  vis: number;
  visT: number;
  dim: number;
  dimT: number;
  hov: number;
  hovT: number;
  la: number;
  /** Last label placement: top-left corner and size, in CSS pixels. */
  lx: number;
  ly: number;
  lw: number;
  lh: number;
  placed: boolean;
  /** Screen position and radius, refreshed every frame. */
  sx: number;
  sy: number;
  sr: number;
  hidden: boolean;
  matched: boolean;
}

interface GEdge extends SimulationLinkDatum<GNode> {
  source: GNode;
  target: GNode;
  type: EdgeType;
}

interface Camera {
  k: number;
  x: number;
  y: number;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Two clicks within this time are a double click. */
export const DOUBLE_CLICK_MS = 360;
const MIN_K = 0.12;
const MAX_K = 7;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const rgba = (c: RGB, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Coarse spatial hash of rectangles for label collision tests. */
class RectGrid {
  private cells = new Map<number, Rect[]>();
  constructor(private size = 64) {}
  private keys(r: Rect, out: number[]) {
    out.length = 0;
    const x0 = Math.floor(r.x / this.size);
    const x1 = Math.floor((r.x + r.w) / this.size);
    const y0 = Math.floor(r.y / this.size);
    const y1 = Math.floor((r.y + r.h) / this.size);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push(y * 100003 + x);
  }
  private tmp: number[] = [];
  insert(r: Rect) {
    this.keys(r, this.tmp);
    for (const key of this.tmp) {
      const cell = this.cells.get(key);
      if (cell) cell.push(r);
      else this.cells.set(key, [r]);
    }
  }
  hits(r: Rect, ignore?: Rect): boolean {
    this.keys(r, this.tmp);
    for (const key of this.tmp) {
      const cell = this.cells.get(key);
      if (!cell) continue;
      for (const o of cell) {
        if (o === ignore) continue;
        if (r.x < o.x + o.w && r.x + r.w > o.x && r.y < o.y + o.h && r.y + r.h > o.y) return true;
      }
    }
    return false;
  }
}

export class GraphEngine {
  readonly nodes: GNode[];
  readonly edges: GEdge[];
  private byId = new Map<string, GNode>();
  private adj: GNode[][];
  private inc: GEdge[][];
  private sim: Simulation<GNode, GEdge>;

  private ctx: CanvasRenderingContext2D;
  private mctx: CanvasRenderingContext2D | null;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private mw = 0;
  private mh = 0;
  private cam: Camera = { k: 1, x: 0, y: 0 };
  private insets: Insets = { left: 0, right: 0, top: 0, bottom: 0 };
  private tween: { t0: number; dur: number; k0: number; cx0: number; cy0: number; k1: number; cx1: number; cy1: number } | null = null;
  private inertia: { vx: number; vy: number } | null = null;

  private colors: GraphColors | null = null;
  private selected: GNode | null = null;
  private hovered: GNode | null = null;
  private lit: Set<GNode> | null = null;
  private litEdgeOwner: GNode | null = null;
  private query: Set<GNode> | null = null;
  private labelsOn = true;
  private reduced: boolean;

  private raf = 0;
  private last = 0;
  private labelsDirty = true;
  private miniDirty = true;
  private nebula: { x: number; y: number; r: number; hue: number; n: number }[] = [];
  private nebulaDirty = true;
  private measure = new Map<string, number>();
  private frames = 0;
  private drawMs = 0;
  private maxDrawMs = 0;
  private labelCount = 0;
  private resizeObserver: ResizeObserver;
  private cleanup: (() => void)[] = [];

  onSelect?: (id: string | null) => void;
  onOpen?: (id: string) => void;
  onHover?: (id: string | null) => void;

  constructor(
    private canvas: HTMLCanvasElement,
    private minimap: HTMLCanvasElement | null,
    data: GraphData,
    options: EngineOptions,
  ) {
    this.reduced = options.reducedMotion;
    this.onSelect = options.onSelect;
    this.onOpen = options.onOpen;
    this.onHover = options.onHover;
    this.ctx = canvas.getContext('2d')!;
    this.mctx = minimap?.getContext('2d') ?? null;

    // A portrait stage (phones): turn the landscape layout a quarter turn so that the graph fills it.
    const box = canvas.getBoundingClientRect();
    const turn = box.height > box.width * 1.1;
    this.nodes = data.nodes.map((d) => ({
      ...d,
      ...(turn ? { x: -d.y, y: d.x, ax: -d.ay, ay: d.ax } : {}),
      vis: 1,
      visT: 1,
      dim: 0,
      dimT: 0,
      hov: 0,
      hovT: 0,
      la: 0,
      lx: 0,
      ly: 0,
      lw: 0,
      lh: 0,
      placed: false,
      sx: 0,
      sy: 0,
      sr: d.r,
      hidden: false,
      matched: false,
    }));
    for (const n of this.nodes) this.byId.set(n.id, n);
    this.edges = data.edges.map((e) => ({ source: this.nodes[e.s]!, target: this.nodes[e.t]!, type: e.type }));
    this.adj = this.nodes.map(() => []);
    this.inc = this.nodes.map(() => []);
    this.nodes.forEach((n, i) => (n.index = i));
    for (const e of this.edges) {
      this.adj[e.source.index!]!.push(e.target);
      this.adj[e.target.index!]!.push(e.source);
      this.inc[e.source.index!]!.push(e);
      this.inc[e.target.index!]!.push(e);
    }

    this.sim = forceSimulation<GNode>(this.nodes as GNode[]).alpha(0).stop();
    applyClusterForces(this.sim, this.edges, (n) => ({ x: n.ax, y: n.ay }));
    this.sim.alpha(0).stop();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.attachPointer();
    this.resize();
    this.fit(false);
  }

  // ---- Public API ------------------------------------------------------------------------------

  setColors(colors: GraphColors) {
    this.colors = colors;
    this.measure.clear();
    this.labelsDirty = true;
    this.miniDirty = true;
    this.schedule();
  }

  setReducedMotion(reduced: boolean) {
    this.reduced = reduced;
  }

  setInsets(insets: Insets) {
    this.insets = insets;
  }

  setLabels(on: boolean) {
    this.labelsOn = on;
    this.labelsDirty = true;
    this.schedule();
  }

  setFilter(types: Set<NodeType>, domains: Set<string>) {
    for (const n of this.nodes) {
      n.hidden = !types.has(n.type) || !domains.has(n.domain);
      n.visT = n.hidden ? 0 : 1;
      if (this.reduced) n.vis = n.visT;
    }
    if (this.selected?.hidden) this.setSelected(null, false);
    this.nebulaDirty = true;
    this.labelsDirty = true;
    this.miniDirty = true;
    this.schedule();
  }

  /** Ids lit by a search query (null: no query). */
  setQuery(ids: string[] | null) {
    this.query = ids ? new Set(ids.map((id) => this.byId.get(id)!).filter(Boolean)) : null;
    this.refreshFocus();
  }

  setSelected(id: string | null, camera = true) {
    const n = id ? (this.byId.get(id) ?? null) : null;
    this.selected = n && !n.hidden ? n : null;
    this.refreshFocus();
    if (this.selected && camera) this.focusCamera(this.selected);
  }

  getNode(id: string): GraphNodeData | undefined {
    return this.byId.get(id);
  }

  /** Screen position of a node in CSS pixels relative to the canvas (for tests and overlays). */
  screenPos(id: string): { x: number; y: number; r: number } | null {
    const n = this.byId.get(id);
    if (!n) return null;
    return { x: n.x * this.cam.k + this.cam.x, y: n.y * this.cam.k + this.cam.y, r: this.radius(n) };
  }

  stats(): EngineStats {
    return { frames: this.frames, drawMs: this.drawMs, maxDrawMs: this.maxDrawMs, labels: this.labelCount, k: this.cam.k };
  }

  /** Current state, for tests and diagnostics. */
  state() {
    return {
      hovered: this.hovered?.id ?? null,
      selected: this.selected?.id ?? null,
      lit: this.lit?.size ?? 0,
      visible: this.nodes.filter((n) => !n.hidden).length,
      k: this.cam.k,
      x: this.cam.x,
      y: this.cam.y,
      width: this.w,
      height: this.h,
      animating: this.raf !== 0,
    };
  }

  get zoom() {
    return this.cam.k;
  }

  fit(animate = true) {
    const nodes = this.nodes.filter((n) => !n.hidden);
    this.fitNodes(nodes.length ? nodes : this.nodes, animate, 1.5, 50);
  }

  zoomBy(factor: number, animate = true, sx = this.w / 2, sy = this.h / 2) {
    const k1 = clamp(this.cam.k * factor, MIN_K, MAX_K);
    const wx = (sx - this.cam.x) / this.cam.k;
    const wy = (sy - this.cam.y) / this.cam.k;
    // Centre of the view after zooming about the screen point.
    const x1 = sx - wx * k1;
    const y1 = sy - wy * k1;
    this.tweenTo(k1, (this.w / 2 - x1) / k1, (this.h / 2 - y1) / k1, animate ? 320 : 0);
  }

  /** Pan the view by a number of CSS pixels. */
  panBy(dx: number, dy: number) {
    this.tween = null;
    this.cam.x += dx;
    this.cam.y += dy;
    this.moved();
  }

  /** Nearest visible node in a direction (arrow keys), or the one nearest the centre when nothing is selected. */
  neighbourInDirection(dir: 'left' | 'right' | 'up' | 'down'): string | null {
    const visible = this.nodes.filter((n) => !n.hidden);
    if (!visible.length) return null;
    const from = this.selected;
    if (!from) {
      const cx = (this.w / 2 - this.cam.x) / this.cam.k;
      const cy = (this.h / 2 - this.cam.y) / this.cam.k;
      let best = visible[0]!;
      let bd = Infinity;
      for (const n of visible) {
        const d = (n.x - cx) ** 2 + (n.y - cy) ** 2;
        if (d < bd) {
          bd = d;
          best = n;
        }
      }
      return best.id;
    }
    const vx = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
    const vy = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
    let best: GNode | null = null;
    let bestScore = Infinity;
    for (const n of visible) {
      if (n === from) continue;
      const dx = n.x - from.x;
      const dy = n.y - from.y;
      const dist = Math.hypot(dx, dy) || 1;
      const cos = (dx * vx + dy * vy) / dist;
      if (cos < 0.38) continue;
      const score = dist * (1 + 2.2 * (1 - cos));
      if (score < bestScore) {
        bestScore = score;
        best = n;
      }
    }
    return best?.id ?? null;
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.sim.stop();
    for (const fn of this.cleanup) fn();
  }

  // ---- Focus -------------------------------------------------------------------------------------

  private refreshFocus() {
    const focus = this.hovered ?? this.selected;
    let lit: Set<GNode> | null = null;
    if (focus) {
      lit = new Set([focus, ...this.adj[focus.index!]!]);
      this.litEdgeOwner = focus;
    } else if (this.query && this.query.size) {
      lit = this.query;
      this.litEdgeOwner = null;
    } else {
      this.litEdgeOwner = null;
    }
    this.lit = lit;
    for (const n of this.nodes) {
      n.dimT = lit && !lit.has(n) ? 1 : 0;
      n.hovT = n === this.hovered || n === this.selected ? 1 : 0;
      if (this.reduced) {
        n.dim = n.dimT;
        n.hov = n.hovT;
      }
    }
    this.labelsDirty = true;
    this.schedule();
  }

  private setHover(n: GNode | null) {
    if (n === this.hovered) return;
    this.hovered = n;
    this.canvas.style.cursor = n ? 'pointer' : '';
    this.onHover?.(n?.id ?? null);
    this.refreshFocus();
  }

  // ---- Camera --------------------------------------------------------------------------------------

  private availCentre() {
    const { left, right, top, bottom } = this.insets;
    return { cx: (left + (this.w - right)) / 2, cy: (top + (this.h - bottom)) / 2, aw: Math.max(80, this.w - left - right), ah: Math.max(80, this.h - top - bottom) };
  }

  private currentCentre() {
    const a = this.availCentre();
    return { cx: (a.cx - this.cam.x) / this.cam.k, cy: (a.cy - this.cam.y) / this.cam.k };
  }

  private fitNodes(nodes: GNode[], animate: boolean, maxK: number, pad: number) {
    if (!nodes.length || !this.w) return;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const n of nodes) {
      const r = n.r;
      x0 = Math.min(x0, n.x - r);
      x1 = Math.max(x1, n.x + r);
      y0 = Math.min(y0, n.y - r);
      y1 = Math.max(y1, n.y + r);
    }
    const a = this.availCentre();
    // Labels hang to the right of nodes: leave room for them.
    const room = Math.min(110, a.aw * 0.14);
    const edge = Math.min(pad, a.aw * 0.06);
    const kx = (a.aw - edge * 2 - room) / Math.max(1, x1 - x0);
    const ky = (a.ah - edge * 2) / Math.max(1, y1 - y0);
    const k = clamp(Math.min(kx, ky, maxK), MIN_K, MAX_K);
    this.tweenTo(k, (x0 + x1) / 2 + room / 2 / k, (y0 + y1) / 2, animate ? 700 : 0);
  }

  private focusCamera(n: GNode) {
    const group = [n, ...this.adj[n.index!]!.filter((m) => !m.hidden)];
    // Keep the selection readable: a neighbourhood too wide to fit comfortably is framed around the node.
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const m of group) {
      x0 = Math.min(x0, m.x);
      x1 = Math.max(x1, m.x);
      y0 = Math.min(y0, m.y);
      y1 = Math.max(y1, m.y);
    }
    const a = this.availCentre();
    const fit = Math.min((a.aw - 150) / Math.max(1, x1 - x0), (a.ah - 120) / Math.max(1, y1 - y0));
    if (fit >= 0.8) {
      this.tweenTo(clamp(fit, 0.8, 2.1), (x0 + x1) / 2 + 30 / clamp(fit, 0.8, 2.1), (y0 + y1) / 2, 750);
    } else {
      this.tweenTo(Math.max(this.cam.k, 1.15), n.x, n.y, 750);
    }
  }

  private tweenTo(k: number, cx: number, cy: number, dur: number) {
    if (dur === 0 || this.reduced || !this.w) {
      this.tween = null;
      const a = this.availCentre();
      this.cam = { k, x: a.cx - cx * k, y: a.cy - cy * k };
      this.moved();
      return;
    }
    const c = this.currentCentre();
    this.inertia = null;
    this.tween = { t0: performance.now(), dur, k0: this.cam.k, cx0: c.cx, cy0: c.cy, k1: k, cx1: cx, cy1: cy };
    this.schedule();
  }

  private moved() {
    this.labelsDirty = true;
    this.miniDirty = true;
    this.schedule();
  }

  private resize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    const first = this.w === 0;
    // Keep the centre of the view where it was.
    this.cam.x += (w - this.w) / 2;
    this.cam.y += (h - this.h) / 2;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    if (this.minimap) {
      const mr = this.minimap.getBoundingClientRect();
      this.mw = Math.max(1, Math.round(mr.width));
      this.mh = Math.max(1, Math.round(mr.height));
      this.minimap.width = Math.round(this.mw * dpr);
      this.minimap.height = Math.round(this.mh * dpr);
    }
    if (first) this.fit(false);
    this.moved();
  }

  // ---- Pointer gestures ----------------------------------------------------------------------------

  private attachPointer() {
    const canvas = this.canvas;
    const pointers = new Map<number, { x: number; y: number }>();
    let gesture: {
      kind: 'node' | 'pan';
      node: GNode | null;
      sx: number;
      sy: number;
      cx: number;
      cy: number;
      moved: boolean;
      type: string;
      lx: number;
      ly: number;
      lt: number;
      vx: number;
      vy: number;
    } | null = null;
    let pinch: { dist: number; k: number; mx: number; my: number; x: number; y: number } | null = null;
    let lastTap: { id: string | null; t: number; x: number; y: number } | null = null;

    const local = (e: PointerEvent | WheelEvent | MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    const down = (e: PointerEvent) => {
      if (e.button > 0 && e.pointerType === 'mouse') return;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic or already released pointer */
      }
      const p = local(e);
      pointers.set(e.pointerId, p);
      this.tween = null;
      this.inertia = null;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
        pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, k: this.cam.k, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, x: this.cam.x, y: this.cam.y };
        gesture = null;
        return;
      }
      const touch = e.pointerType !== 'mouse';
      const hit = this.hit(p.x, p.y, touch ? 12 : 4);
      gesture = {
        kind: hit && !touch ? 'node' : 'pan',
        node: hit,
        sx: p.x,
        sy: p.y,
        cx: this.cam.x,
        cy: this.cam.y,
        moved: false,
        type: e.pointerType,
        lx: p.x,
        ly: p.y,
        lt: performance.now(),
        vx: 0,
        vy: 0,
      };
    };

    const move = (e: PointerEvent) => {
      const p = local(e);
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
        const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const k = clamp(pinch.k * (dist / pinch.dist), MIN_K, MAX_K);
        // World point under the initial midpoint stays under the current midpoint.
        const wx = (pinch.mx - pinch.x) / pinch.k;
        const wy = (pinch.my - pinch.y) / pinch.k;
        this.cam = { k, x: mx - wx * k, y: my - wy * k };
        this.moved();
        return;
      }
      if (!gesture) {
        if (e.pointerType === 'mouse') this.setHover(this.hit(p.x, p.y, 4));
        return;
      }
      const g = gesture;
      const now = performance.now();
      if (!g.moved && Math.hypot(p.x - g.sx, p.y - g.sy) < (g.type === 'mouse' ? 4 : 6)) return;
      g.moved = true;
      if (g.kind === 'node' && g.node) {
        const n = g.node;
        n.fx = (p.x - this.cam.x) / this.cam.k;
        n.fy = (p.y - this.cam.y) / this.cam.k;
        if (this.reduced) {
          n.x = n.fx;
          n.y = n.fy;
          this.nebulaDirty = true;
          this.moved();
        } else {
          this.sim.alphaTarget(0.18).alpha(Math.max(this.sim.alpha(), 0.3));
          this.schedule();
        }
        return;
      }
      this.cam.x = g.cx + (p.x - g.sx);
      this.cam.y = g.cy + (p.y - g.sy);
      const dt = Math.max(1, now - g.lt);
      g.vx = g.vx * 0.6 + ((p.x - g.lx) / dt) * 0.4;
      g.vy = g.vy * 0.6 + ((p.y - g.ly) / dt) * 0.4;
      g.lx = p.x;
      g.ly = p.y;
      g.lt = now;
      this.moved();
    };

    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (canvas.hasPointerCapture?.(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
      if (pinch) {
        if (pointers.size < 2) {
          pinch = null;
          // Carry on panning with the remaining finger.
          const rest = [...pointers.values()][0];
          if (rest) {
            gesture = { kind: 'pan', node: null, sx: rest.x, sy: rest.y, cx: this.cam.x, cy: this.cam.y, moved: true, type: 'touch', lx: rest.x, ly: rest.y, lt: performance.now(), vx: 0, vy: 0 };
          }
        }
        return;
      }
      const g = gesture;
      gesture = null;
      if (!g || e.type === 'pointercancel') {
        if (g?.kind === 'node' && g.node) {
          g.node.fx = null;
          g.node.fy = null;
          this.sim.alphaTarget(0);
        }
        return;
      }
      if (g.kind === 'node' && g.node && g.moved) {
        g.node.fx = null;
        g.node.fy = null;
        this.sim.alphaTarget(0);
        return;
      }
      if (g.moved) {
        // Fling: carry on with the release velocity.
        const speed = Math.hypot(g.vx, g.vy);
        if (!this.reduced && speed > 0.2 && performance.now() - g.lt < 100) {
          this.inertia = { vx: g.vx, vy: g.vy };
          this.schedule();
        }
        return;
      }
      // A click or tap.
      const now = performance.now();
      const dbl = lastTap && now - lastTap.t < DOUBLE_CLICK_MS && Math.hypot(g.sx - lastTap.x, g.sy - lastTap.y) < 24;
      // The first click may have moved the graph, so the second one means what the first one hit.
      const id = dbl ? lastTap!.id : (g.node?.id ?? null);
      lastTap = { id, t: now, x: g.sx, y: g.sy };
      if (id) {
        if (dbl) {
          lastTap = null;
          this.onOpen?.(id);
        } else {
          this.onSelect?.(id);
        }
      } else if (dbl) {
        lastTap = null;
        this.zoomBy(2, true, g.sx, g.sy);
      } else {
        this.onSelect?.(null);
      }
    };

    const leave = () => {
      if (!gesture) this.setHover(null);
    };

    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = local(e);
      const unit = e.deltaMode === 1 ? 0.05 : e.deltaMode === 2 ? 0.6 : 0.0016;
      const factor = Math.exp(-e.deltaY * unit * (e.ctrlKey ? 3 : 1.5));
      this.tween = null;
      this.inertia = null;
      const k = clamp(this.cam.k * factor, MIN_K, MAX_K);
      const wx = (p.x - this.cam.x) / this.cam.k;
      const wy = (p.y - this.cam.y) / this.cam.k;
      this.cam = { k, x: p.x - wx * k, y: p.y - wy * k };
      this.moved();
    };

    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', leave);
    canvas.addEventListener('wheel', wheel, { passive: false });
    this.cleanup.push(() => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('wheel', wheel);
    });

    // Minimap: press or drag to move the view.
    const mini = this.minimap;
    if (mini) {
      let dragging = false;
      const centreOn = (e: PointerEvent, animate: boolean) => {
        const r = mini.getBoundingClientRect();
        const b = this.bounds();
        const s = this.miniScale(b);
        const wx = b.cx + (e.clientX - r.left - this.mw / 2) / s;
        const wy = b.cy + (e.clientY - r.top - this.mh / 2) / s;
        this.tweenTo(this.cam.k, wx, wy, animate ? 380 : 0);
      };
      const mdown = (e: PointerEvent) => {
        dragging = true;
        mini.setPointerCapture(e.pointerId);
        centreOn(e, true);
      };
      const mmove = (e: PointerEvent) => {
        if (!dragging) return;
        this.tween = null;
        centreOn(e, false);
      };
      const mup = (e: PointerEvent) => {
        dragging = false;
        if (mini.hasPointerCapture(e.pointerId)) mini.releasePointerCapture(e.pointerId);
      };
      mini.addEventListener('pointerdown', mdown);
      mini.addEventListener('pointermove', mmove);
      mini.addEventListener('pointerup', mup);
      mini.addEventListener('pointercancel', mup);
      this.cleanup.push(() => {
        mini.removeEventListener('pointerdown', mdown);
        mini.removeEventListener('pointermove', mmove);
        mini.removeEventListener('pointerup', mup);
        mini.removeEventListener('pointercancel', mup);
      });
    }
  }

  private radius(n: GNode): number {
    const k = this.cam.k;
    return n.r * (0.55 + 0.45 * Math.pow(k, 0.8)) * (1 + 0.2 * n.hov);
  }

  private hit(sx: number, sy: number, pad: number): GNode | null {
    let best: GNode | null = null;
    let bd = Infinity;
    const k = this.cam.k;
    for (const n of this.nodes) {
      if (n.hidden || n.vis < 0.4) continue;
      const dx = n.x * k + this.cam.x - sx;
      const dy = n.y * k + this.cam.y - sy;
      const r = this.radius(n) + pad;
      const d = dx * dx + dy * dy;
      if (d <= r * r && d < bd) {
        // Prefer the smaller node when circles overlap.
        bd = d;
        best = n;
      }
    }
    return best;
  }

  // ---- Frame loop ----------------------------------------------------------------------------------

  schedule() {
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    this.raf = 0;
    const dt = Math.min(64, this.last ? now - this.last : 16);
    this.last = now;
    let active = false;

    if (this.tween) {
      const tw = this.tween;
      const t = clamp((now - tw.t0) / tw.dur, 0, 1);
      const e = easeInOut(t);
      const k = Math.exp(Math.log(tw.k0) + (Math.log(tw.k1) - Math.log(tw.k0)) * e);
      const cx = tw.cx0 + (tw.cx1 - tw.cx0) * e;
      const cy = tw.cy0 + (tw.cy1 - tw.cy0) * e;
      const a = this.availCentre();
      this.cam = { k, x: a.cx - cx * k, y: a.cy - cy * k };
      this.labelsDirty = true;
      this.miniDirty = true;
      if (t >= 1) this.tween = null;
      else active = true;
    }
    if (this.inertia) {
      const f = Math.exp(-dt / 320);
      this.cam.x += this.inertia.vx * dt;
      this.cam.y += this.inertia.vy * dt;
      this.inertia.vx *= f;
      this.inertia.vy *= f;
      this.labelsDirty = true;
      this.miniDirty = true;
      if (Math.hypot(this.inertia.vx, this.inertia.vy) < 0.01) this.inertia = null;
      else active = true;
    }
    if (this.sim.alpha() >= this.sim.alphaMin() || this.sim.alphaTarget() > 0) {
      this.sim.tick();
      this.nebulaDirty = true;
      this.labelsDirty = true;
      this.miniDirty = true;
      active = true;
    }

    const fv = this.reduced ? 1 : 1 - Math.exp(-dt / 110);
    const fh = this.reduced ? 1 : 1 - Math.exp(-dt / 70);
    for (const n of this.nodes) {
      if (n.vis !== n.visT) {
        n.vis += (n.visT - n.vis) * fv;
        if (Math.abs(n.visT - n.vis) < 0.01) n.vis = n.visT;
        else active = true;
        this.miniDirty = true;
      }
      if (n.dim !== n.dimT) {
        n.dim += (n.dimT - n.dim) * fv;
        if (Math.abs(n.dimT - n.dim) < 0.01) n.dim = n.dimT;
        else active = true;
      }
      if (n.hov !== n.hovT) {
        n.hov += (n.hovT - n.hov) * fh;
        if (Math.abs(n.hovT - n.hov) < 0.01) n.hov = n.hovT;
        else active = true;
      }
      const la = n.placed ? 1 : 0;
      if (n.la !== la) {
        n.la += (la - n.la) * (this.reduced ? 1 : 1 - Math.exp(-dt / 130));
        if (Math.abs(la - n.la) < 0.02) n.la = la;
        else active = true;
      }
    }

    const t0 = performance.now();
    this.draw();
    const ms = performance.now() - t0;
    this.frames++;
    this.drawMs = this.drawMs * 0.9 + ms * 0.1;
    this.maxDrawMs = Math.max(this.maxDrawMs * 0.995, ms);
    // Labels placed or dropped by this frame's layout still have to fade.
    if (!active) for (const n of this.nodes) if (n.la !== (n.placed ? 1 : 0)) active = true;
    if (active) this.schedule();
    else this.last = 0;
  };

  // ---- Drawing ---------------------------------------------------------------------------------------

  private draw() {
    const c = this.colors;
    if (!c || !this.w) return;
    const ctx = this.ctx;
    const { k, x: ox, y: oy } = this.cam;
    const w = this.w;
    const h = this.h;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Background: a soft centre glow and a dot grid that moves with the view.
    ctx.fillStyle = rgba(c.bg, 1);
    ctx.fillRect(0, 0, w, h);
    const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.45, 0, w * 0.5, h * 0.45, Math.max(w, h) * 0.75);
    bgGrad.addColorStop(0, rgba(c.bg2, 0.9));
    bgGrad.addColorStop(1, rgba(c.bg2, 0));
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);
    let step = 36 * k;
    while (step < 18) step *= 2;
    ctx.fillStyle = c.grid;
    const gx0 = ((ox % step) + step) % step;
    const gy0 = ((oy % step) + step) % step;
    for (let gy = gy0; gy < h; gy += step) for (let gx = gx0; gx < w; gx += step) ctx.fillRect(gx - 0.5, gy - 0.5, 1.4, 1.4);

    // Screen positions.
    for (const n of this.nodes) {
      n.sx = n.x * k + ox;
      n.sy = n.y * k + oy;
      n.sr = this.radius(n);
    }

    this.drawNebula(ctx, c);

    // Edges.
    const focused = this.lit !== null;
    const owner = this.litEdgeOwner;
    ctx.lineCap = 'round';
    const edgeW = 0.8 + 0.25 * Math.min(k, 2.5);
    const strong: GEdge[] = [];
    for (const e of this.edges) {
      const a = e.source;
      const b = e.target;
      const v = Math.min(a.vis, b.vis);
      if (v < 0.02) continue;
      if ((a.sx < -20 && b.sx < -20) || (a.sx > w + 20 && b.sx > w + 20) || (a.sy < -20 && b.sy < -20) || (a.sy > h + 20 && b.sy > h + 20)) continue;
      const isStrong = owner !== null && (a === owner || b === owner);
      if (isStrong) {
        strong.push(e);
        continue;
      }
      let alpha = v;
      if (focused) alpha *= this.lit!.has(a) && this.lit!.has(b) ? 0.7 : 0.1;
      if (e.type === 'in-domain') alpha *= 0.55;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = c.edge;
      ctx.lineWidth = e.type === 'broader' ? edgeW * 1.7 : edgeW;
      ctx.setLineDash(e.type === 'related' ? [5, 4] : []);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }
    for (const e of strong) {
      const a = e.source;
      const b = e.target;
      ctx.globalAlpha = Math.min(a.vis, b.vis);
      const g = ctx.createLinearGradient(a.sx, a.sy, b.sx, b.sy);
      g.addColorStop(0, rgba(c.domain[a.hue - 1] ?? c.accent, 0.95));
      g.addColorStop(1, rgba(c.domain[b.hue - 1] ?? c.accent, 0.95));
      ctx.strokeStyle = g;
      ctx.lineWidth = 2 + (e.type === 'broader' ? 0.8 : 0);
      ctx.setLineDash(e.type === 'related' ? [6, 4] : []);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Nodes: dimmed first, the focused group last.
    const order = this.nodes.filter((n) => n.vis >= 0.02 && n.sx > -40 && n.sx < w + 40 && n.sy > -40 && n.sy < h + 40);
    order.sort((a, b) => Number(a === this.selected || a === this.hovered) - Number(b === this.selected || b === this.hovered) || 1 - b.dim - (1 - a.dim) || a.r - b.r);
    for (const n of order) this.drawNode(ctx, c, n);

    // Labels.
    if (this.labelsDirty) {
      this.layoutLabels(c);
      this.labelsDirty = false;
    }
    this.drawLabels(ctx, c);
    ctx.globalAlpha = 1;

    if (this.miniDirty) {
      this.drawMinimap(c);
      this.miniDirty = false;
    }
  }

  private drawNebula(ctx: CanvasRenderingContext2D, c: GraphColors) {
    if (this.nebulaDirty) {
      const acc = new Map<number, { x: number; y: number; n: number; members: GNode[] }>();
      for (const n of this.nodes) {
        if (n.hidden) continue;
        const a = acc.get(n.hue) ?? { x: 0, y: 0, n: 0, members: [] };
        a.x += n.x;
        a.y += n.y;
        a.n++;
        a.members.push(n);
        acc.set(n.hue, a);
      }
      this.nebula = [...acc.entries()].map(([hue, a]) => {
        const x = a.x / a.n;
        const y = a.y / a.n;
        let r = 0;
        for (const m of a.members) r = Math.max(r, Math.hypot(m.x - x, m.y - y));
        return { x, y, r: r * 1.15 + 42, hue, n: a.n };
      });
      this.nebulaDirty = false;
    }
    const k = this.cam.k;
    const dimmed = this.lit ? 0.35 : 1;
    for (const b of this.nebula) {
      const col = c.domain[b.hue - 1];
      if (!col) continue;
      const sx = b.x * k + this.cam.x;
      const sy = b.y * k + this.cam.y;
      const r = b.r * k;
      if (sx + r < 0 || sx - r > this.w || sy + r < 0 || sy - r > this.h) continue;
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
      const alpha = 0.16 * dimmed;
      g.addColorStop(0, rgba(col, alpha));
      g.addColorStop(0.6, rgba(col, alpha * 0.45));
      g.addColorStop(1, rgba(col, 0));
      ctx.globalAlpha = 1;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawNode(ctx: CanvasRenderingContext2D, c: GraphColors, n: GNode) {
    const col = c.domain[n.hue - 1] ?? c.accent;
    const r = n.sr;
    const alpha = n.vis * (1 - 0.86 * n.dim);
    const isFocus = n === this.selected || n === this.hovered;
    ctx.globalAlpha = alpha;
    if (isFocus) {
      // Glow behind the focused node.
      const g = ctx.createRadialGradient(n.sx, n.sy, r * 0.5, n.sx, n.sy, r * 3.2);
      g.addColorStop(0, rgba(col, 0.38));
      g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, r * 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(n.sx, n.sy, r, 0, Math.PI * 2);
    if (n.type === 'project') {
      ctx.fillStyle = rgba(col, 1);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = rgba(c.bg, 1);
      ctx.stroke();
    } else if (n.type === 'concept') {
      ctx.fillStyle = rgba(mix(c.bg, col, 0.1), 1);
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = rgba(col, 1);
      ctx.stroke();
    } else {
      ctx.fillStyle = rgba(mix(c.bg, col, 0.3), 1);
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = rgba(col, 1);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, r * 0.34, 0, Math.PI * 2);
      ctx.fillStyle = rgba(col, 1);
      ctx.fill();
    }
    if (n.matched || (this.query && this.query.has(n))) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = rgba(c.ink, 0.9);
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, r + 3.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (n === this.selected) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = rgba(c.ink, 1);
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, r + 4.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  private fontFor(n: GNode) {
    const c = this.colors!;
    return n.type === 'domain' ? `700 13.5px ${c.font}` : n.type === 'project' ? `600 12px ${c.font}` : `500 11.5px ${c.font}`;
  }

  private textWidth(ctx: CanvasRenderingContext2D, font: string, text: string) {
    const key = `${font}|${text}`;
    let wd = this.measure.get(key);
    if (wd === undefined) {
      ctx.font = font;
      wd = ctx.measureText(text).width;
      this.measure.set(key, wd);
    }
    return wd;
  }

  /** Greedy label placement by priority: a label is shown only where it overlaps neither another label nor a node. */
  private layoutLabels(c: GraphColors) {
    const ctx = this.ctx;
    const k = this.cam.k;
    const w = this.w;
    const h = this.h;
    const focus = this.hovered ?? this.selected;
    const cands: { n: GNode; prio: number }[] = [];
    const grid = new RectGrid(72);
    const discs = new Map<GNode, Rect>();
    for (const n of this.nodes) {
      n.placed = false;
      if (n.hidden || n.vis < 0.5) continue;
      if (n.sx < -60 || n.sx > w + 60 || n.sy < -30 || n.sy > h + 30) continue;
      const lit = this.lit ? this.lit.has(n) : false;
      const d: Rect = { x: n.sx - n.sr - 1, y: n.sy - n.sr - 1, w: n.sr * 2 + 2, h: n.sr * 2 + 2 };
      discs.set(n, d);
      // Faded nodes do not block labels of the focused group.
      if (!this.lit || lit) grid.insert(d);
      const forced = n === this.selected || n === this.hovered;
      if (!this.labelsOn && !forced && !lit) continue;
      if (this.lit && !lit && !forced) continue;
      if (n.type === 'concept' && k < 1.05 && !forced && !lit && !(this.query && this.query.has(n))) continue;
      if (n.type === 'project' && k < 0.3 && !forced && !lit) continue;
      let prio = n.type === 'domain' ? 1000 : n.type === 'project' ? 600 : 200;
      prio += n.degree * 6;
      if (lit) prio += 5000;
      if (this.query && this.query.has(n)) prio += 20000;
      if (n === this.selected) prio += 100000;
      if (n === this.hovered) prio += 200000;
      cands.push({ n, prio });
    }
    cands.sort((a, b) => b.prio - a.prio);
    const placed = new RectGrid(72);
    let count = 0;
    const budget = focus ? 60 : 140;
    for (const { n, prio } of cands) {
      if (count >= budget && prio < 100000) break;
      const font = this.fontFor(n);
      const tw = this.textWidth(ctx, font, n.label);
      const th = n.type === 'domain' ? 17 : 15;
      const r = n.sr;
      const options: Rect[] = [
        { x: n.sx + r + 5, y: n.sy - th / 2, w: tw, h: th },
        { x: n.sx - r - 5 - tw, y: n.sy - th / 2, w: tw, h: th },
        { x: n.sx - tw / 2, y: n.sy - r - 4 - th, w: tw, h: th },
        { x: n.sx - tw / 2, y: n.sy + r + 4, w: tw, h: th },
      ];
      const own = discs.get(n);
      let chosen: Rect | null = null;
      for (const o of options) {
        const padded = { x: o.x - 2, y: o.y - 1, w: o.w + 4, h: o.h + 2 };
        if (padded.x < 4 || padded.y < 4 || padded.x + padded.w > w - 4 || padded.y + padded.h > h - 4) continue;
        if (placed.hits(padded) || (n.type !== 'domain' && grid.hits(padded, own))) continue;
        chosen = o;
        break;
      }
      if (!chosen && prio >= 100000) chosen = options[0]!;
      if (!chosen) continue;
      placed.insert({ x: chosen.x - 2, y: chosen.y - 1, w: chosen.w + 4, h: chosen.h + 2 });
      n.lx = chosen.x;
      n.ly = chosen.y;
      n.lw = chosen.w;
      n.lh = chosen.h;
      n.placed = true;
      count++;
    }
    this.labelCount = count;
    void c;
  }

  private drawLabels(ctx: CanvasRenderingContext2D, c: GraphColors) {
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    for (const n of this.nodes) {
      if (n.la < 0.03 || n.vis < 0.3) continue;
      const alpha = n.la * n.vis * (1 - 0.8 * n.dim);
      if (alpha < 0.03) continue;
      ctx.font = this.fontFor(n);
      ctx.globalAlpha = alpha;
      const y = n.ly + n.lh / 2 + 0.5;
      ctx.lineWidth = 4;
      ctx.strokeStyle = rgba(c.bg, 0.92);
      ctx.strokeText(n.label, n.lx, y);
      ctx.fillStyle = rgba(n.type === 'concept' && !this.lit ? mix(c.ink, c.muted, 0.35) : c.ink, 1);
      ctx.fillText(n.label, n.lx, y);
    }
  }

  // ---- Minimap -----------------------------------------------------------------------------------------

  private bounds() {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const n of this.nodes) {
      x0 = Math.min(x0, n.x);
      x1 = Math.max(x1, n.x);
      y0 = Math.min(y0, n.y);
      y1 = Math.max(y1, n.y);
    }
    return { x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  }

  private miniScale(b: { x0: number; x1: number; y0: number; y1: number }) {
    return Math.min((this.mw - 16) / Math.max(1, b.x1 - b.x0), (this.mh - 16) / Math.max(1, b.y1 - b.y0));
  }

  private drawMinimap(c: GraphColors) {
    const ctx = this.mctx;
    if (!ctx || !this.mw) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.mw, this.mh);
    const b = this.bounds();
    const s = this.miniScale(b);
    const px = (x: number) => this.mw / 2 + (x - b.cx) * s;
    const py = (y: number) => this.mh / 2 + (y - b.cy) * s;
    for (const n of this.nodes) {
      if (n.vis < 0.05) continue;
      const col = c.domain[n.hue - 1] ?? c.accent;
      ctx.globalAlpha = n.vis * (n.type === 'concept' ? 0.65 : 0.95);
      ctx.fillStyle = rgba(col, 1);
      ctx.beginPath();
      ctx.arc(px(n.x), py(n.y), n.type === 'domain' ? 4 : n.type === 'project' ? 2.6 : 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // The visible part of the world.
    const vx0 = -this.cam.x / this.cam.k;
    const vy0 = -this.cam.y / this.cam.k;
    const vx1 = (this.w - this.cam.x) / this.cam.k;
    const vy1 = (this.h - this.cam.y) / this.cam.k;
    const rx = px(vx0);
    const ry = py(vy0);
    const rw = (vx1 - vx0) * s;
    const rh = (vy1 - vy0) * s;
    ctx.fillStyle = rgba(c.accent, 0.1);
    ctx.strokeStyle = rgba(c.accent, 0.95);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.rect(rx, ry, rw, rh);
    ctx.fill();
    ctx.stroke();
  }
}
