/** Drawing of the random walks explorer on a 2D canvas: the crowd, the Galton board, and the fan of averages. */
import type { ThemeColor } from '../../kit';
import { niceTicks, tickLabel } from '../_shared/plot';
import { bars, bell, boardDeviation, boardMean, expectedDensity, expectedDeviation, expectedReach, FOLLOWED, halfRadius, SIZES, type Averages, type Balls, type Walk } from './walks';

export type Colours = Record<'ink' | 'muted' | 'grid' | 'bg' | 'crowd' | 'mark' | 't1' | 't2' | 't3' | 't4' | 't5', ThemeColor>;
/** One colour for each walker or person that is followed. */
const followed = (c: Colours) => [c.t1, c.t2, c.t3, c.t4, c.t5];

const FONT = '11px ui-sans-serif, system-ui, sans-serif';
/** Heights that the playback bar covers at the bottom, and the live values and buttons at the top. */
const BAR = 66;
const VALUES = 96;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.fillStyle = fill;
  ctx.fill();
}

// ---- walkers --------------------------------------------------------------------------------------------------------

export function drawWalk(ctx: CanvasRenderingContext2D, width: number, height: number, walk: Walk, c: Colours) {
  const { crowd, ways } = walk;
  ctx.clearRect(0, 0, width, height);
  // The scale follows the circle that holds half of the walkers, so the crowd always looks the same size.
  const cx = width / 2;
  const cy = (height - BAR) / 2 + 6;
  const scale = (0.5 * Math.min(width, height - BAR)) / (2.5 * halfRadius(crowd.kind, Math.max(crowd.steps, 6)));
  // On a grid many walkers share a point. While the points are far apart, large pale dots add up and show how many.
  const small = crowd.walkers > 500 ? 2 : 3.5;
  const size = crowd.kind === 'square' || crowd.kind === 'forward' ? clamp(0.45 * scale, small, 8) : small;
  ctx.fillStyle = c.crowd.alpha(Math.max(0.15, (0.7 * small) / size));
  for (let i = ways.length; i < crowd.walkers; i++) {
    const x = cx + scale * crowd.x[i]!;
    const y = cy - scale * crowd.y[i]!;
    if (x > -size && x < width + size && y > -size && y < height + size) ctx.fillRect(x - size / 2, y - size / 2, size, size);
  }
  const colours = followed(c);
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'bevel';
  ways.forEach((way, i) => {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    let [px, py] = [cx, cy];
    for (let k = 2; k < way.length; k += 2) {
      const x = cx + scale * way[k]!;
      const y = cy - scale * way[k + 1]!;
      // Steps too small to see are left out of a long way.
      if (Math.abs(x - px) + Math.abs(y - py) < 1 && k < way.length - 2) continue;
      ctx.lineTo(x, y);
      [px, py] = [x, y];
    }
    ctx.strokeStyle = colours[i]!.alpha(0.8);
    ctx.stroke();
  });
  ctx.beginPath();
  ctx.arc(cx, cy, scale * halfRadius(crowd.kind, crowd.steps), 0, 2 * Math.PI);
  ctx.strokeStyle = c.ink.css;
  ctx.lineWidth = 2;
  ctx.stroke();
  dot(ctx, cx, cy, 3.5, c.ink.css);
  ways.forEach((way, i) => {
    const x = cx + scale * way[way.length - 2]!;
    const y = cy - scale * way[way.length - 1]!;
    dot(ctx, x, y, 6.5, c.bg.css);
    dot(ctx, x, y, 5, colours[i]!.css);
  });
}

// ---- Galton board ---------------------------------------------------------------------------------------------------

