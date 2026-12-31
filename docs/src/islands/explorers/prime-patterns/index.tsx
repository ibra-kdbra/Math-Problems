/**
 * Prime patterns explorer: primes on a spiral, primes in the plane that one can walk across, and the count of the primes
 * rebuilt from the zeros of the zeta function. The mathematics is that of Number_Theory/Prime_Patterns.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ExplorerFrame,
  Formula,
  Legend,
  PanelSection,
  Presets,
  Readout,
  Readouts,
  SERIES,
  Slider,
  Stage,
  Toggle,
  Transport,
  useAnimationLoop,
  useHiDPICanvas,
  usePlayback,
  useSampler,
  useShareState,
  useThemeColors,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import { Segmented } from '../_dynamics/Segmented';
import shared from '../_dynamics/shared.module.css';
import { LongReadout } from '../_shared/StageView';
import styles from './prime-patterns.module.css';
import { allEven, armThrough, cellOfArm, firstRing, polynomialOf, primesUpTo, Rebuilt, sameArm, Spiral, Walk, Zeros, type Arm, type Cell, type LatticeId, type Quadratic, type Tally, type Whole } from './primes';
import { armColour, css, drawSteps, Frame, PlanePicture, PRIME_COLOUR, ramp, spiralPaths, SpiralPicture, UNREACHED, xAt, type View } from './scene';

export const meta: ExplorerMeta = {
  title: 'Prime patterns explorer',
  summary: 'Find the diagonals that primes prefer, walk across a star of primes, and build their count from waves.',
  aspect: '4 / 3',
};

type Show = 'spiral' | 'plane' | 'steps';
const SHOWS: readonly { value: Show; label: string }[] = [
  { value: 'spiral', label: 'Spiral' },
  { value: 'plane', label: 'Plane' },
  { value: 'steps', label: 'Staircase' },
];
const STARTS = [
  { id: 'one', label: '1', hint: 'The spiral as Ulam drew it.', start: 1 },
  { id: 'seventeen', label: '17', hint: 'j² + j + 17 is prime for every j up to 15.', start: 17 },
  { id: 'fortyone', label: '41', hint: 'j² + j + 41 is prime for every j up to 39: a whole diagonal.', start: 41 },
  { id: 'million', label: '1 million', hint: 'Primes are rarer up here, and still keep to their lines.', start: 1_000_000 },
] as const;
type StartId = (typeof STARTS)[number]['id'];
const LATTICES: readonly { value: LatticeId; label: string }[] = [
  { value: 'gauss', label: 'Gaussian' },
  { value: 'eisenstein', label: 'Eisenstein' },
];
/** The squared lengths of the jumps; `reach` is as far as the plane has to go so that the walk comes to its end. */
const JUMPS = {
  gauss: [
    { value: '1', label: '1', reach: 110 },
    { value: '2', label: '√2', reach: 110 },
    { value: '4', label: '2', reach: 110 },
    { value: '8', label: '√8', reach: 110 },
    { value: '10', label: '√10', reach: 1040 },
  ],
  eisenstein: [
    { value: '1', label: '1', reach: 110 },
    { value: '3', label: '√3', reach: 110 },
    { value: '4', label: '2', reach: 110 },
    { value: '7', label: '√7', reach: 560 },
  ],
} as const;
const ENDS = [
  { value: '30', label: '30' },
  { value: '100', label: '100' },
  { value: '300', label: '300' },
  { value: '1000', label: '1000' },
] as const;

