/** What lies on top of the picture: the roots and poles, and the path of a start. */
import { complexToScreen, type View } from '../_mandelbrot/mandelbrot';
import { distance, rgb, ROOT_COLOURS, type Complex, type Func } from './newton';

const DARK = 'rgb(0 0 0 / 0.65)';
const LIGHT = 'rgb(255 255 255)';

export interface Overlay {
  func: Func;
  /** Index into the roots followed by the poles; -1: none. */
  selected: number;
  path: readonly Complex[] | null;
}

export function drawOverlay(ctx: CanvasRenderingContext2D, view: View, width: number, height: number, { func, selected, path }: Overlay) {
  const at = (z: Complex) => complexToScreen(view, width, height, z[0], z[1]);
  const twice = (draw: () => void, thin: number, colour = LIGHT) => {
    ctx.lineWidth = thin + 2;
    ctx.strokeStyle = DARK;
    draw();
    ctx.lineWidth = thin;
    ctx.strokeStyle = colour;
    draw();
  };
  ctx.lineJoin = ctx.lineCap = 'round';
  if (path && path.length) {
    const points = path.map(at);
    twice(() => {
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }, 1.75);
    points.forEach(([x, y], i) => {
      ctx.beginPath();
      ctx.arc(x, y, i ? 2.75 : 5, 0, 2 * Math.PI);
      ctx.fillStyle = LIGHT;
      ctx.fill();
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = DARK;
      ctx.stroke();
    });
  }
  const all = [...func.roots, ...func.poles];
  all.forEach((z, k) => {
    const [x, y] = at(z);
    const root = k < func.roots.length;
    const same = all.findIndex((other) => distance(other, z) < 1e-9);
    const shape = (size: number) => {
      ctx.beginPath();
      if (root) ctx.arc(x, y, size, 0, 2 * Math.PI);
      else ctx.rect(x - size * 0.85, y - size * 0.85, 1.7 * size, 1.7 * size);
    };
    // A root that is there twice has a ring of its own around it.
    const size = same === k ? 7 : 11;
    shape(size);
    if (same === k) {
      ctx.fillStyle = root ? rgb(ROOT_COLOURS[k]!) : LIGHT;
      ctx.fill();
    }
    twice(() => ctx.stroke(), 2, root ? LIGHT : 'rgb(20 20 26)');
    if (k === selected) {
      shape(size + 6);
      twice(() => ctx.stroke(), 1.5);
    }
  });
}

/** A ring around the place of the current function on the map of all cubics. */
export function drawPlace(ctx: CanvasRenderingContext2D, view: View, width: number, height: number, c: Complex) {
  const [x, y] = complexToScreen(view, width, height, c[0], c[1]);
  for (const [thickness, colour] of [
    [4, DARK],
    [2, LIGHT],
  ] as const) {
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, 2 * Math.PI);
    ctx.lineWidth = thickness;
    ctx.strokeStyle = colour;
    ctx.stroke();
  }
}
