/**
 * L-systems explorer: a gallery of plants and curves that grow from rewriting rules, or your own rules, drawn by a
 * turtle in the plane or in space. The mathematics is that of Math_Chaos/L_Systems.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Button,
  ButtonRow,
  ExplorerFrame,
  Formula,
  Legend,
  PanelSection,
  Presets,
  Readout,
  Readouts,
  Slider,
  Stage,
  Toggle,
  Transport,
  useAnimationLoop,
  useHiDPICanvas,
  usePlayback,
  useShareState,
  useThemeColors,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import shared from '../_dynamics/shared.module.css';
import { TextField } from '../_shared/TextField';
import { GALLERY, type SystemId } from './gallery';
import styles from './l-systems.module.css';
import { draw, Growth, isRandom, mostSteps, parseSystem, usesAngle, wordAfter, wordText, type System } from './lsystem';
import { HOME, paint, PALETTES, paths, shapes, svgFile, type Palette, type View } from './scene';

export const meta: ExplorerMeta = {
  title: 'L-systems explorer',
  summary: 'Let a few rewriting rules grow plants and curves, change the rules, and watch the turtle draw.',
  aspect: '4 / 3',
};

const START: SystemId = 'tree';
/** Seconds that the turtle takes for a drawing. */
const DRAWING_TIME = 6;
/** Radians per second. */
const TURNING = 0.3;
/** The playback bar covers this much of the bottom of the stage, in pixels. */
const BAR = 60;
const roomOf = (height: number) => Math.max(height - BAR, 0.7 * height);
const WORD_SHOWN = 400;
const MOST_SHARED = 380;

const entryOf = (id: SystemId) => GALLERY.find((e) => e.id === id)!;
/** The rules as the text field shows them: the angle and the steps have sliders. */
const rulesOf = (text: string) => text.replace(/^\s*(angle|steps)\s*=.*(\n|$)/gm, '').trimEnd();
const COLOURS = { bg: '--stage-bg' } as const;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const whole = (n: number) => n.toLocaleString('en-GB');
const short = (x: number) => String(Number(x.toPrecision(4)));

const SIGNS: readonly (readonly [string, string])[] = [
  ['F G', 'a line'],
  ['f', 'a step without a line'],
  ['+ −', 'turn left, right'],
  ['& ^', 'turn down, up'],
  ['\\ /', 'roll left, right'],
  ['|', 'turn round'],
  ['[ ]', 'start and end a branch'],
  ['! *', 'thinner lines, shorter steps'],
  ['@ %', 'a leaf, a blossom'],
  ['F(2) +(30)', 'with a number of their own'],
];

