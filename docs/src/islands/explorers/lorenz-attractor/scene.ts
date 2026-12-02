/**
 * Canvas 2D renderer of the Lorenz explorer: perspective projection, a floor grid, the equilibria,
 * glowing fading trails (a few strokes per trajectory, in age buckets) and a small axis triad.
 * No React and no DOM beyond the 2D context.
 */
import type { ThemeColor } from '../../kit';
import { equilibria, LorenzSim, TRAIL_CAPACITY, type LorenzParams } from './lorenz';

export interface View {
  /** Rotation about the vertical (z) axis, radians. */
  yaw: number;
  /** Elevation of the camera above the xy-plane, radians. */
  pitch: number;
  zoom: number;
}

export const DEFAULT_VIEW: View = { yaw: 0.55, pitch: 0.32, zoom: 1 };

export interface SceneColors {
  ink: ThemeColor;
  inkMuted: ThemeColor;
  grid: ThemeColor;
  series: ThemeColor[];
}

export interface SceneInput {
  sim: LorenzSim;
  params: LorenzParams;
  /** Length of the visible trail in simulated time. */
  trailTime: number;
  dt: number;
  view: View;
  width: number;
  height: number;
  dark: boolean;
  colors: SceneColors;
  /** Draw trajectory heads and equilibria labels in full (false while hidden behind an overlay). */
  labels?: boolean;
}

const BUCKETS = 18;
/** Upper bound on projected points per frame, so many long trails stay at 60 fps. */
const POINT_BUDGET = 26000;

// Scratch buffers, grown on demand.
let xs = new Float32Array(TRAIL_CAPACITY + 2);
let ys = new Float32Array(TRAIL_CAPACITY + 2);

/** Radius (in Lorenz units) that the view fits: the attractor spans about this much around the wing centres. */
export function viewRadius(params: LorenzParams): number {
  return 18 + 0.36 * Math.max(params.rho, 0);
}

export function makeProjector(view: View, width: number, height: number, params: LorenzParams) {
  const R = viewRadius(params);
  const zc = Math.max(params.rho - 1, 0);
  const scale = (0.46 * Math.min(width, height) * view.zoom) / R;
  const camera = 3.6 * R;
  const cy = Math.cos(view.yaw);
  const sy = Math.sin(view.yaw);
  const cp = Math.cos(view.pitch);
  const sp = Math.sin(view.pitch);
  const cx0 = width / 2;
  const cy0 = height / 2;
  const out = { x: 0, y: 0, depth: 0, k: 1 };
  return {
    R,
    scale,
    zc,
    /** Projects a world point; the result object is reused between calls. */
    project(x: number, y: number, z: number) {
      const zr = z - zc;
      const x1 = x * cy - y * sy;
      const y1 = x * sy + y * cy;
      const up = zr * cp - y1 * sp;
      const depth = y1 * cp + zr * sp;
      const k = camera / (camera + depth);
      out.x = cx0 + x1 * scale * k;
      out.y = cy0 - up * scale * k;
      out.depth = depth;
      out.k = k;
      return out;
    },
  };
}

