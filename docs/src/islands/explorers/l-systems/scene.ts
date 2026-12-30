/** From the turtle's drawing to flat, coloured shapes, and those on a canvas or in an SVG file. */
import type { Drawing, System, Vec } from './lsystem';

/** Where the drawing is seen from. In the plane the two angles do not matter. */
export interface View {
  /** Radians: around the vertical, and from above. */
  yaw: number;
  pitch: number;
  zoom: number;
  /** The middle is shifted by this, in parts of the height. */
  x: number;
  y: number;
}
export const HOME: Readonly<View> = { yaw: 0.5, pitch: 0.18, zoom: 1, x: 0, y: 0 };

type Rgb = readonly [number, number, number];
export interface Palette {
  paper: Rgb;
  /** Of a curve, from its start to its end. */
  way: readonly Rgb[];
  stem: readonly [Rgb, Rgb];
  leaf: readonly [Rgb, Rgb];
  petal: readonly [Rgb, Rgb];
  heart: Rgb;
}
const PLANT = { stem: [[134, 96, 62], [112, 158, 74]], leaf: [[64, 138, 66], [132, 190, 88]], petal: [[168, 96, 214], [226, 160, 240]], heart: [246, 200, 80] } as const;
export const PALETTES: Readonly<Record<'light' | 'dark', Omit<Palette, 'paper'>>> = {
  dark: { ...PLANT, way: [[54, 105, 235], [140, 84, 224], [226, 70, 118], [250, 140, 60], [252, 222, 110]] },
  light: { ...PLANT, stem: [[122, 84, 52], [92, 136, 58]], leaf: [[44, 116, 50], [104, 164, 66]], petal: [[140, 66, 190], [196, 118, 222]], heart: [222, 160, 24], way: [[38, 84, 204], [122, 62, 204], [206, 44, 96], [220, 98, 20], [172, 120, 0]] },
};

/** A shape in pixels: a line of some width (two corners) or a filled outline. */
export interface Shape {
  at: number[];
  /** Of a line; 0 for a filled outline. */
  width: number;
  /** Larger is nearer. */
  depth: number;
  colour: string;
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])];
const css = (c: Rgb) => `#${((1 << 24) | (Math.round(c[0]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[2])).toString(16).slice(1)}`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Colour of a moment between 0 and 1, in 96 steps, so that lines next to each other can be drawn in one go. */
function momentColour(way: readonly Rgb[], t: number): Rgb {
  const at = (Math.round(clamp(t, 0, 1) * 96) / 96) * (way.length - 1);
  const k = Math.min(Math.floor(at), way.length - 2);
  return mix(way[k]!, way[k + 1]!, at - k);
}
/** A curve is at most this wide, in steps, so that its lines stay apart. */
const GAP = 0.3;

/** Shapes for the parts from number `from` up to `to`, those at the back first. */
export function shapes(system: System, drawing: Drawing, view: View, width: number, height: number, palette: Palette, from = 0, to = drawing.parts.length): Shape[] {
  const { flat, low, high, extent, reach, parts } = drawing;
  const middle = low.map((x, k) => (x + high[k]!) / 2) as unknown as Vec;
  const [cy, sy, cp, sp] = [Math.cos(view.yaw), Math.sin(view.yaw), Math.cos(view.pitch), Math.sin(view.pitch)];
  const far = 3 * Math.max(extent, 1e-9); // the eye, away from the middle
  // Room for the drawing, whatever side it shows.
  const tall = high[1] - low[1];
  const wide = flat ? high[0] - low[0] : 2 * reach;
  const room = flat ? tall : tall * cp + 2 * reach * Math.abs(sp);
  const scale = (flat ? 0.92 : 0.86) * view.zoom * Math.min(width / Math.max(wide, 1e-9), height / Math.max(room, 1e-9));
  const spot = (p: Vec): [x: number, y: number, depth: number, size: number] => {
    let x = p[0] - middle[0];
    let y = p[1] - middle[1];
    let z = p[2] - middle[2];
    let size = scale;
    if (!flat) {
      [x, z] = [cy * x + sy * z, cy * z - sy * x];
      [y, z] = [cp * y - sp * z, cp * z + sp * y];
      size *= far / (far - z);
    }
    return [width / 2 + view.x * height + size * x, height / 2 + view.y * height - size * y, z, size];
  };
  const first = (system.width / 100) * extent;
  const trunk = system.plant ? first : Math.min(first, GAP);
  const out: Shape[] = [];
  for (let i = from; i < Math.min(to, parts.length); i++) {
    const p = parts[i]!;
    const a = spot(p.from);
    const b = spot(p.to);
    let depth = (a[2] + b[2]) / 2;
    const shade = 0.5 + 0.5 * Math.sin(i * 2.4); // neighbours differ a little
    let colour: Rgb;
    let at: number[];
    let lineWidth = 0;
    if (p.kind === 'line') {
      at = [a[0], a[1], b[0], b[1]];
      lineWidth = Math.max(1.1, p.width * trunk * a[3]);
      colour = system.plant ? mix(...palette.stem, drawing.mostOrder ? p.order / drawing.mostOrder : 0) : momentColour(palette.way, parts.length > 1 ? i / (parts.length - 1) : 0);
    } else if (p.kind === 'heart') {
      at = [a[0], a[1], a[0], a[1]];
      lineWidth = 2 * p.width * a[3];
      depth += 0.02 * p.width;
      colour = palette.heart;
    } else {
      const beside = (along: number, aside: number) => spot(p.from.map((x, k) => x + along * (p.to[k]! - x) + aside * p.side[k]!) as unknown as Vec);
      const [c, d, e, f] = [beside(0.35, 1), beside(0.72, 0.75), beside(0.72, -0.75), beside(0.35, -1)];
      at = [a[0], a[1], c[0], c[1], d[0], d[1], b[0], b[1], e[0], e[1], f[0], f[1]];
      colour = mix(...(p.kind === 'leaf' ? palette.leaf : palette.petal), shade);
    }
    if (!flat) colour = mix(palette.paper, colour, 0.62 + 0.38 * clamp((depth / Math.max(extent / 2, 1e-9) + 1) / 2, 0, 1));
    out.push({ at, width: lineWidth, depth, colour: css(colour) });
  }
  return flat ? out : out.sort((p, q) => p.depth - q.depth);
}

