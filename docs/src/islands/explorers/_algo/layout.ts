/**
 * Where a plot may go on a stage so that nothing important hides under what floats over it: the values
 * box at the top left, the toolbar at the top right and the transport bar along the bottom edge.
 */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Height reserved at the bottom for the floating transport (and the Controls button on phones). */
export const DOCK = 76;
/** Width and height of the values box (title row plus one row per value), with a margin. */
export const hudZone = (items: number) => ({ w: 208, h: 44 + 26 * items });
/** The snapshot and full-screen buttons at the top right. */
export const TOOLBAR = { w: 104, h: 56 };

interface Fit {
  /** Space for tick labels at the left of the plot (the plot's box starts after it). */
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  /** Rows in the values box; 0 when the stage has none. */
  hud?: number;
  /** Room above the plot that belongs to it (a title), which must also clear the values box. */
  title?: number;
  /** Keep the dock band free (default true). */
  dock?: boolean;
}

function inside(region: Box, aspect: number | null): Box {
  if (region.w <= 0 || region.h <= 0) return { x: region.x, y: region.y, w: Math.max(0, region.w), h: Math.max(0, region.h) };
  if (aspect === null) return region;
  let w = region.w;
  let h = w / aspect;
  if (h > region.h) {
    h = region.h;
    w = h * aspect;
  }
  return { x: region.x + (region.w - w) / 2, y: region.y + (region.h - h) / 2, w, h };
}

/**
 * The plot rectangle: the largest box of the given aspect ratio (width / height; null for any shape)
 * inside the stage that stays clear of the values box, the toolbar and the transport. Where the plot would
 * touch the values box or the toolbar it moves beside or below it, whichever leaves more room.
 */
export function fitPlot(width: number, height: number, aspect: number | null, o: Fit = {}): Box {
  const left = o.left ?? 0;
  const right = o.right ?? 0;
  const top = o.top ?? 0;
  const bottom = (o.bottom ?? 0) + (o.dock === false ? 0 : DOCK);
  const region: Box = { x: left, y: top, w: width - left - right, h: height - top - bottom };
  const base = inside(region, aspect);
  const hud = o.hud ? hudZone(o.hud) : null;
  const title = o.title ?? 0;
  // Labels left of the plot count as part of it for the values box.
  const hits = (b: Box) => (hud !== null && b.x - left < hud.w && b.y - title < hud.h) || (b.x + b.w > width - TOOLBAR.w && b.y - title < TOOLBAR.h);
  if (!hits(base)) return base;

  const hudOptions = hud ? [{ x0: hud.w + left }, { y0: hud.h + title }] : [{}];
  const toolOptions = [{ x1: width - TOOLBAR.w }, { y0: TOOLBAR.h + title }];
  let best: Box | null = null;
  for (const a of hudOptions as { x0?: number; y0?: number }[]) {
    for (const b of toolOptions as { x1?: number; y0?: number }[]) {
      const x0 = Math.max(region.x, a.x0 ?? region.x);
      const y0 = Math.max(region.y, a.y0 ?? region.y, b.y0 ?? region.y);
      const x1 = Math.min(region.x + region.w, b.x1 ?? Infinity);
      const candidate = inside({ x: x0, y: y0, w: x1 - x0, h: region.y + region.h - y0 }, aspect);
      if (!best || candidate.w * candidate.h > best.w * best.h) best = candidate;
    }
  }
  return best ?? base;
}
