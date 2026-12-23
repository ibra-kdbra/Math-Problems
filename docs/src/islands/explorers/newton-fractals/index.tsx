/**
 * Newton fractal explorer: which root Newton's method finds from every start, with roots and poles to drag; the
 * function itself in colours; and the map of all cubics, on which the ones that trap the method form Mandelbrot sets.
 * The mathematics is that of Math_Chaos/Newton_Fractals.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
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
  Transport,
  useAnimationLoop,
  useHiDPICanvas,
  usePlayback,
  useReducedMotion,
  useSampler,
  useShareState,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import { ShareContext } from '../../kit/share';
import { Segmented } from '../_dynamics/Segmented';
import shared from '../_dynamics/shared.module.css';
import { AdaptiveScale, backingSize } from '../_gl/gl';
import { NoWebGL } from '../_gl/NoWebGL';
import { viewToText, type View } from '../_mandelbrot/mandelbrot';
import {
  angleColour,
  basinColour,
  BOUND,
  complexText,
  cubic,
  cycles,
  distance,
  fit,
  follow,
  functionTex,
  halfLight,
  infinityAttracts,
  MAP_HOME,
  middle,
  MOST_POINTS,
  NOWHERE,
  path,
  PLACES,
  placeOf,
  PLAIN,
  pointsFromText,
  pointsToText,
  PRESETS,
  rgb,
  ROOT_COLOURS,
  shares,
  size,
  value,
  within,
  type Complex,
  type Func,
  type Method,
  type PlaceId,
  type PresetId,
  type Rule,
} from './newton';
import { NewtonGL, type Show } from './NewtonGL';
import { drawOverlay, drawPlace } from './scene';
import { usePlane } from './usePlane';

export const meta: ExplorerMeta = {
  title: 'Newton fractal explorer',
  summary: 'Drag the roots of a function and see which one Newton’s method finds from every start, or pick a cubic from the map of them all.',
  aspect: '4 / 3',
};

const OPENING = PRESETS[0]!;
const SPEEDS = [0.25, 0.5, 1, 2] as const;
/** Smallest and largest radius of the views: the shader computes with 24-bit numbers. */
const PLANE_RANGE = [2e-4, 20] as const;
const MAP_RANGE = [5e-4, BOUND] as const;
/** The function whose places the map shows, as text. */
const ANY_CUBIC = String.raw`f(z) = (z + 1)(z - 1)(z - c)`;

type Kind = 'roots' | 'poles';
interface Facts {
  parts: number[];
  steps: number;
  cycles: Complex[][];
}

const near = (a: View, b: View) => Math.hypot(a.cx - b.cx, a.cy - b.cy) < 1e-3 * b.r && Math.abs(a.r / b.r - 1) < 1e-3;
const homeOf = (func: Func, preset: PresetId | null): View => PRESETS.find((p) => p.id === preset)?.view ?? fit(func);
const digitsAt = (view: View) => Math.min(7, Math.max(2, Math.ceil(-Math.log10(view.r)) + 2));
const magnitude = (x: number) => (x !== 0 && (x < 0.001 || x >= 10_000) ? x.toExponential(1) : x.toFixed(3));