/** Draws the shapes; lines in the same colour and width that follow each other in one go. */
export function paint(ctx: CanvasRenderingContext2D, all: readonly Shape[]) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  let open: Shape | null = null;
  let end = [NaN, NaN];
  const close = () => {
    if (open) ctx.stroke();
    open = null;
  };
  for (const s of all) {
    const [x, y, u, v] = s.at as [number, number, number, number];
    if (s.width > 0) {
      if (!open || open.colour !== s.colour || Math.abs(open.width - s.width) > 0.05) {
        close();
        open = s;
        end = [NaN, NaN];
        ctx.strokeStyle = s.colour;
        ctx.lineWidth = s.width;
        ctx.beginPath();
      }
      if (x !== end[0] || y !== end[1]) ctx.moveTo(x, y);
      ctx.lineTo(u, v);
      end = [u, v];
    } else {
      close();
      ctx.fillStyle = s.colour;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 2; k < s.at.length; k += 2) ctx.lineTo(s.at[k]!, s.at[k + 1]!);
      ctx.fill();
    }
  }
  close();
}

/** The shapes as path elements: `d`, and either a stroke or a fill. */
export function paths(all: readonly Shape[], digits = 2): { d: string; colour: string; width: number }[] {
  const out: { d: string; colour: string; width: number; end: string }[] = [];
  const text = (x: number) => String(Number(x.toFixed(digits)));
  for (const s of all) {
    const points = Array.from({ length: s.at.length / 2 }, (_, k) => `${text(s.at[2 * k]!)} ${text(s.at[2 * k + 1]!)}`);
    const last = out[out.length - 1];
    if (s.width > 0 && last && last.width > 0 && last.colour === s.colour && text(last.width) === text(s.width)) {
      last.d += (last.end === points[0] ? '' : `M${points[0]}`) + `L${points[1]}`;
      last.end = points[1]!;
    } else out.push({ d: `M${points.join('L')}${s.width > 0 ? '' : 'Z'}`, colour: s.colour, width: s.width, end: points[points.length - 1]! });
  }
  return out;
}
export function svgFile(all: readonly Shape[], width: number, height: number, paper: Rgb): string {
  const items = paths(all).map((p) => (p.width > 0 ? `<path fill="none" stroke="${p.colour}" stroke-width="${p.width.toFixed(2)}" d="${p.d}"/>` : `<path fill="${p.colour}" d="${p.d}"/>`));
  return [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.round(width)} ${Math.round(height)}" stroke-linecap="round" stroke-linejoin="round">`, `<rect width="100%" height="100%" fill="${css(paper)}"/>`, ...items, '</svg>', ''].join('\n');
}
/** "#rrggbb" or "rgb(r, g, b)" as three numbers. */
export function rgbOf(colour: string): Rgb {
  if (colour.startsWith('#')) {
    const n = parseInt(colour.length === 4 ? colour.slice(1).replace(/./g, '$&$&') : colour.slice(1, 7), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }
  const [r, g, b] = (colour.match(/[\d.]+/g) ?? ['0', '0', '0']).map(Number);
  return [r ?? 0, g ?? 0, b ?? 0];
}
