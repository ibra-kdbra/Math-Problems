/** Small helpers for axes and ticks on Canvas 2D (no React). */

/** "Nice" tick values covering [lo, hi] with about `count` ticks (1, 2, 5 times a power of ten). */
export function niceTicks(lo: number, hi: number, count = 6): number[] {
  const span = hi - lo;
  if (!(span > 0)) return [lo];
  const raw = span / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  const step = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * pow;
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) ticks.push(Number(v.toPrecision(12)));
  return ticks;
}

/** Decimals needed to show multiples of `step` without noise. */
export function decimalsFor(step: number): number {
  if (!(step > 0)) return 0;
  return Math.max(0, Math.min(8, Math.ceil(-Math.log10(step) - 1e-9)));
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Narrowest stage (CSS px) that still has room for the live-values HUD at its top left. */
export const HUD_MIN_WIDTH = 520;

/**
 * Room that charts leave free of drawing for what floats over the stage: at the top, the live-values HUD
 * (wide stages only; narrower ones drop the HUD and list the values in the panel), and at the bottom the
 * transport bar or, when the panel is a bottom sheet (`docked` false), the Controls button.
 */
export function overlayInsets(width: number, transport: boolean, docked: boolean): { top: number; bottom: number; hud: boolean } {
  const hud = width === 0 || width >= HUD_MIN_WIDTH;
  return { hud, top: hud ? 104 : 0, bottom: transport || !docked ? 60 : 0 };
}