const RINGS = 200;
const BEST = 10;
const MOST_ZEROS = 300;
const PLACES = 601;
/** A staircase without motion starts with this many waves. */
const HEAD_START = 30;
/** Milliseconds of every frame that new waves may take. */
const FRAME_WORK = 9;
const COLOURS = { ink: '--stage-ink', muted: '--stage-ink-muted', grid: '--stage-grid', bg: '--stage-bg', curve: SERIES[1], wave: SERIES[0] } as const;
const HOME: View = { x: 0, y: 0, across: 101 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const whole = (n: number) => n.toLocaleString('en-GB');
const signed = (c: number) => (c === 0 ? '' : ` ${c > 0 ? '+' : '−'} ${whole(Math.abs(c))}`);
const nameOf = ({ plusJ, c }: Quadratic) => `j²${plusJ ? ' + j' : ''}${signed(c)}`;
const texOf = ({ plusJ, odd, c }: Quadratic) => String.raw`j^2${plusJ ? ' + j' : ''}${c === 0 ? '' : `${c > 0 ? '+' : '-'} ${Math.abs(c)}`}, \quad j = ${odd ? '1, 3, 5' : '0, 2, 4'} \dots`;

let smallPrimes: number[] | null = null;
const small = () => (smallPrimes ??= primesUpTo(20_000));
const zeros = new Zeros();
const walks = new Map<string, Walk>();
function walkOf(lattice: LatticeId, jump: string): Walk {
  const key = `${lattice} ${jump}`;
  if (!walks.has(key)) walks.set(key, new Walk(lattice, Number(jump), JUMPS[lattice].find((j) => j.value === jump)!.reach));
  return walks.get(key)!;
}
const viewOf = (walk: Walk): View => ({ x: 0, y: 0, across: Math.max(14, 2.25 * walk.distance) });
/** Builds something when it is first needed, and once. */
function later<T>(make: () => T): () => T {
  let made: { value: T } | null = null;
  return () => (made ??= { value: make() }).value;
}

export default function PrimePatternsExplorer(_props: ExplorerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, metrics, metricsRef, get2d } = useHiDPICanvas();
  const theme = useThemeColors(COLOURS, stageRef);
  const playback = usePlayback({ autoplay: true });
  const { setPlaying, playingRef, speedRef } = playback;
  const [animated] = useState(playback.playing);

  const [show, setShow] = useState<Show>('spiral');
  const [start, setStart] = useState(1);
  const [lines, setLines] = useState(true);
  const [divisors, setDivisors] = useState(false);
  const [lattice, setLattice] = useState<LatticeId>('gauss');
  const [jumpOf, setJumpOf] = useState<Record<LatticeId, string>>({ gauss: '8', eisenstein: '4' });
  const [end, setEnd] = useState<(typeof ENDS)[number]['value']>('100');
  /** The number that was chosen on the spiral and in the plane, and the one under the mouse, which goes first. */
  const [cell, setCell] = useState<Cell | null>(null);
  const [point, setPoint] = useState<Whole | null>(null);
  const [hovered, setHovered] = useState<{ cell?: Cell; point?: Whole; place?: number } | null>(null);
  const [moves, setMoves] = useState(0);
  const moved = () => setMoves((n) => n + 1);

  const jump = jumpOf[lattice];
  const spiral = useMemo(() => new Spiral(start, RINGS), [start]);
  const arms = useMemo(() => spiral.arms(), [spiral]);
  const best = useMemo(() => arms.slice(0, BEST).map(({ arm }) => spiral.tally(arm, small())), [arms, spiral]);
  const inPlane = show === 'plane';
  const walk = useMemo(() => (inPlane ? walkOf(lattice, jump) : null), [inPlane, lattice, jump]);
  const counting = show === 'steps';
  const curve = useMemo(() => (counting ? new Rebuilt(Number(end), PLACES) : null), [counting, end]);

  const seenCell = hovered?.cell ?? cell;
  const seenPoint = hovered?.point ?? point;
  const place = hovered?.place ?? null;
  /** The better one of the two diagonals through the number. */
  const line = useMemo(() => (seenCell && (seenCell.x || seenCell.y) ? betterLine(spiral, seenCell) : null), [spiral, seenCell]);

  // ---- how far things have come ----------------------------------------------------------------------
  const ring = useRef(animated ? 0 : RINGS);
  const jumps = useRef(animated ? 0 : Infinity);
  const waves = useRef(animated ? 0 : HEAD_START);
  const owed = useRef(0);
  /** Brings the staircase to a number of zeros. */
  const bring = useCallback(
    (count: number, until = Infinity) => {
      if (!curve) return;
      waves.current = count;
      if (count < curve.zeros) curve.clear();
      while (curve.zeros < count && performance.now() < until) curve.add(zeros.at(curve.zeros));
    },
    [curve],
  );
  useEffect(() => {
    bring(waves.current);
    moved();
  }, [bring]);
  const finished = () => (show === 'spiral' ? ring.current >= RINGS : show === 'plane' ? jumps.current >= (walk?.steps ?? 0) : (curve?.zeros ?? 0) >= MOST_ZEROS);

  // ---- views and links -------------------------------------------------------------------------------
  const spiralView = useRef<View>({ ...HOME });
  const planeView = useRef<View | null>(null);
  const viewNow = (): View => (show === 'plane' && walk ? (planeView.current ??= viewOf(walk)) : spiralView.current);
  const widest = show === 'plane' ? 2.05 * (walk?.reach ?? 110) : 2 * RINGS + 1;
  const digits = (v: View) => [v.x, v.y, v.across].map((n) => Number(n.toFixed(2))).join('_');
  const parse = (text: string, count: number) => {
    const numbers = text.split('_').map((v) => (/^-?\d{1,5}(\.\d+)?$/.test(v) ? Number(v) : NaN));
    return numbers.length === count && numbers.every(Number.isFinite) ? numbers : null;
  };
  useShareState(
    'place',
    () => {
      const home = show === 'plane' && walk ? viewOf(walk) : HOME;
      return show !== 'steps' && digits(viewNow()) !== digits(home) ? digits(viewNow()) : null;
    },
    (text) => {
      const n = parse(text, 3);
      if (!n) return;
      const reach = show === 'plane' ? (walk?.reach ?? 110) : RINGS;
      Object.assign(viewNow(), { x: clamp(n[0]!, -reach, reach), y: clamp(n[1]!, -reach, reach), across: clamp(n[2]!, 9, widest) });
      moved();
    },
  );
  useShareState(
    'number',
    () => (show === 'spiral' && cell ? `${cell.x}_${cell.y}` : show === 'plane' && point ? point.join('_') : null),
    (text) => {
      const n = parse(text, 2)?.map(Math.trunc);
      if (n) choose(n[0]!, n[1]!);
    },
  );

  // ---- picture ---------------------------------------------------------------------------------------
  const spiralPicture = useMemo(() => later(() => new SpiralPicture(spiral, divisors, lines ? best.map((t) => t.arm) : [])), [spiral, divisors, lines, best]);
  const planePicture = useMemo(() => (walk ? later(() => new PlanePicture(walk)) : null), [walk]);
  const render = useCallback(() => {
    const ctx = get2d();
    const { width, height, dpr } = metricsRef.current;
    if (!ctx || !theme.ready || width === 0) return;
    if (show === 'spiral') spiralPicture().draw(ctx, new Frame(viewNow(), width, height), dpr, ring.current, line?.arm ?? null, seenCell, theme.colors);
    else if (planePicture) planePicture().draw(ctx, new Frame(viewNow(), width, height), dpr, jumps.current, seenPoint, theme.colors);
    else if (curve) drawSteps(ctx, width, height, curve, place, theme.colors);
    // viewNow only reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [get2d, metricsRef, theme, show, spiralPicture, planePicture, curve, line, seenCell, seenPoint, place]);
  useEffect(render, [render, metrics, moves]);

  useAnimationLoop(
    ({ dt }) => {
      if (!playingRef.current) return; // paused a moment ago
      const passed = dt * speedRef.current;
      if (show === 'spiral') ring.current = Math.min(RINGS, ring.current + 35 * passed);
      else if (walk) jumps.current = Math.min(walk.steps, jumps.current + passed * Math.max(8, walk.steps / 5));
      else if (curve) {
        owed.current += passed * Math.max(1.5, 0.35 * curve.zeros);
        const more = Math.floor(owed.current);
        owed.current -= more;
        if (more > 0) bring(Math.min(MOST_ZEROS, curve.zeros + more), performance.now() + FRAME_WORK);
      }
      if (finished()) setPlaying(false);
      render();
    },
    { running: playback.playing, target: stageRef },
  );
  const now = useSampler(
    () => ({
      jumps: walk ? Math.min(walk.steps, Math.floor(jumps.current)) : 0,
      zeros: curve?.zeros ?? 0,
      miss: curve?.miss ?? 0,
      rebuilt: curve && place !== null ? curve.value[place]! : 0,
    }),
    { active: playback.playing && show !== 'spiral', deps: [walk, curve, moves, place] },
  );

  // ---- changes ---------------------------------------------------------------------------------------
  const playIfAnimated = () => animated && setPlaying(true);
  const changeShow = (next: Show) => {
    setHovered(null);
    setShow(next);
    playIfAnimated();
  };
  const changeStart = (n: number) => {
    ring.current = RINGS;
    if (show === 'spiral') setPlaying(false);
    setStart(clamp(Math.round(n), 1, 1_000_000));
  };
  const newWalk = () => {
    planeView.current = null;
    jumps.current = animated ? 0 : Infinity;
    playIfAnimated();
  };
  const changeLattice = (next: LatticeId) => {
    if (next === lattice) return;
    setPoint(null);
    setHovered(null);
    setLattice(next);
    newWalk();
  };
  const changeJump = (next: string) => {
    if (next === jump) return;
    setJumpOf((all) => ({ ...all, [lattice]: next }));
    newWalk();
  };
  const changeZeros = (n: number) => {
    setPlaying(false);
    bring(clamp(Math.round(n), 0, MOST_ZEROS));
    moved();
  };
  const restart = () => {
    if (show === 'spiral') ring.current = 0;
    else if (show === 'plane') jumps.current = 0;
    else bring(0);
    moved();
  };
  const again = () => {
    restart();
    setPlaying(true);
  };
  const playOrPause = () => {
    if (!playback.playing && finished()) restart();
    setPlaying(!playback.playing);
  };
  const oneMore = () => {
    if (show === 'spiral') ring.current = Math.min(RINGS, ring.current + 1);
    else if (walk) jumps.current = Math.min(walk.steps, Math.floor(jumps.current) + 1);
    else bring(Math.min(MOST_ZEROS, (curve?.zeros ?? 0) + 1));
    moved();
  };
  /** Chooses a number by its place, and brings it into the picture. */
  const choose = (a: number, b: number) => {
    setHovered(null);
    let at: { x: number; y: number } | null = null;
    if (show === 'spiral' && spiral.holds({ x: a, y: b })) {
      setCell({ x: a, y: b });
      at = { x: a, y: b };
    } else if (walk?.holds([a, b])) {
      setPoint([a, b]);
      at = { x: walk.numbers.x([a, b]), y: walk.numbers.y([a, b]) };
    }
    const { width, height } = metricsRef.current;
    if (at && width > 0 && !new Frame(viewNow(), width, height).shows(at.x, at.y)) Object.assign(viewNow(), at);
    moved();
  };
  const step = (dx: number, dy: number) => {
    const from = show === 'spiral' ? (cell ?? { x: 0, y: 0 }) : { x: point?.[0] ?? 0, y: point?.[1] ?? 0 };
    choose(from.x + dx, from.y + dy);
  };
  const chooseLine = (arm: Arm) => {
    if (line && sameArm(line.arm, arm)) return setCell(null);
    // The first number of the line for which it is the better one of its two diagonals.
    for (let r = firstRing(arm); r <= RINGS; r++) {
      const c = cellOfArm(arm, r);
      if (sameArm(betterLine(spiral, c).arm, arm)) return choose(c.x, c.y);
    }
  };

  // ---- pointer, wheel and keys -----------------------------------------------------------------------
  const zoom = useCallback(
    (factor: number, left?: number, top?: number) => {
      if (show === 'steps') return;
      const v = viewNow();
      const { width, height } = metricsRef.current;
      const frame = new Frame(v, width, height);
      const at = left === undefined || top === undefined ? { x: v.x, y: v.y } : frame.at(left, top);
      const across = clamp(v.across / factor, 9, widest);
      const k = across / v.across;
      Object.assign(v, { x: at.x + (v.x - at.x) * k, y: at.y + (v.y - at.y) * k, across });
      moved();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [show, walk, metricsRef],
  );
  useEffect(() => {
    // A native, non-passive listener: React's onWheel cannot stop the page from scrolling.
    const canvas = canvasRef.current;
    if (!canvas || show === 'steps') return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = canvas.getBoundingClientRect();
      const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      zoom(Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - box.left, e.clientY - box.top);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [canvasRef, show, zoom]);

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  /** How far the pointer has gone since it went down: a short way is a click. */
  const travelled = useRef(0);
  const under = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const [left, top] = [e.clientX - box.left, e.clientY - box.top];
    if (curve) return { place: Math.round(((xAt(box.width, box.height, curve.end, left) - 2) / (curve.end - 2)) * (PLACES - 1)) };
    const at = new Frame(viewNow(), box.width, box.height).at(left, top);
    if (walk) {
      const near = walk.numbers.nearest(at.x, at.y);
      return walk.holds(near) ? { point: near } : null;
    }
    const c = { x: Math.round(at.x), y: Math.round(at.y) };
    return spiral.holds(c) ? { cell: c } : null;
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    travelled.current = 0;
    if (curve) setHovered(under(e));
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const before = pointers.current.get(e.pointerId);
    if (!before || curve) {
      if (before || e.pointerType === 'mouse') setHovered(under(e));
      return;
    }
    const here = { x: e.clientX, y: e.clientY };
    const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)?.[1];
    pointers.current.set(e.pointerId, here);
    travelled.current += Math.hypot(here.x - before.x, here.y - before.y);
    const box = e.currentTarget.getBoundingClientRect();
    if (other) {
      const spread = Math.hypot(before.x - other.x, before.y - other.y);
      if (spread > 0) zoom(Math.hypot(here.x - other.x, here.y - other.y) / spread, (here.x + other.x) / 2 - box.left, (here.y + other.y) / 2 - box.top);
    }
    const v = viewNow();
    const { unit } = new Frame(v, box.width, box.height);
    const share = other ? 2 : 1;
    v.x -= (here.x - before.x) / unit / share;
    v.y += (here.y - before.y) / unit / share;
    moved();
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const down = pointers.current.delete(e.pointerId);
    if (!down || curve || e.type !== 'pointerup' || travelled.current > 5) return;
    const at = under(e);
    // A second click on the same number lets it go.
    if (at?.cell) setCell((c) => (c && c.x === at.cell!.x && c.y === at.cell!.y ? null : at.cell!));
    else if (at?.point) setPoint((p) => (p && p[0] === at.point![0] && p[1] === at.point![1] ? null : at.point!));
    else (show === 'plane' ? setPoint : setCell)(null);
  };
  const resetView = () => {
    if (show === 'plane') planeView.current = null;
    else spiralView.current = { ...HOME };
    moved();
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const range = ENDS.findIndex((o) => o.value === end);
    const table: Record<string, () => void> = {
      ...(show === 'steps'
        ? {
            ArrowLeft: () => changeZeros((curve?.zeros ?? 0) - 1),
            ArrowRight: () => changeZeros((curve?.zeros ?? 0) + 1),
            ArrowUp: () => setEnd(ENDS[Math.min(range + 1, ENDS.length - 1)]!.value),
            ArrowDown: () => setEnd(ENDS[Math.max(range - 1, 0)]!.value),
          }
        : {
            ArrowLeft: () => step(-1, 0),
            ArrowRight: () => step(1, 0),
            ArrowUp: () => step(0, 1),
            ArrowDown: () => step(0, -1),
            '+': () => zoom(1.25),
            '=': () => zoom(1.25),
            '-': () => zoom(1 / 1.25),
            '0': resetView,
          }),
      ...(show === 'spiral' && { ',': () => changeStart(start - 1), '.': () => changeStart(start + 1), d: () => setDivisors((on) => !on), l: () => setLines((on) => !on) }),
      ...(show === 'plane' && { e: () => changeLattice(lattice === 'gauss' ? 'eisenstein' : 'gauss') }),
      ' ': playOrPause,
      r: again,
      v: () => changeShow(SHOWS[(SHOWS.findIndex((o) => o.value === show) + 1) % SHOWS.length]!.value),
    };
    const choices = show === 'spiral' ? STARTS.map((s) => () => changeStart(s.start)) : show === 'plane' ? JUMPS[lattice].map((j) => () => changeJump(j.value)) : ENDS.map((o) => () => setEnd(o.value));
    choices.forEach((act, i) => (table[String(i + 1)] = act));
    const action = table[event.key];
    if (action) {
      event.preventDefault();
      action();
    }
  };

  // ---- text ------------------------------------------------------------------------------------------
  const preset = STARTS.find((s) => s.start === start)?.id ?? null;
  const polynomial = line && polynomialOf(line.arm, start);
  const onBest = best.reduce((sum, t) => sum + t.primes, 0);
  const forBest = best.reduce((sum, t) => sum + t.expected, 0);
  const kinds = seenCell ? spiral.divisors[spiral.number(seenCell) - start]! : 0;
  const numbers = walk?.numbers;
  const shownPoint = seenPoint && numbers ? numbers.text(seenPoint) : '';
  const norm = seenPoint && numbers ? numbers.norm(seenPoint) : 0;
  const jumpsHere = seenPoint && walk ? walk.jumpsTo(seenPoint) : -2;
  const aboutPoint = norm === 0 ? 'zero' : norm === 1 ? 'a unit: it divides every number' : jumpsHere >= 0 ? `a prime, ${jumpsHere} ${jumpsHere === 1 ? 'jump' : 'jumps'} from the start` : jumpsHere === -1 ? 'a prime that the walk does not reach' : 'not a prime';
  const x = curve && place !== null ? curve.x[place]! : 0;
  // Right after a change the sample is still that of the walk before, which may have been longer.
  const taken = Math.min(now.jumps, walk?.steps ?? 0);
  const reached = walk ? walk.reachedWith[taken]! : 0;
  const jumpLabel = JUMPS[lattice].find((j) => j.value === jump)!.label;

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <Stage
          label={show === 'spiral' ? 'Primes on a spiral' : show === 'plane' ? 'Primes in the plane' : 'The staircase of the primes'}
          containerRef={stageRef}
          className={shared.plate}
          aspect="4 / 3"
          narrowAspect="1 / 1"
          snapshotName={show === 'spiral' ? 'prime-spiral' : show === 'plane' ? `${lattice}-primes` : 'prime-staircase'}
        >
          <canvas
            ref={canvasRef}
            className={`${shared.canvas} ${shared.crosshair}`}
            role="img"
            tabIndex={0}
            aria-label={
              show === 'spiral'
                ? `The whole numbers from ${whole(start)} on, wound up in a spiral. Primes are bright${lines && !divisors ? ', and the ten half diagonals with the most predicted primes are coloured' : ''}. The arrow keys go from number to number, plus and minus zoom.`
                : show === 'plane'
                  ? `The ${lattice === 'gauss' ? 'Gaussian' : 'Eisenstein'} primes around 0, and a walk over them with jumps of at most ${jumpLabel} that reaches ${whole(walk?.order.length ?? 0)} primes. The arrow keys go from number to number, plus and minus zoom.`
                  : `The number of primes up to x as a staircase, for x up to ${end}, and a curve built from ${now.zeros} zeros of the zeta function. The left and right arrow keys take a zero away or add one.`
            }
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={() => setHovered(null)}
            onKeyDown={onKeyDown}
          />
        </Stage>
      }
      transport={<Transport playing={playback.playing} onPlayPause={playOrPause} onStep={oneMore} onReset={again} speed={playback.speed} onSpeedChange={playback.setSpeed} subject={show === 'spiral' ? 'spiral' : show === 'plane' ? 'walk' : 'waves'} />}
      hud={
        show === 'spiral'
          ? seenCell
            ? [
                { label: kinds === 2 ? 'Prime' : 'Number', value: whole(spiral.number(seenCell)) },
                ...(line
                  ? [
                      { label: 'Primes on its line', value: whole(line.primes) },
                      { label: 'Predicted', value: line.expected.toFixed(1) },
                    ]
                  : []),
              ]
            : [
                { label: `Primes from ${whole(start)}`, value: whole(spiral.primes) },
                { label: 'On the ten best lines', value: whole(onBest) },
                { label: 'Predicted', value: whole(Math.round(forBest)) },
              ]
          : show === 'plane'
            ? [
                { label: 'Jumps', value: whole(taken) },
                { label: 'Primes reached', value: whole(reached) },
                seenPoint ? { label: 'Number', value: shownPoint } : { label: 'Distance in the end', value: walk?.distance.toFixed(2) ?? '' },
              ]
            : place !== null
              ? [
                  { label: 'x', value: x.toFixed(1) },
                  { label: 'Primes up to x', value: String(curve?.countAt(x) ?? '') },
                  { label: 'Rebuilt', value: now.rebuilt.toFixed(2) },
                ]
              : [
                  { label: 'Zeros', value: String(now.zeros) },
                  { label: 'Off on average', value: now.miss.toFixed(3) },
                  { label: 'Last zero', value: now.zeros ? `0.5 + ${zeros.at(now.zeros - 1).toFixed(2)}i` : 'none yet' },
                ]
      }
      formulas={
        show === 'spiral' ? (
          <Formula tex={polynomial ? texOf(polynomial) : String.raw`C = 2 \prod_{p > 2} \left( 1 - \frac{\chi(p)}{p - 1} \right)`} />
        ) : show === 'plane' ? (
          <Formula tex={lattice === 'gauss' ? String.raw`|a + b\,i|^2 = a^2 + b^2` : String.raw`|a + b\,\omega|^2 = a^2 - a b + b^2, \quad \omega^3 = 1`} />
        ) : (
          <Formula tex={String.raw`\pi(x) = \sum_{n} \frac{\mu(n)}{n}\, J(x^{1/n}), \quad J(x) = \mathrm{li}(x) - \sum_{\rho} \mathrm{li}(x^{\rho}) - \dots`} />
        )
      }
      legend={
        <Legend
          items={
            show === 'spiral'
              ? [
                  { label: 'primes', color: css(PRIME_COLOUR), shape: 'square' },
                  ...(divisors
                    ? [
                        { label: 'few divisors', color: css(ramp(0.1)), shape: 'square' as const },
                        { label: 'many divisors', color: css(ramp(0.9)), shape: 'square' as const },
                      ]
                    : lines
                      ? [{ label: 'on the best lines', color: css(armColour(0, BEST)), shape: 'square' as const }]
                      : []),
                ]
              : show === 'plane'
                ? [
                    { label: 'reached first', color: css(ramp(0)), shape: 'square' },
                    { label: 'reached last', color: css(ramp(1)), shape: 'square' },
                    { label: 'out of reach', color: css(UNREACHED), shape: 'square' },
                  ]
                : [
                    { label: 'primes up to x', color: 'var(--color-fg)' },
                    { label: 'without waves', color: 'var(--color-fg-muted)' },
                    { label: 'rebuilt from the zeros', color: `var(${COLOURS.curve})` },
                    { label: 'the last wave', color: `var(${COLOURS.wave})` },
                  ]
          }
        />
      }
      controls={
        <>
          <div className={shared.switcher}>
            <Segmented label="View" hideLabel value={show} options={SHOWS} onChange={changeShow} />
          </div>
          {show === 'spiral' && (
            <>
              <Presets items={STARTS} value={preset} onChange={(id: StartId) => changeStart(STARTS.find((s) => s.id === id)!.start)} label="Start with" />
              <PanelSection title="Spiral">
                <Slider label="First number" value={start} onChange={changeStart} min={1} max={1_000_000} step={1} decimals={0} log />
                <Toggle label="Mark the best lines" checked={lines} onChange={setLines} disabled={divisors} />
                <Toggle label="Colour by divisors" checked={divisors} onChange={setDivisors} />
              </PanelSection>
              <PanelSection title="Best lines">
                <ul className={styles.lines}>
                  {best.slice(0, 5).map((t) => {
                    const f = polynomialOf(t.arm, start);
                    return (
                      <li key={`${nameOf(f)} ${f.odd}`}>
                        <button type="button" className={styles.line} aria-pressed={!!line && sameArm(line.arm, t.arm)} onClick={() => chooseLine(t.arm)}>
                          <span>
                            {nameOf(f)}, {f.odd ? 'odd' : 'even'} j
                          </span>
                          <span>
                            {t.primes} of {t.numbers}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <Cloud arms={arms} seen={line} />
              </PanelSection>
            </>
          )}
          {show === 'plane' && (
            <PanelSection title="Walk">
              <Segmented label="Primes" value={lattice} options={LATTICES} onChange={changeLattice} />
              <Segmented key={lattice} label="Longest jump" value={jump} options={JUMPS[lattice]} onChange={changeJump} />
              <p className={shared.note}>The walk starts at the primes next to 0. It ends where no other prime is close enough.</p>
            </PanelSection>
          )}
          {show === 'steps' && (
            <PanelSection title="Waves">
              <Slider label="Zeros" value={now.zeros} onChange={changeZeros} min={0} max={MOST_ZEROS} step={1} decimals={0} />
              <Segmented label="Primes up to" value={end} options={ENDS} onChange={setEnd} />
              <p className={shared.note}>Every zero adds one wave. The higher the zero, the faster its wave and the sharper the steps.</p>
            </PanelSection>
          )}
        </>
      }
      readouts={
        show === 'spiral' ? (
          line && seenCell && polynomial ? (
            <Readouts label="The line through this number">
              <Readout label={whole(spiral.number(seenCell))} value={kinds === 2 ? 'prime' : `${kinds} divisors`} />
              <Readout label="Polynomial" value={nameOf(polynomial)} note={`for ${polynomial.odd ? 'odd' : 'even'} j`} />
              <Readout label="Primes on it" value={`${line.primes} of ${line.numbers}`} />
              <Readout label="Predicted" value={line.expected.toFixed(1)} note={line.luck > 0 ? `${line.luck.toFixed(1)} times as many as elsewhere` : allEven(polynomial) ? 'all of its numbers are even' : 'the polynomial is a product'} />
              <Readout label="Elsewhere" value={line.usual.toFixed(1)} note="among as many numbers of this size" />
            </Readouts>
          ) : (
            <Readouts label="The spiral">
              <Readout label="Numbers" value={whole(spiral.divisors.length)} />
              <Readout label="Primes" value={whole(spiral.primes)} note={`one in ${(spiral.divisors.length / spiral.primes).toFixed(1)}`} />
            </Readouts>
          )
        ) : show === 'plane' && walk && numbers ? (
          <Readouts label="The walk">
            {seenPoint && <LongReadout label={shownPoint} value={norm > 1 && jumpsHere < -1 ? numbers.factorsText(numbers.factors(seenPoint)) : aboutPoint} />}
            <Readout label="Farthest prime" value={numbers.text(walk.farthest)} />
            <Readout label="Distance" value={walk.distance} decimals={2} />
            <Readout label="Reached in the end" value={whole(walk.order.length)} note={`of ${whole(walk.primes)} primes within ${whole(walk.reach)}`} />
          </Readouts>
        ) : curve ? (
          <Readouts label="The curve">
            <Readout label="Off without waves" value={(curve.smooth.reduce((sum, v, i) => sum + Math.abs(v - curve.countAt(curve.x[i]!)), 0) / PLACES).toFixed(3)} />
            <Readout label="Off now" value={now.miss.toFixed(3)} note="on average, in steps" />
          </Readouts>
        ) : null
      }
      model={
        <p className={shared.formulaCaption}>
          {show === 'spiral'
            ? 'Along half a diagonal the numbers are values of a polynomial. χ(p) says whether its discriminant is a square modulo p: if not, p never divides a value, and there is more room for primes. C is how many times as many are expected.'
            : show === 'plane'
              ? 'A prime of the line falls apart in the plane if it is the square of a distance there. All others stay prime. Whether some length of jump leads arbitrarily far is not known.'
              : 'The sum runs over the zeros ρ = ½ + iγ of the zeta function. Each adds a wave that goes up and down with γ ln x. That all zeros have the real part ½ is the Riemann hypothesis.'}
        </p>
      }
      about="Primes follow no simple rule, yet they are not without order. On a spiral they prefer the diagonals whose polynomials avoid small factors. In the plane they form a star with moats around it. Their count is a smooth curve plus one wave for every zero of the zeta function."
      keys={[
        { keys: ['←', '→', '↑', '↓'], action: 'From number to number; on the staircase: zeros and range' },
        { keys: ['1', '5'], action: 'Known starts, lengths of a jump, ranges' },
        { keys: [',', '.'], action: 'Start the spiral one lower or higher' },
        { keys: ['+', '−', '0'], action: 'Zoom, and back' },
        { keys: ['L', 'D'], action: 'Mark the best lines, colour by divisors' },
        { keys: 'E', action: 'Gaussian or Eisenstein primes' },
        { keys: 'V', action: 'Next view' },
        { keys: 'Space', action: 'Play or pause' },
        { keys: 'R', action: 'From the start' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

function betterLine(spiral: Spiral, cell: Cell): Tally {
  const [up, down] = [spiral.tally(armThrough(cell, true), small()), spiral.tally(armThrough(cell, false), small())];
  return up.luck >= down.luck ? up : down;
}

/** Every half diagonal as a dot: predicted primes to the right, counted ones upwards. */
function Cloud({ arms, seen }: { arms: readonly Tally[]; seen: Tally | null }) {
  const width = 260;
  const height = 150;
  const most = 10 * Math.ceil(Math.max(...arms.map((t) => Math.max(t.expected, t.primes))) / 10);
  const x = (v: number) => 24 + (v / most) * (width - 30);
  const y = (v: number) => height - 20 - (v / most) * (height - 28);
  const known = seen && arms.some((t) => sameArm(t.arm, seen.arm));
  return (
    <figure className={shared.chartBlock}>
      <figcaption className={shared.chartTitle}>Every line as a dot: predicted primes to the right, counted ones upwards</figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Scatter chart of ${arms.length} half diagonals. The counted primes lie close to the predicted ones, from none to about ${most}.`}>
        <line x1={x(0)} x2={x(most)} y1={y(0)} y2={y(0)} stroke="var(--color-border-strong)" />
        <line x1={x(0)} x2={x(0)} y1={y(0)} y2={y(most)} stroke="var(--color-border-strong)" />
        <line x1={x(0)} x2={x(most)} y1={y(0)} y2={y(most)} stroke="var(--color-fg-muted)" strokeDasharray="4 4" />
        <path d={arms.map((t) => `M${x(t.expected).toFixed(1)} ${y(t.primes).toFixed(1)}h0`).join('')} stroke="var(--domain-1)" strokeOpacity="0.6" strokeWidth="3" strokeLinecap="round" />
        {known && <circle cx={x(seen.expected)} cy={y(seen.primes)} r="5" fill="var(--domain-2)" stroke="var(--color-surface)" />}
        <text x={x(0)} y={height - 5} fontSize="12" textAnchor="middle" fill="var(--color-fg-muted)">
          0
        </text>
        <text x={x(most)} y={height - 5} fontSize="12" textAnchor="end" fill="var(--color-fg-muted)">
          {most}
        </text>
        <text x={x(0) - 5} y={y(most) + 8} fontSize="12" textAnchor="end" fill="var(--color-fg-muted)">
          {most}
        </text>
      </svg>
    </figure>
  );
}

// ---- static picture shown before the explorer loads (rendered on the server) --------------------

/** The spiral that starts with 41, with the two halves of Euler's diagonal. */
export function Fallback() {
  const rings = 30;
  const paths = spiralPaths(new Spiral(41, rings), [
    { rising: true, right: true, shift: 0 },
    { rising: true, right: false, shift: 0 },
  ]);
  return (
    <svg className={shared.fallbackSvg} viewBox="-40 -30 80 60" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Whole numbers in a spiral around 41 with the primes marked; one diagonal through the middle is almost entirely prime">
      <g fill="none" strokeWidth="0.86" transform="translate(-0.5 0)">
        <path d={paths.all} stroke="var(--stage-ink-muted)" />
        <path d={paths.bright} stroke="var(--domain-2)" />
      </g>
    </svg>
  );
}