export default function NewtonFractals(_props: ExplorerProps) {
  const [show, setShow] = useState<Show>('basins');
  const [preset, setPreset] = useState<PresetId | null>(OPENING.id);
  const [func, setFunc] = useState<Func>(OPENING.func);
  const [selected, setSelected] = useState(0);
  const [rule, setRule] = useState<Rule>('newton');
  const [factor, setFactor] = useState(1);
  const [limit, setLimit] = useState(60);
  const [from, setFrom] = useState<Complex | null>(OPENING.from ?? null);
  const [place, setPlace] = useState<PlaceId | null>('whole');
  const [mapLimit, setMapLimit] = useState(200);
  const [hover, setHover] = useState<Complex | null>(null);
  const [facts, setFacts] = useState<Facts | null>(null);
  const [failed, setFailed] = useState(false);

  const playback = usePlayback();
  const reduced = useReducedMotion();
  const { ref: canvasRef, metrics, metricsRef, get2d } = useHiDPICanvas();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const cubics = show === 'cubics';
  const method = useMemo<Method>(() => ({ rule, factor }), [rule, factor]);

  // ---- the function ----------------------------------------------------------------------------------
  const change = (next: Func) => {
    setFunc(next);
    setPreset(null);
  };
  const move = (index: number, to: Complex) => {
    const put = (points: readonly Complex[], start: number) => points.map((p, k) => (start + k === index ? within(to) : p));
    change({ roots: put(func.roots, 0), poles: put(func.poles, func.roots.length) });
  };
  const count = func.roots.length + func.poles.length;
  const insert = (kind: Kind, z: Complex) => {
    if (count >= MOST_POINTS) return;
    change({ ...func, [kind]: [...func[kind], within(z)] });
    setSelected(kind === 'roots' ? func.roots.length : count);
  };
  const removable = selected >= func.roots.length || func.roots.length > 1;
  const remove = (index: number) => {
    if (index < func.roots.length && func.roots.length === 1) return;
    change({ roots: func.roots.filter((_, k) => k !== index), poles: func.poles.filter((_, k) => func.roots.length + k !== index) });
    setSelected(Math.max(0, Math.min(index, count - 2)));
  };
  /** The root or pole under the pointer, or -1. */
  const pointAt = (z: Complex, reach: number) => {
    let best = -1;
    [...func.roots, ...func.poles].forEach((p, k, all) => {
      if (distance(p, z) < reach && (best < 0 || distance(p, z) < distance(all[best]!, z))) best = k;
    });
    return best;
  };

  // ---- the view --------------------------------------------------------------------------------------
  const plane = usePlane({
    canvasRef,
    metricsRef,
    initial: homeOf(OPENING.func, OPENING.id),
    range: cubics ? MAP_RANGE : PLANE_RANGE,
    still: reduced,
    grab: (z, reach) => {
      const index = cubics ? -1 : pointAt(z, reach);
      if (index < 0) return null;
      setSelected(index);
      return (to, close) => {
        // Close to another root it becomes a double root; the same for poles.
        const own = index < func.roots.length ? func.roots : func.poles;
        const start = index < func.roots.length ? 0 : func.roots.length;
        move(index, own.find((p, k) => start + k !== index && distance(p, to) < close * 0.6) ?? to);
      };
    },
    onClick: (z) => (cubics ? pick(z) : setFrom(z)),
    onHover: setHover,
    onMove: () => setPlace(null),
    doubleClick: !cubics,
  });
  const { goTo } = plane;
  /** The view of the plane and that of the map: one of them waits here while the other is on screen. */
  const waiting = useRef<View>({ ...MAP_HOME });
  const changeShow = (next: Show) => {
    if ((next === 'cubics') !== cubics) {
      const other = waiting.current;
      waiting.current = { ...plane.goal.current };
      goTo(other, false);
      setHover(null);
    }
    if (next !== 'basins') playback.setPlaying(false);
    setShow(next);
  };
  const choose = (id: PresetId) => {
    const p = PRESETS.find((q) => q.id === id)!;
    setPreset(id);
    setFunc(p.func);
    setSelected(0);
    setFrom(p.from ?? null);
    goTo(homeOf(p.func, id));
    finish();
  };
  const goToPlace = (id: PlaceId) => {
    setPlace(id);
    goTo(PLACES.find((p) => p.id === id)!.view);
  };
  /** Opens the cubic at a point of the map. */
  const pick = (c: Complex) => {
    const next = cubic(within(c));
    change(next);
    setSelected(2);
    setRule('newton');
    setFactor(1);
    setFrom(middle(within(c)));
    waiting.current = fit(next);
    finish();
    changeShow('basins');
  };
  const goHome = () => (cubics ? goToPlace('whole') : goTo(homeOf(func, preset)));

  // ---- growing step by step --------------------------------------------------------------------------
  /** The picture after this many steps, or -1: finished. */
  const after = useRef(playback.playing ? 0 : -1);
  /** Counts the changes of `after` by hand, so that the values beside the picture follow. */
  const [jumps, setJumps] = useState(0);
  const growTo = (steps: number) => {
    after.current = steps >= limit ? -1 : steps;
    setJumps((n) => n + 1);
    changed();
  };
  const stir = useRef(0);
  const changed = useCallback(() => {
    stir.current = performance.now();
    dirty.current = true;
  }, []);
  const finish = () => {
    playback.setPlaying(false);
    growTo(-1);
  };
  const grown = useSampler(() => Math.floor(after.current), { hz: 12, active: playback.playing, deps: [jumps] });

  // ---- picture ---------------------------------------------------------------------------------------
  const engine = useRef<NewtonGL | null>(null);
  const dirty = useRef(true);
  const overlayDirty = useRef(true);
  const adaptive = useRef(new AdaptiveScale(28, 0.3));
  const drawn = useRef({ scale: 1, samples: 1 });
  /** Points per pixel (one way) once the picture rests; 0 while it changes. */
  const rest = useRef(0);

  useEffect(() => {
    let gone = false;
    const start = () => {
      if (gone) return;
      try {
        engine.current = new NewtonGL(start);
        adaptive.current.reset();
        dirty.current = true;
      } catch {
        setFailed(true);
      }
    };
    start();
    return () => {
      gone = true;
      engine.current?.destroy();
      engine.current = null;
    };
  }, []);

  const route = useMemo(() => (from && show === 'basins' ? path(func, method, from) : null), [func, method, from, show]);
  const home = useMemo(() => placeOf(func), [func]);
  useEffect(changed, [changed, show, func, method, limit, mapLimit, metrics]);
  useEffect(() => {
    overlayDirty.current = true;
  }, [route, selected]);

  useAnimationLoop(
    ({ dt }) => {
      const gl = engine.current;
      const { width, height, dpr } = metricsRef.current;
      if (!gl || !width) return;
      const now = performance.now();
      if (plane.tick(dt)) dirty.current = true;
      if (playback.playing) {
        const before = Math.floor(after.current);
        // It speeds up: the first steps change the most.
        after.current = after.current < 0 ? 0 : after.current + dt * playback.speedRef.current * (3 + after.current / 2);
        if (Math.floor(after.current) !== before) dirty.current = true;
        if (after.current >= limit) finish();
      }
      const moving = playback.playing || plane.moving(now) || now - stir.current < 140;
      const ms = gl.fence.poll(now);
      if (ms !== null) adaptive.current.measure(ms / drawn.current.samples ** 2, drawn.current.scale);
      if (adaptive.current.retarget(moving, now)) dirty.current = true;
      const cost = adaptive.current.fullMs;
      if (moving) rest.current = 0;
      else if (!rest.current && cost !== null) {
        rest.current = cost < 40 ? 3 : cost < 120 ? 2 : 1;
        if (rest.current > 1) dirty.current = true;
      }
      if (plane.moving(now)) dirty.current = true;
      if (dirty.current && !gl.fence.busy) {
        dirty.current = false;
        overlayDirty.current = true;
        drawn.current = { scale: adaptive.current.scale, samples: Math.max(1, rest.current) };
        const backing = backingSize(width, height, dpr, drawn.current.scale);
        gl.draw({ show, func, method, limit: cubics ? mapLimit : limit, after: show === 'basins' ? Math.floor(after.current) : -1 }, plane.view.current, backing.width, backing.height, drawn.current.samples);
      }
      if (!overlayDirty.current) return;
      overlayDirty.current = false;
      const ctx = get2d();
      if (!ctx) return;
      ctx.drawImage(gl.canvas, 0, 0, width, height);
      if (!cubics) drawOverlay(ctx, plane.view.current, width, height, { func, selected, path: route && after.current >= 0 ? route.slice(0, Math.floor(after.current) + 1) : route });
      else if (home) drawPlace(ctx, plane.view.current, width, height, home);
    },
    { running: !failed, target: stageRef, maxDt: 0.1 },
  );

  // ---- share links -----------------------------------------------------------------------------------
  const latest = useRef(func);
  latest.current = func;
  const own = (kind: Kind) => (preset === null && func[kind].length ? pointsToText(func[kind]) : null);
  const take = (kind: Kind) => (text: string) => {
    const points = pointsFromText(text);
    if (!points) return;
    // Roots and poles arrive one after the other, before the next render.
    const next = { ...latest.current, [kind]: points };
    if (next.roots.length + next.poles.length > MOST_POINTS) return;
    latest.current = next;
    change(next);
    if (cubics) waiting.current = fit(next);
    else goTo(fit(next), false);
    setFrom(null);
  };
  useShareState('roots', () => own('roots'), take('roots'), 1);
  useShareState('poles', () => own('poles'), take('poles'), 1);
  useShareState(
    'at',
    () => (cubics ? (place === null ? viewToText(plane.goal.current) : null) : near(plane.goal.current, homeOf(func, preset)) ? null : viewToText(plane.goal.current)),
    (text) => {
      const [cx, cy, r, ...more] = text.split('_').map((x) => (/^-?\d+(\.\d+)?(e-?\d+)?$/.test(x) ? Number(x) : NaN));
      if (more.length || !(r! > 0) || !Number.isFinite(cx! + cy!)) return;
      goTo({ cx: cx!, cy: cy!, r: r! }, false);
      if (cubics) setPlace(null);
    },
  );
  useShareState(
    'from',
    () => (from ? pointsToText([from]) : 'none'),
    (text) => (text === 'none' ? setFrom(null) : setFrom(pointsFromText(text)?.[0] ?? from)),
  );

  // ---- facts -----------------------------------------------------------------------------------------
  useEffect(() => {
    if (cubics) return;
    const timer = window.setTimeout(() => {
      const v = fit(func);
      setFacts({ ...shares(func, method, [v.cx, v.cy], v.r, limit), cycles: rule === 'newton' && factor === 1 ? cycles(func) : [] });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [cubics, func, method, rule, factor, limit]);

  // ---- keys ------------------------------------------------------------------------------------------
  const centre: Complex = [plane.view.current.cx, plane.view.current.cy];
  const onKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const here: Complex = hover ?? [plane.view.current.cx, plane.view.current.cy];
    const shows: Show[] = ['basins', 'function', 'cubics'];
    const table: Record<string, () => void> = {
      ArrowLeft: () => plane.pan(-0.1, 0),
      ArrowRight: () => plane.pan(0.1, 0),
      ArrowUp: () => plane.pan(0, 0.1),
      ArrowDown: () => plane.pan(0, -0.1),
      '+': () => plane.zoom(2),
      '=': () => plane.zoom(2),
      '-': () => plane.zoom(0.5),
      Home: goHome,
      r: goHome,
      v: () => changeShow(shows[(shows.indexOf(show) + 1) % 3]!),
      Enter: () => (cubics ? pick(here) : setFrom(here)),
      Escape: () => setFrom(null),
      ...(!cubics && {
        a: () => insert('roots', here),
        p: () => insert('poles', here),
        x: () => {
          const index = hover ? pointAt(hover, 0.08 * plane.view.current.r) : selected;
          if (index >= 0) remove(index);
        },
      }),
      ...(show === 'basins' && { ' ': playback.toggle, m: () => setRule(rule === 'newton' ? 'halley' : 'newton') }),
    };
    const action = table[event.key];
    if (action) {
      event.preventDefault();
      action();
    }
  };

  // ---- text ------------------------------------------------------------------------------------------
  const here = hover ?? (cubics ? centre : (from ?? centre));
  const digits = digitsAt(plane.view.current);
  const nameOf = (index: number) => (index < func.roots.length ? `Root ${index + 1}` : `Pole ${index - func.roots.length + 1}`);
  const journey = useMemo(() => follow(cubics ? cubic(here) : func, cubics ? PLAIN : method, cubics ? middle(here) : here, cubics ? mapLimit : limit), [cubics, func, method, limit, mapLimit, here[0], here[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const image = show === 'function' ? value(func, here) : null;
  const point = [...func.roots, ...func.poles][selected] ?? func.roots[0]!;
  const angle = image ? Math.round((Math.atan2(image[1], image[0]) * 180) / Math.PI) : 0;
  // A double root is listed once: all of its starts are counted for the first of the two.
  const listed = func.roots.flatMap((r, k) => (func.roots.findIndex((other) => distance(other, r) < 1e-9) === k ? [k] : []));
  const lost = facts ? 1 - facts.parts.reduce((a, b) => a + b, 0) : 0;
  const label =
    show === 'basins'
      ? `Basins of ${rule === 'newton' ? 'Newton’s' : 'Halley’s'} method for a function with ${func.roots.length} ${func.roots.length === 1 ? 'root' : 'roots'}${func.poles.length ? ` and ${func.poles.length} ${func.poles.length === 1 ? 'pole' : 'poles'}` : ''}. Drag a root to move it, or the plane; click to see the path of a start.`
      : cubics
        ? 'Map of all cubics with roots at −1, 1 and c: the root that the middle of the three leads to. Black marks cubics on which Newton’s method gets stuck. Click a point to open that cubic.'
        : 'The function in colours: the hue is the angle of its value, and its size doubles from ring to ring. Drag a root or a pole to move it.';

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        failed ? (
          <Stage label="Newton fractal" aspect="4 / 3" narrowAspect="1 / 1" containerRef={stageRef} snapshot={false} fullscreen={false}>
            <NoWebGL what="The Newton fractal" />
          </Stage>
        ) : (
          <Stage label={show === 'basins' ? 'Basins of the roots' : cubics ? 'Map of all cubics' : 'The function in colours'} aspect="4 / 3" narrowAspect="1 / 1" containerRef={stageRef} snapshotName={cubics ? 'newton-cubics' : show === 'basins' ? 'newton-fractal' : 'function'} touch="capture">
            <canvas ref={canvasRef} className={shared.canvas} style={{ touchAction: 'none', cursor: 'crosshair' }} role="img" tabIndex={0} aria-label={`${label} Arrow keys move the view, plus and minus zoom, Home resets.`} onKeyDown={onKeyDown} {...plane.handlers} />
          </Stage>
        )
      }
      transport={
        show === 'basins' && !failed ? (
          <Transport
            playing={playback.playing}
            onPlayPause={playback.toggle}
            onStep={() => growTo(after.current < 0 ? 0 : Math.floor(after.current) + 1)}
            onReset={() => growTo(0)}
            speed={playback.speed}
            onSpeedChange={playback.setSpeed}
            speeds={SPEEDS}
            subject="fractal"
          />
        ) : undefined
      }
      hud={
        cubics
          ? [
              { label: 'c', value: complexText(here, digits) },
              { label: 'The middle finds', value: journey.arrived ? ['−1', '1', 'c'][journey.root]! : 'no root' },
              { label: 'Steps', value: journey.arrived ? journey.steps.toFixed(1) : `> ${mapLimit}` },
            ]
          : [
              { label: 'z', value: complexText(here, digits) },
              ...(image
                ? [
                    { label: 'Size of f(z)', value: magnitude(size(image)) },
                    { label: 'Angle', value: `${angle < 0 ? '−' : ''}${Math.abs(angle)}`, unit: '°' },
                  ]
                : grown >= 0
                  ? [{ label: 'After', value: String(grown), unit: grown === 1 ? 'step' : 'steps' }]
                  : [
                      { label: 'Finds', value: journey.arrived ? nameOf(journey.root).toLowerCase() : 'no root' },
                      { label: 'Steps', value: journey.arrived ? journey.steps.toFixed(1) : `> ${limit}` },
                    ]),
            ]
      }
      formulas={<Formula tex={cubics ? ANY_CUBIC : `f(z) = ${functionTex(func)}`} />}
      legend={
        <Legend
          items={
            cubics
              ? [
                  { label: 'finds −1', color: rgb(ROOT_COLOURS[0]!), shape: 'square' },
                  { label: 'finds 1', color: rgb(ROOT_COLOURS[1]!), shape: 'square' },
                  { label: 'finds c', color: rgb(ROOT_COLOURS[2]!), shape: 'square' },
                  { label: 'stuck', color: rgb(NOWHERE), shape: 'square' },
                ]
              : show === 'basins'
                ? [...listed.map((k) => ({ label: nameOf(k).toLowerCase(), color: rgb(ROOT_COLOURS[k]!), shape: 'square' as const })), { label: 'no root', color: rgb(NOWHERE), shape: 'square' as const }]
                : (
                    [
                      ['angle 0°', 0],
                      ['90°', Math.PI / 2],
                      ['180°', Math.PI],
                      ['−90°', -Math.PI / 2],
                    ] as const
                  ).map(([text, turn]) => ({ label: text, color: rgb(angleColour(turn)), shape: 'square' as const }))
          }
        />
      }
      controls={
        <>
          <div className={shared.switcher}>
            <Segmented
              label="View"
              hideLabel
              value={show}
              options={[
                { value: 'basins', label: 'Basins' },
                { value: 'function', label: 'Function' },
                { value: 'cubics', label: 'All cubics' },
              ]}
              onChange={changeShow}
            />
          </div>
          {cubics ? (
            <>
              <Presets key="places" items={PLACES} value={place} onChange={goToPlace} label="Places" />
              {place === null && <p className={shared.presetNote}>Click a point to open the cubic with its third root there.</p>}
              <PanelSection key="cubic" title="The cubic under the pointer">
                <Preview c={here} />
              </PanelSection>
              <PanelSection key="map" title="Map" defaultOpen={false} summary={`${mapLimit} steps`}>
                <Slider label="Most steps per cubic" value={mapLimit} onChange={(n) => setMapLimit(Math.round(n))} min={30} max={1000} step={1} decimals={0} log />
              </PanelSection>
            </>
          ) : (
            <>
              <Presets key="functions" items={PRESETS} value={preset} onChange={choose} label="Functions" />
              {preset === null && <p className={shared.presetNote}>Your own function. Drag its points in the picture.</p>}
              <PanelSection key="points" title="Roots and poles">
                <div className={shared.chips} role="group" aria-label="Point to change">
                  {[...func.roots, ...func.poles].map((_, k) => (
                    <button key={k} type="button" className={shared.chip} aria-pressed={k === selected} onClick={() => setSelected(k)}>
                      <Mark index={k} pole={k >= func.roots.length} />
                      {nameOf(k)}
                    </button>
                  ))}
                </div>
                {/* These sliders belong to whichever point is selected, so links hold the points themselves instead. */}
                <ShareContext.Provider value={null}>
                  <Slider label="Real part" value={point[0]} onChange={(x) => move(selected, [x, point[1]])} min={-BOUND} max={BOUND} step={0.01} />
                  <Slider label="Imaginary part" value={point[1]} onChange={(y) => move(selected, [point[0], y])} min={-BOUND} max={BOUND} step={0.01} />
                </ShareContext.Provider>
                <ButtonRow label="Number of points">
                  <Button size="sm" disabled={count >= MOST_POINTS} onClick={() => insert('roots', free(func, plane.view.current))}>
                    Add root
                  </Button>
                  <Button size="sm" disabled={count >= MOST_POINTS} onClick={() => insert('poles', free(func, plane.view.current))}>
                    Add pole
                  </Button>
                  <Button size="sm" disabled={!removable} onClick={() => remove(selected)}>
                    Remove
                  </Button>
                </ButtonRow>
              </PanelSection>
              {show === 'basins' && (
                <PanelSection key="method" title="Method">
                  <Segmented
                    label="Method"
                    hideLabel
                    value={rule}
                    options={[
                      { value: 'newton', label: 'Newton' },
                      { value: 'halley', label: 'Halley' },
                    ]}
                    onChange={setRule}
                  />
                  <Slider label="Step factor" tex="a" value={factor} onChange={setFactor} min={0.2} max={1.8} step={0.01} />
                  <Slider label="Most steps" value={limit} onChange={(n) => setLimit(Math.round(n))} min={5} max={500} step={1} decimals={0} log />
                </PanelSection>
              )}
            </>
          )}
        </>
      }
      readouts={
        cubics ? (
          <Readouts label="The current function on the map">
            <Readout label="Current function" value={home ? `c = ${complexText(home)}` : '–'} note={home ? 'ringed on the map' : 'only cubics have a place here'} />
          </Readouts>
        ) : (
          <Readouts label="Properties of the function">
            {listed.map((k) => (
              <Readout key={k} label={nameOf(k)} value={facts && k < facts.parts.length ? (100 * facts.parts[k]!).toFixed(1) : '…'} unit="%" note={complexText(func.roots[k]!)} />
            ))}
            <Readout label="No root" value={facts ? (100 * Math.max(0, lost)).toFixed(1) : '…'} unit="%" note="shares of a square around all points" />
            <Readout label="Average steps" value={facts ? facts.steps.toFixed(1) : '…'} />
            <Readout label="Cycles" {...trapText(func, method, facts)} />
          </Readouts>
        )
      }
      model={
        <>
          <p className={shared.formulaCaption}>One step of Newton’s and of Halley’s method. The step factor a multiplies what is subtracted.</p>
          <div className={shared.formulaRow} role="group" aria-label="The two methods" tabIndex={0}>
            <Formula tex={String.raw`\begin{aligned} N(z) &= z - a\,\frac{f(z)}{f'(z)} \\[4pt] H(z) &= z - a\,\frac{2 f f'}{2 f'^2 - f f''} \end{aligned}`} />
          </div>
          <p className={shared.formulaCaption}>With roots r and poles q no coefficients are needed:</p>
          <div className={shared.formulaRow} role="group" aria-label="The derivative from roots and poles" tabIndex={0}>
            <Formula tex={String.raw`\frac{f'(z)}{f(z)} = \sum_k \frac{1}{z - r_k} - \sum_k \frac{1}{z - q_k}`} />
          </div>
        </>
      }
      about="Every start has the colour of the root it reaches, darker the more steps it takes. With three or more roots the borders are fractals: wherever two colours meet, all the others are there too. Some functions have a cycle that attracts whole regions, and those stay black. For cubics it is enough to follow one point, the middle of the roots. On the map of all cubics the ones with a cycle form copies of the Mandelbrot set."
      keys={[
        { keys: 'Pointer', action: 'Drag a root or the plane, click for a path or a cubic' },
        { keys: ['+', '−'], action: 'Zoom (or wheel, pinch)' },
        { keys: ['←', '→', '↑', '↓'], action: 'Move the view' },
        { keys: 'Home', action: 'Reset the view' },
        { keys: ['A', 'P', 'X'], action: 'Add a root, add a pole, remove' },
        { keys: 'M', action: 'Newton or Halley' },
        { keys: 'V', action: 'Next view' },
        { keys: 'Space', action: 'Grow step by step' },
        { keys: ['Enter', 'Esc'], action: 'Path from the pointer, or none' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

/** A place for a new point: in the middle of the view, or beside whatever is there already. */
function free(func: Func, view: View): Complex {
  const all = [...func.roots, ...func.poles];
  for (let i = 0; ; i++) {
    const z: Complex = [view.cx + 0.1 * view.r * Math.sqrt(i) * Math.cos(2.4 * i), view.cy + 0.1 * view.r * Math.sqrt(i) * Math.sin(2.4 * i)];
    if (i > 200 || all.every((p) => distance(p, z) > 0.15 * view.r)) return z;
  }
}

function trapText(func: Func, method: Method, facts: Facts | null): { value: string; note?: string } {
  if (method.rule !== 'newton' || method.factor !== 1) return { value: '–', note: 'looked for with whole Newton steps' };
  if (!facts) return { value: '…' };
  if (facts.cycles.length) return { value: facts.cycles.map((c) => `${c.length} ${c.length === 1 ? 'point' : 'points'}`).join(', '), note: 'starts nearby never find a root' };
  if (infinityAttracts(func)) return { value: 'none', note: 'but starts far away run off to infinity' };
  return { value: 'none', note: 'almost every start finds a root' };
}

function Mark({ index, pole }: { index: number; pole: boolean }) {
  return <span aria-hidden="true" style={{ inlineSize: '0.7em', blockSize: '0.7em', marginInlineEnd: '0.5em', borderRadius: pole ? 0 : '50%', border: '1px solid var(--color-border-strong)', background: pole ? 'var(--color-fg)' : rgb(ROOT_COLOURS[index]!) }} />;
}

const PREVIEW = 112;
/** The basins of the cubic with roots -1, 1 and c, drawn small. */
function Preview({ c }: { c: Complex }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [x, y] = c;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const ctx = canvas.current?.getContext('2d');
      if (!ctx) return;
      const f = cubic([x, y]);
      const v = fit(f);
      const image = ctx.createImageData(PREVIEW, PREVIEW);
      const half = halfLight(PLAIN, 60);
      for (let j = 0; j < PREVIEW; j++)
        for (let i = 0; i < PREVIEW; i++) {
          const z: Complex = [v.cx + v.r * ((2 * i + 1) / PREVIEW - 1), v.cy - v.r * ((2 * j + 1) / PREVIEW - 1)];
          image.data.set([...basinColour(follow(f, PLAIN, z, 60), 60, half), 255], 4 * (j * PREVIEW + i));
        }
      ctx.putImageData(image, 0, 0);
    });
    return () => cancelAnimationFrame(frame);
  }, [x, y]);
  return <canvas ref={canvas} width={PREVIEW} height={PREVIEW} role="img" aria-label={`Basins of the cubic with roots −1, 1 and ${complexText(c)}`} style={{ display: 'block', inlineSize: 'min(100%, 11rem)', aspectRatio: '1', borderRadius: 'var(--radius-md)' }} />;
}

// ---- static picture shown before the explorer loads (rendered on the server) --------------------

const COLUMNS = 120;
const ROWS = 90;
/** The basins of z³ - 1: one shape per root, made of a run of cells in every row. */
export function Fallback() {
  const f = OPENING.func;
  const v = fit(f);
  const shapes = f.roots.map(() => '');
  for (let j = 0; j < ROWS; j++) {
    const root = (i: number) => (i < COLUMNS ? follow(f, PLAIN, [v.r * ((2 * i + 1 - COLUMNS) / ROWS), v.r * (1 - (2 * j + 1) / ROWS)], 60).root : -2);
    for (let i = 0, start = 0, k = root(0); i < COLUMNS; i++) {
      const next = root(i + 1);
      if (next === k) continue;
      if (k >= 0) shapes[k] += `M${start} ${j}h${i + 1 - start}v1.05h-${i + 1 - start}z`;
      start = i + 1;
      k = next;
    }
  }
  return (
    <svg className={shared.fallbackSvg} viewBox={`0 0 ${COLUMNS} ${ROWS}`} preserveAspectRatio="xMidYMid slice" role="img" aria-label="Three coloured regions, one for each root of z cubed minus one, with chains of ever smaller bulbs of all three colours along their borders">
      {shapes.map((d, k) => (
        <path key={k} d={d} fill={rgb(ROOT_COLOURS[k]!)} />
      ))}
      {f.roots.map((r, k) => (
        <circle key={k} cx={(COLUMNS / 2 + (r[0] / v.r) * (ROWS / 2)).toFixed(2)} cy={(ROWS / 2 - (r[1] / v.r) * (ROWS / 2)).toFixed(2)} r="1.4" fill={rgb(ROOT_COLOURS[k]!)} stroke="white" strokeWidth="0.5" />
      ))}
    </svg>
  );
}