export function drawBoard(ctx: CanvasRenderingContext2D, width: number, height: number, balls: Balls, c: Colours) {
  const { board, chance, falling } = balls;
  const { rows, right } = board;
  ctx.clearRect(0, 0, width, height);
  const top = 14;
  const floor = height - BAR - 22;
  const pegs = 0.56 * (floor - top);
  const gap = Math.min((width * 0.94) / (rows + 1), (3 * pegs) / (rows + 1));
  const drop = pegs / (rows + 1);
  const r = clamp(0.12 * Math.min(gap, drop), 1, 4);
  // Row and turns to the right so far, as a place on the board.
  const x = (row: number, turns: number) => width / 2 + gap * (turns - row / 2);
  const y = (row: number) => top + drop * (row + 0.4);
  for (let row = 0; row < rows; row++) for (let k = 0; k <= row; k++) dot(ctx, x(row, k), y(row), r, c.muted.css);

  const count = Math.max(1, board.balls);
  const most = Math.max(...chance, ...Array.from(board.bins, (n) => n / count));
  const room = floor - top - pegs - 14;
  const tall = (share: number) => (share / most) * room;
  const wide = Math.max(1, gap - 2);
  ctx.font = FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const every = [1, 2, 5, 10].find((n) => n * gap >= 20) ?? 10;
  for (let k = 0; k <= rows; k++) {
    const left = x(rows, k) - gap / 2 + 1;
    const measured = tall(board.bins[k]! / count);
    ctx.fillStyle = c.crowd.alpha(0.75);
    ctx.fillRect(left, floor - measured, wide, measured);
    ctx.fillStyle = c.ink.css;
    ctx.fillRect(left, floor - tall(chance[k]!) - 1, wide, 2);
    ctx.fillStyle = c.muted.css;
    if (k % every === 0) ctx.fillText(String(k), x(rows, k), floor + 6);
  }
  ctx.fillStyle = c.muted.alpha(0.6);
  ctx.fillRect(x(rows, 0) - gap / 2, floor, gap * (rows + 1), 1);
  const deviation = boardDeviation(rows, right);
  if (deviation > 0) {
    ctx.beginPath();
    for (let i = 0; i <= 240; i++) {
      const k = -0.5 + ((rows + 1) * i) / 240;
      ctx.lineTo(x(rows, k), floor - tall(bell(k, boardMean(rows, right), deviation)));
    }
    ctx.strokeStyle = c.mark.css;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  const ball = clamp(0.24 * Math.min(gap, drop), 2, 8);
  for (const { way, row: at } of falling) {
    const row = Math.floor(at);
    const part = at - row;
    let turns = 0;
    for (let k = 0; k < Math.min(row, rows); k++) turns += way[k]!;
    // It lands on a peg, hops a little and falls to the next row, half a gap to one side.
    const px = row < rows ? x(row + part, turns + way[row]! * part) : x(rows, turns);
    dot(ctx, px, y(row + part * part * 1.35 - part * 0.35) - r - ball, ball, c.mark.css);
  }
}

// ---- averages -------------------------------------------------------------------------------------------------------

/** Where the parts of the averages chart are: `left` to `right` holds the fan, `side` to `end` the bars. */
export function fanLayout(width: number, height: number) {
  const right = Math.round(0.68 * width);
  return { left: 34, right, side: right + 10, end: width - 8, top: VALUES + 24, bottom: height - BAR - 38 };
}
/** The number of numbers under a place on the fan. */
export function sizeAt(width: number, height: number, x: number): number {
  const { left, right } = fanLayout(width, height);
  return Math.round(SIZES[SIZES.length - 1]! ** clamp((x - left) / (right - left), 0, 1));
}

export function drawFan(ctx: CanvasRenderingContext2D, width: number, height: number, all: Averages, marked: number, zoom: boolean, c: Colours) {
  const { source } = all;
  const n = SIZES[marked]!;
  const { left, right, side, end, top, bottom } = fanLayout(width, height);
  const reach = 4 * expectedDeviation(source, n);
  const [low, high] = zoom && Number.isFinite(reach) ? [source.mean - reach, source.mean + reach] : [source.low, source.high];
  const x = (size: number) => left + ((right - left) * Math.log(size)) / Math.log(SIZES[SIZES.length - 1]!);
  const y = (v: number) => bottom - ((bottom - top) * (v - low)) / (high - low);
  ctx.clearRect(0, 0, width, height);
  ctx.font = FONT;
  ctx.lineWidth = 1;

  const { ticks, step } = niceTicks(low, high, (bottom - top) / 60);
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const t of ticks) {
    ctx.fillStyle = c.grid.css;
    ctx.fillRect(left, Math.round(y(t)), end - left, 1);
    ctx.fillStyle = c.muted.css;
    ctx.fillText(tickLabel(t, step), left - 6, y(t));
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const size of [1, 10, 100, 1000]) ctx.fillText(String(size), x(size), bottom + 6);
  ctx.fillText('numbers in every average', (left + right) / 2, bottom + 20);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = c.ink.css;
  ctx.fillText(n === 1 ? 'single numbers' : `averages of ${n}`, (side + end) / 2, top - 10);

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, end - left, bottom - top);
  ctx.clip();
  const band = (from: number, to: number, alpha: number) => {
    ctx.beginPath();
    SIZES.forEach((size, k) => ctx.lineTo(x(size), y(all.quantile(k, from))));
    for (let k = SIZES.length - 1; k >= 0; k--) ctx.lineTo(x(SIZES[k]!), y(all.quantile(k, to)));
    ctx.fillStyle = c.crowd.alpha(alpha);
    ctx.fill();
  };
  band(0.025, 0.975, 0.22);
  band(0.25, 0.75, 0.3);
  const curve = (colour: string, thick: number, value: (k: number) => number) => {
    ctx.beginPath();
    SIZES.forEach((size, k) => ctx.lineTo(x(size), clamp(y(value(k)), -1e4, 1e4)));
    ctx.strokeStyle = colour;
    ctx.lineWidth = thick;
    ctx.lineJoin = 'round';
    ctx.stroke();
  };
  const colours = followed(c);
  for (let p = 0; p < FOLLOWED; p++) curve(colours[p]!.css, 1.25, (k) => all.ways[p]![k]!);
  for (const sign of [-1, 1]) curve(c.ink.css, 2, (k) => source.mean + sign * expectedReach(source, SIZES[k]!));
  ctx.fillStyle = c.mark.css;
  ctx.fillRect(x(n) - 1, top, 2, bottom - top);

  const b = bars(all.sorted[marked]!, source, n, low, high, 50);
  const most = Math.max(expectedDensity(source, n, source.mean), ...b.density);
  const across = (density: number) => side + ((end - side) * 0.96 * density) / most;
  ctx.fillStyle = c.crowd.alpha(0.75);
  b.density.forEach((density, k) => {
    const upper = y(b.first + b.width * (k + 1));
    const tall = y(b.first + b.width * k) - upper;
    ctx.fillRect(side, upper + 0.5, across(density) - side, Math.max(1, tall - 1));
  });
  ctx.beginPath();
  for (let i = 0; i <= 240; i++) {
    const v = low + ((high - low) * i) / 240;
    ctx.lineTo(across(expectedDensity(source, n, v)), y(v));
  }
  ctx.strokeStyle = c.mark.css;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = c.muted.alpha(0.6);
  ctx.fillRect(side, top, 1, bottom - top);
}