export function drawScene(ctx: CanvasRenderingContext2D, input: SceneInput): void {
  const { sim, params, trailTime, dt, view, width, height, dark, colors } = input;
  ctx.clearRect(0, 0, width, height);
  const { project, R, zc, scale } = makeProjector(view, width, height, params);

  drawFloor(ctx, project, R, zc, colors.grid);
  drawEquilibria(ctx, project, params, colors, scale);

  // How many stored points fall in the trail, thinned so that all trajectories stay within budget.
  const spacing = sim.spacing(dt);
  const wanted = Math.max(2, Math.min(sim.stored, Math.ceil(trailTime / spacing)));
  const stride = Math.max(1, Math.ceil((wanted * sim.count) / POINT_BUDGET));
  if (xs.length < wanted + 2) {
    xs = new Float32Array(wanted + 2);
    ys = new Float32Array(wanted + 2);
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Draw the first trajectory last so that it sits on top.
  for (let ti = sim.count - 1; ti >= 0; ti--) {
    const color = colors.series[ti % colors.series.length]!;
    const base = ti * TRAIL_CAPACITY * 3;
    let m = 0;
    for (let k = 0; k < wanted; k += stride) {
      const idx = (sim.head - wanted + k + TRAIL_CAPACITY * 2) % TRAIL_CAPACITY;
      const o = base + idx * 3;
      const p = project(sim.trail[o]!, sim.trail[o + 1]!, sim.trail[o + 2]!);
      xs[m] = p.x;
      ys[m] = p.y;
      m++;
    }
    const head = project(sim.state[ti * 3]!, sim.state[ti * 3 + 1]!, sim.state[ti * 3 + 2]!);
    xs[m] = head.x;
    ys[m] = head.y;
    m++;
    strokeTrail(ctx, m, color, dark);
    drawHead(ctx, head.x, head.y, head.k, color, dark);
  }

  drawTriad(ctx, view, colors, height);
}

function strokeTrail(ctx: CanvasRenderingContext2D, m: number, color: ThemeColor, dark: boolean): void {
  if (m < 2) return;
  const per = Math.max(1, Math.ceil((m - 1) / BUCKETS));
  ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
  for (let start = 0, b = 0; start < m - 1; start += per, b++) {
    const end = Math.min(m - 1, start + per);
    const t = Math.min(1, (b + 1) / Math.ceil((m - 1) / per));
    const alpha = 0.05 + 0.95 * Math.pow(t, 1.7);
    ctx.beginPath();
    ctx.moveTo(xs[start]!, ys[start]!);
    for (let i = start + 1; i <= end; i++) ctx.lineTo(xs[i]!, ys[i]!);
    // Soft halo, then the bright core.
    ctx.lineWidth = 3.5 + 5 * t;
    ctx.strokeStyle = color.alpha((dark ? 0.1 : 0.07) * alpha);
    ctx.stroke();
    ctx.lineWidth = (dark ? 0.9 : 1.2) + (dark ? 1.4 : 1.7) * Math.pow(t, 1.4);
    ctx.strokeStyle = color.alpha(0.95 * alpha);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
}

function drawHead(ctx: CanvasRenderingContext2D, x: number, y: number, k: number, color: ThemeColor, dark: boolean): void {
  const r = 3.3 * Math.max(0.7, Math.min(1.4, k));
  ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
  const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 5);
  glow.addColorStop(0, color.alpha(dark ? 0.55 : 0.3));
  glow.addColorStop(1, color.alpha(0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, r * 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = color.css;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = dark ? 'rgb(255 255 255 / 0.85)' : 'rgb(255 255 255 / 0.95)';
  ctx.stroke();
}

type Project = ReturnType<typeof makeProjector>['project'];

/** A square grid on the plane z = zc - R, for depth cues while rotating. */
function drawFloor(ctx: CanvasRenderingContext2D, project: Project, R: number, zc: number, grid: ThemeColor): void {
  const n = 8;
  const half = R * 1.05;
  const z = zc - R * 0.95;
  ctx.lineWidth = 1;
  ctx.strokeStyle = grid.css;
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const u = -half + (2 * half * i) / n;
    let p = project(u, -half, z);
    ctx.moveTo(p.x, p.y);
    p = project(u, half, z);
    ctx.lineTo(p.x, p.y);
    p = project(-half, u, z);
    ctx.moveTo(p.x, p.y);
    p = project(half, u, z);
    ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();
}

function drawEquilibria(ctx: CanvasRenderingContext2D, project: Project, params: LorenzParams, colors: SceneColors, scale: number): void {
  const points: { label: string; at: [number, number, number] }[] = [{ label: 'O', at: [0, 0, 0] }];
  const eq = equilibria(params);
  if (eq) {
    points.push({ label: 'C₊', at: eq[0]! }, { label: 'C₋', at: eq[1]! });
  }
  ctx.font = '600 12px Inter Variable, Inter, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  for (const { label, at } of points) {
    const p = project(at[0], at[1], at[2]);
    const r = Math.max(3, Math.min(5, scale * 0.35));
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = colors.inkMuted.css;
    ctx.stroke();
    ctx.fillStyle = colors.inkMuted.css;
    ctx.fillText(label, p.x + r + 4, p.y);
  }
}

/** Small x, y, z triad that follows the rotation, bottom left. */
function drawTriad(ctx: CanvasRenderingContext2D, view: View, colors: SceneColors, height: number): void {
  const ox = 34;
  const oy = height - 30;
  const len = 20;
  const cy = Math.cos(view.yaw);
  const sy = Math.sin(view.yaw);
  const cp = Math.cos(view.pitch);
  const sp = Math.sin(view.pitch);
  const axes: [string, number, number, number][] = [
    ['x', 1, 0, 0],
    ['y', 0, 1, 0],
    ['z', 0, 0, 1],
  ];
  ctx.font = '600 12px JetBrains Mono Variable, ui-monospace, monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = colors.inkMuted.css;
  ctx.fillStyle = colors.inkMuted.css;
  for (const [name, ax, ay, az] of axes) {
    const x1 = ax * cy - ay * sy;
    const y1 = ax * sy + ay * cy;
    const up = az * cp - y1 * sp;
    const ex = ox + x1 * len;
    const ey = oy - up * len;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.fillText(name, ox + x1 * (len + 8), oy - up * (len + 8));
  }
  ctx.textAlign = 'start';
}