export default function LSystemsExplorer(_props: ExplorerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, metrics, metricsRef, get2d } = useHiDPICanvas();
  const theme = useThemeColors(COLOURS);
  const playback = usePlayback({ autoplay: true });
  const { setPlaying, playingRef, speedRef } = playback;
  const [animated] = useState(playback.playing);

  const [preset, setPreset] = useState<SystemId | null>(START);
  const [text, setText] = useState(() => rulesOf(entryOf(START).text));
  const [mistake, setMistake] = useState<string | null>(null);
  const [rules, setRules] = useState<System>(() => parseSystem(entryOf(START).text));
  const [angle, setAngle] = useState(rules.angle);
  const [wanted, setWanted] = useState(rules.steps);
  const [seed, setSeed] = useState(1);
  const [turning, setTurning] = useState(true);

  const system = useMemo(() => ({ ...rules, angle }), [rules, angle]);
  const growth = useMemo(() => new Growth(system), [system]);
  const most = useMemo(() => mostSteps(system, growth), [system, growth]);
  const steps = Math.min(wanted, most);
  const drawing = useMemo(() => draw(system, steps, seed), [system, steps, seed]);
  const word = useMemo(() => wordAfter(system, steps, seed, WORD_SHOWN + 1), [system, steps, seed]);
  const { flat } = drawing;
  const random = isRandom(system);
  const turns = turning && !flat;

  // ---- links -----------------------------------------------------------------------------------------
  const view = useRef<View>({ ...HOME });
  const moved = useRef(false);
  const compact = text.replace(/#.*/g, '').split('\n').map((l) => l.trim()).filter(Boolean).join(';');
  const tooLong = compact.length > MOST_SHARED;
  useShareState('rules', () => (preset === null && mistake === null && !tooLong ? compact : null), (shown) => changeRules(shown.replace(/;/g, '\n')), 1);
  useShareState('plant', () => (seed === 1 ? null : String(seed)), (value) => /^\d{1,6}$/.test(value) && setSeed(Number(value)));
  useShareState(
    'view',
    () => (moved.current ? [view.current.yaw, view.current.pitch, view.current.zoom, view.current.x, view.current.y].map((x) => Number(x.toFixed(3))).join('_') : null),
    (value) => {
      const [yaw, pitch, zoom, x, y, ...more] = value.split('_').map((v) => (/^-?\d+(\.\d+)?$/.test(v) ? Number(v) : NaN));
      if (more.length || ![yaw, pitch, zoom, x, y].every(Number.isFinite)) return;
      view.current = { yaw: yaw!, pitch: clamp(pitch!, -1.57, 1.57), zoom: clamp(zoom!, 0.2, 200), x: clamp(x!, -200, 200), y: clamp(y!, -200, 200) };
      moved.current = true;
      redraw();
    },
  );

  // ---- picture ---------------------------------------------------------------------------------------
  const palette = useMemo<Palette>(() => {
    const { r, g, b } = theme.colors.bg;
    return { ...PALETTES[theme.scheme], paper: [r, g, b] };
  }, [theme]);
  /** How much of the drawing is there, 0 to 1. */
  const share = useRef(animated ? 0 : 1);
  /** The next drawing starts from nothing instead of being there at once. */
  const fresh = useRef(animated);
  /** Parts that are on the canvas already; in the plane, the turtle only adds to them. */
  const there = useRef(0);
  const render = useCallback(() => {
    const ctx = get2d();
    const { width, height } = metricsRef.current;
    if (!ctx || !theme.ready || width === 0) return;
    const count = Math.ceil(share.current * drawing.parts.length);
    const goesOn = drawing.flat && there.current > 0 && there.current <= count;
    const from = goesOn ? there.current : 0;
    if (!goesOn) ctx.clearRect(0, 0, width, height);
    if (count > from) paint(ctx, shapes(system, drawing, view.current, width, roomOf(height), palette, from, count));
    there.current = count;
  }, [get2d, metricsRef, theme, drawing, system, palette]);
  const latest = useRef(render);
  latest.current = render;
  /** Draws everything again. */
  const redraw = useCallback(() => {
    there.current = 0;
    latest.current();
  }, []);
  useEffect(() => {
    share.current = fresh.current && playingRef.current ? 0 : 1;
    fresh.current = false;
  }, [drawing, playingRef]);
  useEffect(redraw, [redraw, render, metrics]);

  const dragging = useRef(false);
  useAnimationLoop(
    ({ dt }) => {
      const passed = dt * speedRef.current;
      const complete = share.current >= 1;
      if (complete && !turns) return setPlaying(false);
      share.current = Math.min(1, share.current + passed / DRAWING_TIME);
      if (turns && !dragging.current) view.current.yaw = (view.current.yaw + TURNING * passed) % (2 * Math.PI);
      // The last time in one go: lines that were added piece by piece have visible joints.
      if (share.current >= 1) there.current = 0;
      render();
    },
    { running: playback.playing, target: stageRef },
  );

  // ---- changes ---------------------------------------------------------------------------------------
  const goHome = () => {
    view.current = { ...HOME };
    moved.current = false;
  };
  const choose = (id: SystemId) => {
    const next = parseSystem(entryOf(id).text);
    setPreset(id);
    setText(rulesOf(entryOf(id).text));
    setMistake(null);
    setRules(next);
    setAngle(next.angle);
    setWanted(next.steps);
    goHome();
    fresh.current = animated;
    if (animated) setPlaying(true);
  };
  const changeRules = (next: string) => {
    setText(next);
    setPreset(null);
    try {
      const parsed = parseSystem(next);
      setRules(parsed);
      setMistake(null);
      if (/^\s*angle\s*=/m.test(next)) setAngle(parsed.angle);
      if (/^\s*steps\s*=/m.test(next)) setWanted(parsed.steps);
    } catch (e) {
      setMistake((e as Error).message);
    }
  };
  const changeSteps = (n: number) => setWanted(clamp(Math.round(n), 0, most));
  const changeAngle = (a: number) => setAngle(clamp(Math.round(a * 2) / 2, 0, 180));
  const another = () => {
    fresh.current = animated;
    if (animated) setPlaying(true);
    setSeed((n) => n + 1);
  };
  const again = () => {
    share.current = 0;
    redraw();
    setPlaying(true);
  };
  const playOrPause = () => {
    if (!playback.playing && share.current >= 1 && !turns) {
      share.current = 0;
      there.current = 0;
    }
    setPlaying(!playback.playing);
  };
  const oneMore = () => {
    const count = drawing.parts.length;
    const now = Math.ceil(share.current * count);
    share.current = count ? (now >= count ? 1 : now + 1) / count : 1;
    render();
  };
  const next = (d: 1 | -1) => choose(GALLERY[(GALLERY.findIndex((e) => e.id === preset) + d + GALLERY.length) % GALLERY.length]!.id);

  const save = () => {
    const { width, height } = metricsRef.current;
    const file = svgFile(shapes(system, drawing, view.current, width, height, palette), width, height, palette.paper);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([file], { type: 'image/svg+xml' }));
    link.download = `${preset ?? 'l-system'}.svg`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  // ---- pointer, wheel and keys -----------------------------------------------------------------------
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const change = useCallback(
    (update: (v: View) => void) => {
      update(view.current);
      moved.current = true;
      redraw();
    },
    [redraw],
  );
  /** Zoom around a place on the canvas, which stays where it is. */
  const zoom = useCallback(
    (factor: number, x?: number, y?: number) =>
      change((v) => {
        const { width } = metricsRef.current;
        const height = roomOf(metricsRef.current.height);
        const px = x === undefined || !height ? 0 : (x - width / 2) / height;
        const py = y === undefined || !height ? 0 : (y - height / 2) / height;
        const goal = clamp(v.zoom * factor, 0.2, 200);
        const k = goal / v.zoom;
        v.zoom = goal;
        v.x = px - k * (px - v.x);
        v.y = py - k * (py - v.y);
      }),
    [change, metricsRef],
  );
  const turnOrMove = (dx: number, dy: number, move = flat) =>
    change((v) => {
      const height = roomOf(metricsRef.current.height) || 1;
      if (move) {
        v.x += dx / height;
        v.y += dy / height;
      } else {
        v.yaw += 0.008 * dx;
        v.pitch = clamp(v.pitch + 0.008 * dy, -1.57, 1.57);
      }
    });
  useEffect(() => {
    // A native, non-passive listener: React's onWheel cannot stop the page from scrolling.
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = canvas.getBoundingClientRect();
      const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      zoom(Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - box.left, e.clientY - box.top);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [canvasRef, zoom]);
  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragging.current = true;
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const before = pointers.current.get(e.pointerId);
    if (!before) return;
    const now = { x: e.clientX, y: e.clientY };
    const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)?.[1];
    pointers.current.set(e.pointerId, now);
    if (!other) return turnOrMove(now.x - before.x, now.y - before.y, flat || e.shiftKey);
    const box = e.currentTarget.getBoundingClientRect();
    const spread = Math.hypot(before.x - other.x, before.y - other.y);
    if (spread > 0) zoom(Math.hypot(now.x - other.x, now.y - other.y) / spread, (now.x + other.x) / 2 - box.left, (now.y + other.y) / 2 - box.top);
    turnOrMove((now.x - before.x) / 2, (now.y - before.y) / 2, true);
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    pointers.current.delete(e.pointerId);
    dragging.current = pointers.current.size > 0;
  };
  const resetView = () => {
    goHome();
    redraw();
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const table: Record<string, () => void> = {
      ArrowLeft: () => turnOrMove(-20, 0),
      ArrowRight: () => turnOrMove(20, 0),
      ArrowUp: () => turnOrMove(0, -20),
      ArrowDown: () => turnOrMove(0, 20),
      '+': () => zoom(1.25),
      '=': () => zoom(1.25),
      '-': () => zoom(1 / 1.25),
      '0': resetView,
      '.': () => changeSteps(steps + 1),
      ',': () => changeSteps(steps - 1),
      ']': () => changeAngle(angle + 1),
      '[': () => changeAngle(angle - 1),
      n: () => next(1),
      p: () => next(-1),
      r: random ? another : again,
      ' ': playOrPause,
      ...(!flat && { t: () => setTurning((on) => !on) }),
    };
    const action = table[event.key];
    if (action) {
      event.preventDefault();
      action();
    }
  };

  // ---- text ------------------------------------------------------------------------------------------
  const { rate, degree, scale, dimension } = growth;
  const entry = preset === null ? null : entryOf(preset);
  const grows = scale !== null && scale > 1 + 1e-6;
  const has = (kind: string) => drawing.parts.some((p) => p.kind === kind);
  const shownWord = wordText(word.slice(0, WORD_SHOWN));
  const tex =
    dimension !== null
      ? String.raw`D = \frac{\log ${short(rate)}}{\log ${short(scale!)}} \approx ${dimension.toFixed(3)}`
      : degree !== null
        ? degree > 0
          ? String.raw`N(n) \sim n^{${degree}}`
          : String.raw`N(n) = \text{constant}`
        : String.raw`N(n) \sim ${short(rate)}^{\,n}`;

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <Stage label={entry ? entry.name : 'Your own L-system'} containerRef={stageRef} aspect="4 / 3" narrowAspect="1 / 1" snapshotName={preset ?? 'l-system'}>
          <canvas
            ref={canvasRef}
            className={`${shared.canvas} ${shared.grab}`}
            role="img"
            tabIndex={0}
            aria-label={`${entry ? `${entry.name}. ${entry.hint}` : 'A drawing from your own rules.'} ${whole(drawing.lines)} lines after ${steps} steps. The arrow keys ${flat ? 'move' : 'turn'} it, plus and minus zoom, comma and full stop change the steps.`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
          />
        </Stage>
      }
      transport={<Transport playing={playback.playing} onPlayPause={playOrPause} onStep={oneMore} onReset={again} speed={playback.speed} onSpeedChange={playback.setSpeed} subject="drawing" />}
      hud={[
        { label: 'Steps', value: String(steps) },
        { label: 'Symbols', value: whole(drawing.symbols) },
        { label: 'Lines', value: whole(drawing.lines) },
      ]}
      formulas={<Formula tex={tex} />}
      legend={
        <Legend
          items={
            system.plant
              ? [
                  { label: 'stems', color: `rgb(${palette.stem[0].join(' ')})` },
                  ...(has('leaf') ? [{ label: 'leaves', color: `rgb(${palette.leaf[1].join(' ')})`, shape: 'square' as const }] : []),
                  ...(has('petal') ? [{ label: 'blossoms', color: `rgb(${palette.petal[0].join(' ')})`, shape: 'square' as const }] : []),
                ]
              : [
                  { label: 'where the turtle starts', color: `rgb(${palette.way[0]!.join(' ')})` },
                  { label: 'halfway', color: `rgb(${palette.way[2]!.join(' ')})` },
                  { label: 'where it ends', color: `rgb(${palette.way[4]!.join(' ')})` },
                ]
          }
        />
      }
      controls={
        <>
          <Presets items={GALLERY} value={preset} onChange={choose} label="Gallery" />
          {preset === null && <p className={shared.presetNote}>Your own rules.{tooLong && ' They are too long for a link.'}</p>}
          <PanelSection title="Growth">
            <Slider label="Steps" tex="n" value={steps} onChange={changeSteps} min={0} max={Math.max(1, most)} step={1} decimals={0} />
            {usesAngle(system) && <Slider label="Angle" value={angle} onChange={changeAngle} min={0} max={180} step={0.5} decimals={1} unit="°" />}
            {random && (
              <>
                <ButtonRow>
                  <Button size="sm" icon="shuffle" onClick={another}>
                    Another plant
                  </Button>
                </ButtonRow>
                <p className={shared.note}>
                  Plant {seed}. The program draws the same one with <code>--seed {seed}</code>.
                </p>
              </>
            )}
            {!flat && <Toggle label="Turn slowly" checked={turning} onChange={setTurning} />}
          </PanelSection>
          <PanelSection title="Rules">
            <TextField label="In every step, each letter becomes the word next to it" name="rules" rows={clamp(text.split('\n').length + 1, 4, 12)} value={text} onChange={changeRules} error={mistake} />
            <dl className={styles.signs}>
              {SIGNS.map(([sign, meaning]) => (
                <div key={sign} style={{ display: 'contents' }}>
                  <dt>{sign}</dt>
                  <dd>{meaning}</dd>
                </div>
              ))}
            </dl>
          </PanelSection>
          <PanelSection title="The word" defaultOpen={false} summary={`${whole(drawing.symbols)} symbols`}>
            <p className={styles.word} tabIndex={0} role="region" aria-label={`The word after ${steps} steps`}>
              {shownWord || 'empty'}
              {word.length > WORD_SHOWN && ' …'}
            </p>
          </PanelSection>
          <PanelSection title="Picture" defaultOpen={false}>
            <ButtonRow>
              <Button size="sm" icon="zoom-in" label="Zoom in" onClick={() => zoom(1.25)} />
              <Button size="sm" icon="zoom-out" label="Zoom out" onClick={() => zoom(1 / 1.25)} />
              <Button size="sm" icon="reset" label="Reset the view" onClick={resetView} />
              <Button size="sm" onClick={save}>
                Save as SVG
              </Button>
            </ButtonRow>
          </PanelSection>
        </>
      }
      readouts={
        <Readouts label="Growth in the long run">
          {degree === null ? <Readout label="Lines, every step" value={`× ${short(rate)}`} note={random ? 'on average' : undefined} /> : <Readout label="Lines grow like" value={degree > 0 ? `n^${degree}` : 'constant'} note="n: number of steps" />}
          {grows && <Readout label="Size, every step" value={`× ${short(scale)}`} />}
          {dimension !== null && <Readout label="Dimension" value={dimension} decimals={4} note={dimension > (flat ? 2 : 3) + 1e-9 ? 'more than there is room for: the lines cover each other' : undefined} />}
        </Readouts>
      }
      model={
        <p className={shared.formulaCaption}>
          {dimension !== null
            ? `In the long run every step makes ${short(rate)} times as many lines and a drawing ${short(scale!)} times as large. The dimension compares the two.`
            : degree !== null
              ? 'N(n) is the number of lines after n steps. Old shoots go on growing, but no new kind of branching starts, so it grows like a power of n.'
              : `N(n) is the number of lines after n steps${random ? ', on average over all the plants that chance can make' : ''}.`}
        </p>
      }
      about="An L-system rewrites every letter of a word at the same time, again and again. A turtle then walks along the word: some letters draw a line, others turn it, and square brackets hold a branch. Aristid Lindenmayer described the growth of algae this way in 1968. The numbers of lines are not counted from the drawing but computed from the rules."
      keys={[
        { keys: ['←', '→', '↑', '↓'], action: 'Turn the plant, or move the curve' },
        { keys: 'Pointer', action: 'Drag to turn or move, scroll or pinch to zoom' },
        { keys: ['+', '−', '0'], action: 'Zoom, reset the view' },
        { keys: [',', '.'], action: 'Fewer or more steps' },
        { keys: ['[', ']'], action: 'Smaller or larger angle' },
        { keys: ['N', 'P'], action: 'Next or previous system' },
        { keys: 'Space', action: 'Play or pause' },
        { keys: 'R', action: 'Another plant, or draw again' },
        { keys: 'T', action: 'Turn slowly' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

// ---- static picture shown before the explorer loads (rendered on the server) --------------------

/** A wild plant after four steps. */
export function Fallback() {
  const system = parseSystem(entryOf('wild').text);
  const all = paths(shapes(system, draw(system, 4, 2), HOME, 400, 300, { ...PALETTES.light, paper: [255, 255, 255] }), 1);
  return (
    <svg className={shared.fallbackSvg} viewBox="0 0 400 300" preserveAspectRatio="xMidYMid meet" role="img" aria-label="A plant with branches and leaves that grew from four rules in four steps." strokeLinecap="round" strokeLinejoin="round">
      {all.map((p, i) => (
        <path key={i} d={p.d} fill={p.width > 0 ? 'none' : p.colour} stroke={p.width > 0 ? p.colour : undefined} strokeWidth={p.width > 0 ? p.width.toFixed(1) : undefined} />
      ))}
    </svg>
  );
}
