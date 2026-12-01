/**
 * LeaPHI explorer: a rosette of leaves, each a triangulated shape bounded by cubic Bezier curves,
 * turned by a divergence angle from the previous one. At the golden angle (137.5 degrees) no two leaves
 * line up; other angles leave gaps along spokes. Growth follows g = log10(rate x age + 1).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Button,
  ButtonRow,
  ControlGroup,
  ExplorerFrame,
  Formula,
  Legend,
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
  useThemeColors,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import { mulberry32 } from '../_dynamics/rng';
import shared from '../_dynamics/shared.module.css';
import {
  DEFAULT_SHAPE,
  EARLIER_ANGLE_DEGREES,
  GOLDEN_ANGLE_DEGREES,
  buildLeaf,
  convergents,
  growthStage,
  leafTransform,
  marginControlPoints,
  mergeMargins,
  packingQuality,
  sampleCurve,
  triangulate,
  veinControlPoints,
  type LeafShape,
  type Pt,
} from './leaphi';

export const meta: ExplorerMeta = {
  title: 'Golden-angle leaf explorer',
  summary:
    'Leaves bounded by cubic Bezier curves, each turned by the golden angle (about 137.5 degrees) from the previous one, grow into a rosette. Change the divergence angle to see why only the golden angle leaves no gaps.',
  aspect: '1 / 1',
};

const SPEC = { ink: '--stage-ink', muted: '--stage-ink-muted', grid: '--stage-grid', cink: '--color-fg', cmuted: '--color-fg-muted', cgrid: '--color-border', s0: SERIES[0], s1: SERIES[1], s2: SERIES[2], s3: SERIES[3] } as const;
const GROWTH_STEPS = 64;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const deg = (d: number) => (d * Math.PI) / 180;

interface Mesh {
  outline: Pt[];
  tris: number[];
  leaf: ReturnType<typeof buildLeaf>;
}

export default function LeaphiExplorer(_props: ExplorerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, get2d, metricsRef, metrics } = useHiDPICanvas();
  const editor = useHiDPICanvas();
  const packing = useHiDPICanvas();
  const theme = useThemeColors(SPEC);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const playback = usePlayback({ autoplay: true });

  const [angle, setAngle] = useState(GOLDEN_ANGLE_DEGREES);
  const [count, setCount] = useState(32);
  const [growthRate, setGrowthRate] = useState(0.5);
  const [spawnRate, setSpawnRate] = useState(0.4);
  const [shape, setShape] = useState<LeafShape>(DEFAULT_SHAPE);
  const [randomness, setRandomness] = useState(1);
  const [seed, setSeed] = useState(7);
  const [triangulated, setTriangulated] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  const [controls, setControls] = useState(true);
  const [previewG, setPreviewG] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [note, setNote] = useState('');

  const tMax = Math.max(24, (count - 1) * spawnRate + 22 / growthRate);
  const timeRef = useRef(playback.playing ? 0 : tMax);
  const [timeShown, setTimeShown] = useState(timeRef.current);

  // Per-leaf random bend f in [-1, 1] and a dim green with some red, from the seed (the project uses rand()).
  const leaves = useMemo(() => {
    const rand = mulberry32(seed);
    return Array.from({ length: 160 }, () => {
      const f = 2 * rand() - 1;
      return { f, r: 0.3 * rand(), g: 0.4 + 0.2 * rand(), b: 0.1 * rand() };
    });
  }, [seed]);

  const cache = useRef(new Map<number, Mesh>());
  useEffect(() => {
    cache.current.clear();
  }, [shape, randomness, seed]);
  const meshFor = useCallback(
    (i: number, g: number): Mesh => {
      const key = g >= 1 ? GROWTH_STEPS : Math.max(1, Math.round(g * GROWTH_STEPS));
      const id = i * 1000 + key;
      let m = cache.current.get(id);
      if (!m) {
        const leaf = buildLeaf(leaves[i]!.f * randomness, key / GROWTH_STEPS, shape);
        const outline = mergeMargins(leaf.upper, leaf.lower);
        m = { outline, tris: triangulate(outline), leaf };
        cache.current.set(id, m);
      }
      return m;
    },
    [leaves, randomness, shape],
  );

  const view = useRef({ x: 0, y: 0 });

  const draw = useCallback(() => {
    const ctx = get2d();
    const m = metricsRef.current;
    const t = themeRef.current;
    if (!ctx || !t.ready || m.width === 0) return;
    const c = t.colors;
    const W = m.width;
    const H = m.height;
    ctx.clearRect(0, 0, W, H);
    const time = timeRef.current;
    const alpha = deg(angle);
    // Transform every sprouted leaf; find the plant's radius to fit the picture.
    const placed: { i: number; mesh: Mesh; scale: number; shift: Pt; rot: number; g: number }[] = [];
    let radius = 0.2;
    for (let i = 0; i < count; i++) {
      const g = growthStage(time, i, growthRate, spawnRate);
      if (!(g > 0)) continue;
      const mesh = meshFor(i, g);
      const tr = leafTransform(mesh.leaf, g, i, shape, alpha);
      placed.push({ i, mesh, scale: tr.scale, shift: tr.shift, rot: tr.rotation, g });
      for (const p of mesh.outline) radius = Math.max(radius, Math.hypot(p[0] + tr.shift[0], p[1] + tr.shift[1]) * tr.scale);
    }
    const scale = (0.46 * Math.min(W, H) * zoom) / radius;
    const cx = W / 2 + view.current.x;
    const cy = H / 2 + view.current.y;
    // Faint rings at the first leaf's reach, as a scale
    ctx.strokeStyle = c.grid.css;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * scale, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.lineJoin = 'round';
    for (let k = placed.length - 1; k >= 0; k--) {
      const pl = placed[k]!;
      const cos = Math.cos(pl.rot);
      const sin = Math.sin(pl.rot);
      const map = (p: Pt): Pt => {
        const x = (p[0] + pl.shift[0]) * pl.scale;
        const y = (p[1] + pl.shift[1]) * pl.scale;
        return [cx + scale * (x * cos - y * sin), cy - scale * (x * sin + y * cos)];
      };
      const pts = pl.mesh.outline.map(map);
      const lf = leaves[pl.i]!;
      const rgb = (k: number) => `rgb(${Math.round(255 * clamp(lf.r * k, 0, 1))} ${Math.round(255 * clamp(lf.g * k, 0, 1))} ${Math.round(255 * clamp(lf.b * k, 0, 1))})`;
      if (triangulated) {
        const idx = pl.mesh.tris;
        for (let q = 0; q < idx.length; q += 3) {
          const a = pts[idx[q]!]!;
          const b = pts[idx[q + 1]!]!;
          const d = pts[idx[q + 2]!]!;
          ctx.fillStyle = rgb(0.88 + 0.24 * (((q / 3) * 0.37) % 1));
          ctx.beginPath();
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
          ctx.lineTo(d[0], d[1]);
          ctx.closePath();
          ctx.fill();
          if (wireframe) {
            ctx.strokeStyle = c.ink.alpha(0.35);
            ctx.lineWidth = 0.6;
            ctx.stroke();
          }
        }
      } else {
        ctx.fillStyle = rgb(1);
        ctx.beginPath();
        pts.forEach((p, q) => (q === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
        ctx.closePath();
        ctx.fill();
      }
      // Contour and vein
      ctx.strokeStyle = c.ink.alpha(0.55);
      ctx.lineWidth = 1;
      ctx.beginPath();
      pts.forEach((p, q) => (q === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
      ctx.closePath();
      ctx.stroke();
      ctx.strokeStyle = c.ink.alpha(0.35);
      ctx.beginPath();
      const stem = [...pl.mesh.leaf.stem].reverse().concat(pl.mesh.leaf.vein).map(map);
      stem.forEach((p, q) => (q === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
      ctx.stroke();
    }
    // The centre
    ctx.fillStyle = c.ink.css;
    ctx.beginPath();
    ctx.arc(cx, cy, 2.5, 0, 2 * Math.PI);
    ctx.fill();
  }, [get2d, metricsRef, angle, count, growthRate, spawnRate, shape, triangulated, wireframe, zoom, leaves, meshFor]);

  const queued = useRef(0);
  const requestDraw = useCallback(() => {
    if (queued.current) return;
    queued.current = requestAnimationFrame(() => {
      queued.current = 0;
      draw();
    });
  }, [draw]);
  useEffect(() => () => cancelAnimationFrame(queued.current), []);

  const ticking = useAnimationLoop(
    ({ dt }) => {
      timeRef.current = Math.min(tMax, timeRef.current + dt * playback.speedRef.current);
      if (timeRef.current >= tMax) playback.setPlaying(false);
      draw();
    },
    { running: playback.playing, target: stageRef },
  );
  useEffect(() => {
    if (!ticking) requestDraw();
  }, [ticking, requestDraw, draw, metrics, theme.colors]);
  useEffect(() => {
    if (!ticking) setTimeShown(timeRef.current);
    const id = ticking ? window.setInterval(() => setTimeShown(timeRef.current), 200) : undefined;
    return () => window.clearInterval(id);
  }, [ticking]);

  const setTime = (v: number) => {
    timeRef.current = clamp(v, 0, tMax);
    setTimeShown(timeRef.current);
    requestDraw();
  };

  // ---- pan and zoom ---------------------------------------------------------------------------------
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      pinch.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const next = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, next);
    if (pointers.current.size === 1) {
      view.current.x += next.x - prev.x;
      view.current.y += next.y - prev.y;
      requestDraw();
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current > 0) setZoom((z) => clamp(z * (d / pinch.current), 0.4, 8));
      pinch.current = d;
    }
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    pointers.current.delete(e.pointerId);
    pinch.current = 0;
  };
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => clamp(z * Math.exp(-e.deltaY * 0.0015), 0.4, 8));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [canvasRef]);
  const resetView = () => {
    view.current = { x: 0, y: 0 };
    setZoom(1);
  };

  // ---- the leaf editor: one leaf with its Bezier control points ------------------------------------------
  useEffect(() => {
    const ctx = editor.get2d();
    const m = editor.metricsRef.current;
    const t = theme;
    if (!ctx || !t.ready || m.width === 0) return;
    const c = t.colors;
    const W = m.width;
    const H = m.height;
    ctx.clearRect(0, 0, W, H);
    const g = clamp(previewG, 0.05, 1);
    const f = leaves[0]!.f * randomness;
    const leaf = buildLeaf(f, g, shape);
    const outline = mergeMargins(leaf.upper, leaf.lower);
    const tris = triangulate(outline);
    const xSize = g * shape.size;
    const ySize = xSize * g * shape.aspect;
    const vein = veinControlPoints(f, shape.size, shape);
    const margin = marginControlPoints(g, xSize, ySize, shape);
    const extent = Math.max(shape.size, 0.4);
    const sc = Math.min((W - 40) / (1.15 * extent), (H - 36) / (0.95 * extent));
    const ox = Math.max(20, (W - sc * extent) / 2);
    const oy = H / 2;
    const map = (p: Pt): Pt => [ox + p[0] * sc, oy - p[1] * sc];
    // triangles
    const lf = leaves[0]!;
    ctx.fillStyle = `rgb(${Math.round(255 * lf.r)} ${Math.round(255 * lf.g)} ${Math.round(255 * lf.b)})`;
    ctx.beginPath();
    outline.map(map).forEach((p, q) => (q === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = c.cink.alpha(0.5);
    ctx.lineWidth = 0.8;
    const P = outline.map(map);
    for (let q = 0; q < tris.length; q += 3) {
      ctx.beginPath();
      ctx.moveTo(P[tris[q]!]![0], P[tris[q]!]![1]);
      ctx.lineTo(P[tris[q + 1]!]![0], P[tris[q + 1]!]![1]);
      ctx.lineTo(P[tris[q + 2]!]![0], P[tris[q + 2]!]![1]);
      ctx.closePath();
      ctx.stroke();
    }
    // curves
    const curve = (pts: Pt[], colour: string, width: number) => {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.beginPath();
      pts.map(map).forEach((p, q) => (q === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
      ctx.stroke();
    };
    curve(leaf.upper, c.s0.css, 2);
    curve(leaf.lower, c.s0.css, 2);
    curve(leaf.vein, c.s1.css, 2);
    // control polygons of the margin (shifted by the vein like the margin is) and of the vein
    if (controls) {
      const poly = (pts: Pt[], colour: string) => {
        ctx.setLineDash([4, 3]);
        curve(pts, colour, 1);
        ctx.setLineDash([]);
        ctx.fillStyle = colour;
        pts.map(map).forEach((p) => {
          ctx.beginPath();
          ctx.arc(p[0], p[1], 3.5, 0, 2 * Math.PI);
          ctx.fill();
        });
      };
      // The margin's own Bezier curve (before it is bent along the vein) and the whole vein curve (the leaf uses it up to u = g).
      curve(sampleCurve(margin), c.s0.alpha(0.45), 1);
      poly(margin, c.s0.css);
      curve(sampleCurve(vein), c.s1.alpha(0.45), 1);
      poly(vein, c.s1.css);
    }
    ctx.fillStyle = c.cmuted.css;
    ctx.font = '11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`growth stage g = ${g.toFixed(2)}, vein bend f = ${f.toFixed(2)}`, 8, 6);
  }, [editor, theme, shape, previewG, controls, leaves, randomness, editor.metrics]);

  // ---- why 137.5 degrees: packing quality against the angle -------------------------------------------------
  const curve = useMemo(() => {
    const step = 0.5;
    const out: number[] = [];
    for (let a = 0; a <= 180 + 1e-9; a += step) out.push(packingQuality(a));
    return { step, values: out };
  }, []);
  useEffect(() => {
    const ctx = packing.get2d();
    const m = packing.metricsRef.current;
    if (!ctx || !theme.ready || m.width === 0) return;
    const c = theme.colors;
    const W = m.width;
    const H = m.height;
    ctx.clearRect(0, 0, W, H);
    const pad = { l: 34, r: 12, t: 10, b: 24 };
    const pw = W - pad.l - pad.r;
    const ph = H - pad.t - pad.b;
    const toX = (a: number) => pad.l + (a / 360) * pw;
    const toY = (q: number) => pad.t + (1 - clamp(q / 1.05, 0, 1)) * ph;
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = c.cmuted.css;
    ctx.strokeStyle = c.cgrid.css;
    ctx.lineWidth = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const a of [0, 90, 180, 270, 360]) {
      const x = Math.round(toX(a)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, pad.t);
      ctx.lineTo(x, pad.t + ph);
      ctx.stroke();
      ctx.fillText(`${a}°`, x, pad.t + ph + 5);
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const q of [0, 0.5, 1]) {
      const y = Math.round(toY(q)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(pad.l + pw, y);
      ctx.stroke();
      ctx.fillText(q.toString(), pad.l - 5, y);
    }
    ctx.strokeStyle = c.s0.css;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const N = curve.values.length;
    for (let i = 0; i < 2 * N - 1; i++) {
      const a = i < N ? i * curve.step : 360 - (2 * N - 2 - i) * curve.step;
      const q = i < N ? curve.values[i]! : curve.values[2 * N - 2 - i]!;
      if (i === 0) ctx.moveTo(toX(a), toY(q));
      else ctx.lineTo(toX(a), toY(q));
    }
    ctx.stroke();
    for (const [a, colour] of [[GOLDEN_ANGLE_DEGREES, c.s1.css], [360 - GOLDEN_ANGLE_DEGREES, c.s1.css]] as const) {
      ctx.strokeStyle = colour;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(toX(a), pad.t);
      ctx.lineTo(toX(a), pad.t + ph);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = c.s3.css;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(toX(angle), pad.t);
    ctx.lineTo(toX(angle), pad.t + ph);
    ctx.stroke();
  }, [packing, theme, curve, angle, packing.metrics]);

  const quality = useMemo(() => packingQuality(angle), [angle]);
  const fractions = useMemo(() => convergents(angle % 360, 144), [angle]);
  const sprouted = Array.from({ length: count }, (_, i) => growthStage(timeShown, i, growthRate, spawnRate)).filter((g) => g > 0).length;
  const lastTwo = fractions.slice(-2).map((f) => `${f.p}/${f.q}`).join(', ');
  const setShapeKey = (key: keyof LeafShape) => (v: number) => setShape((s) => ({ ...s, [key]: v }));

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      formulas={
        <>
          <div className={shared.formulaStack}>
            <p className={shared.formulaCaption}>Leaf i is turned by i times the divergence angle; the golden angle splits a turn in the ratio φ</p>
            <Formula tex={String.raw`\varphi_i = i\,\alpha,\qquad \alpha_{\text{gold}} = \pi\,(3 - \sqrt5) = \dfrac{2\pi}{\phi^2} \approx 2.39996\ \text{rad} \approx 137.508^\circ`} />
          </div>
          <div className={shared.formulaStack}>
            <p className={shared.formulaCaption}>Bezier curve (de Casteljau) and growth stage of leaf i</p>
            <Formula tex={String.raw`B(u) = (1-u)^3P_0 + 3(1-u)^2uP_1 + 3(1-u)u^2P_2 + u^3P_3,\qquad g_i = \log_{10}\bigl(r\,(t - i\,s) + 1\bigr)`} />
          </div>
        </>
      }
      stage={
        <Stage label="A rosette of leaves turned by the divergence angle" containerRef={stageRef} aspect="1 / 1" maxHeight="80vh" snapshotName="leaphi-rosette">
          <canvas
            ref={canvasRef}
            className={`${shared.canvas} ${shared.grab}`}
            role="img"
            tabIndex={0}
            aria-label={`${sprouted} leaves turned by ${angle.toFixed(2)} degrees each. Drag to pan, scroll or pinch to zoom.`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={resetView}
            onKeyDown={(e) => {
              const keys: Record<string, () => void> = { ' ': playback.toggle, '+': () => setZoom((z) => clamp(z * 1.2, 0.4, 8)), '=': () => setZoom((z) => clamp(z * 1.2, 0.4, 8)), '-': () => setZoom((z) => clamp(z / 1.2, 0.4, 8)), '0': resetView };
              const h = keys[e.key];
              if (h) {
                e.preventDefault();
                h();
              }
            }}
          />
        </Stage>
      }
      transport={
        <Transport
          playing={playback.playing}
          onPlayPause={() => {
            if (timeRef.current >= tMax) timeRef.current = 0;
            playback.toggle();
          }}
          onReset={() => {
            timeRef.current = 0;
            setTimeShown(0);
            playback.setPlaying(true);
          }}
          speed={playback.speed}
          onSpeedChange={playback.setSpeed}
          subject="growth"
        />
      }
      legend={
        <Legend
          label="Leaf editor"
          items={[
            { color: `var(${SERIES[0]})`, label: 'Margin: cubic Bezier and its control points', shape: 'line' },
            { color: `var(${SERIES[1]})`, label: 'Vein: cubic Bezier and its control points', shape: 'line' },
          ]}
        />
      }
      readouts={
        <>
          <Readouts label="Live values">
            <Readout label="Divergence angle" tex="\alpha" value={angle} decimals={3} unit="°" note={`${((angle * Math.PI) / 180).toFixed(5)} rad, ${(angle / 360).toFixed(5)} of a turn`} />
            <Readout label="Packing quality" value={quality} decimals={3} note={quality > 0.85 ? 'leaves stay evenly spread: no spokes' : quality > 0.4 ? 'uneven: gaps and crowding' : 'leaves line up on a few spokes'} />
            <Readout label="Spirals" value={lastTwo || '–'} note="best fractions of a turn: the denominators are the spiral counts" />
            <Readout label="Leaves" value={`${sprouted} of ${count}`} note={`growth time ${timeShown.toFixed(1)}`} />
          </Readouts>
          <div className={shared.chartBlock}>
            <p className={shared.chartTitle}>Packing quality against the divergence angle (higher: leaves further apart; dashed: the golden angle and its mirror; pink: your angle)</p>
            <div style={{ blockSize: '9rem' }}>
              <canvas ref={packing.ref} className={shared.chartCanvas} role="img" aria-label={`Packing quality of the rosette against the divergence angle: highest near ${GOLDEN_ANGLE_DEGREES.toFixed(1)} degrees, near zero at simple fractions of a turn such as 90, 120, 144 and 180 degrees. At ${angle.toFixed(1)} degrees it is ${quality.toFixed(2)}.`} />
            </div>
          </div>
          <div className={shared.chartBlock}>
            <p className={shared.chartTitle}>One leaf: its Bezier curves (bold), the control points of the margin and of the whole vein (faint curves, dashed polygons) and the Delaunay triangles that fill it</p>
            <div style={{ blockSize: '15rem' }}>
              <canvas ref={editor.ref} className={shared.chartCanvas} role="img" aria-label="A single leaf with its margin and vein Bezier curves, their control points and its triangulation" />
            </div>
          </div>
        </>
      }
      controls={
        <>
          <ControlGroup title="Divergence angle">
            <Slider label="Angle between successive leaves" tex="\alpha" value={angle} onChange={(v) => setAngle(v)} min={0} max={360} step={0.01} decimals={2} unit="°" />
            <ButtonRow label="Angles to try">
              <Button size="sm" pressed={Math.abs(angle - GOLDEN_ANGLE_DEGREES) < 0.006} onClick={() => setAngle(GOLDEN_ANGLE_DEGREES)}>
                Golden 137.508°
              </Button>
              <Button size="sm" onClick={() => setAngle(EARLIER_ANGLE_DEGREES)}>
                0.618π = 111.24°
              </Button>
              <Button size="sm" onClick={() => setAngle(137.0)}>
                137°
              </Button>
              <Button size="sm" onClick={() => setAngle(138.0)}>
                138°
              </Button>
              <Button size="sm" onClick={() => setAngle(90)}>
                90°
              </Button>
              <Button size="sm" onClick={() => setAngle(120)}>
                120°
              </Button>
            </ButtonRow>
            <p className={shared.hintText}>Even half a degree away from the golden angle, spokes appear once there are enough leaves; at simple fractions of a turn (90°, 120°) the leaves stack on a few spokes.</p>
          </ControlGroup>
          <ControlGroup title="Plant">
            <Slider label="Number of leaves" value={count} onChange={(v) => setCount(Math.round(v))} min={1} max={160} step={1} decimals={0} hint="The project grows 32." />
            <Slider label="Growth time" value={timeShown} onChange={setTime} min={0} max={tMax} step={0.05} decimals={2} hint="The timeline: drag to scrub through the growth." />
            <Slider label="Growth rate" tex="r" value={growthRate} onChange={setGrowthRate} min={0.1} max={2} step={0.05} decimals={2} />
            <Slider label="Spawn rate" tex="s" value={spawnRate} onChange={setSpawnRate} min={0.05} max={1.5} step={0.05} decimals={2} unit="time units per leaf" />
          </ControlGroup>
          <ControlGroup title="Leaf shape (Bezier control points)">
            <Slider label="Width of the leaf" value={shape.aspect} onChange={setShapeKey('aspect')} min={0.25} max={1.2} step={0.01} decimals={2} hint="Height of the margin control points relative to the length; the project uses 2/3." />
            <Slider label="Margin control offset" value={shape.c2Offset} onChange={setShapeKey('c2Offset')} min={0.2} max={1.1} step={0.01} decimals={2} hint="x of the third margin control point; the project uses 0.6." />
            <Slider label="Vein bend limiter" value={shape.variance} onChange={setShapeKey('variance')} min={2} max={24} step={0.5} decimals={1} hint="The vein bends by f π / limiter; smaller means more bend. The project uses 12." />
            <Slider label="Randomness" value={randomness} onChange={setRandomness} min={0} max={1} step={0.01} decimals={2} hint="Scales the random bend f of each leaf's vein." />
            <ButtonRow>
              <Button size="sm" onClick={() => { setSeed((s) => s + 1); setNote('New random leaf bends and colours.'); }}>
                New random leaves
              </Button>
              <Button size="sm" onClick={() => { setShape(DEFAULT_SHAPE); setRandomness(1); setNote('Leaf shape reset to the project values.'); }}>
                Reset shape
              </Button>
            </ButtonRow>
            <Slider label="Preview growth stage" tex="g" value={previewG} onChange={setPreviewG} min={0.05} max={1} step={0.01} decimals={2} hint="Stage of the single leaf in the editor below the rosette." />
          </ControlGroup>
          <ControlGroup title="Drawing">
            <Toggle label="Fill with triangles" checked={triangulated} onChange={setTriangulated} hint="Each leaf is cut into n - 2 triangles by ear clipping and Delaunay flips." />
            <Toggle label="Show the triangle edges" checked={wireframe} onChange={setWireframe} />
            <Toggle label="Show Bezier control points" checked={controls} onChange={setControls} />
            <ButtonRow>
              <Button size="sm" icon="zoom-in" label="Zoom in" onClick={() => setZoom((z) => clamp(z * 1.25, 0.4, 8))} />
              <Button size="sm" icon="zoom-out" label="Zoom out" onClick={() => setZoom((z) => clamp(z / 1.25, 0.4, 8))} />
              <Button size="sm" icon="reset" label="Reset the view" onClick={resetView} />
            </ButtonRow>
          </ControlGroup>
        </>
      }
      footer={
        <>
          <p role="status" aria-live="polite" className={shared.hintText}>
            {note}
          </p>
          <p>
            The vein and the upper margin are cubic Bezier curves evaluated with de Casteljau&rsquo;s algorithm at 16 parameters; the lower margin mirrors the upper one and both are bent along the vein. A leaf sprouts at time <Formula tex={String.raw`i\,s`} /> and its growth stage is <Formula tex={String.raw`g = \log_{10}(r\,(t - i\,s) + 1)`} />, so growth slows as the leaf gets bigger; past <Formula tex="g = 1" /> it only scales up. The golden angle is hardest to approximate by fractions, so no two leaves ever line up.
          </p>
          <p className={shared.keys}>With the picture focused: <kbd>Space</kbd> play or pause, <kbd>+</kbd> <kbd>-</kbd> zoom, <kbd>0</kbd> reset the view. Drag to pan, scroll or pinch to zoom.</p>
        </>
      }
    />
  );
}

// ---- static picture shown before the explorer loads (rendered on the server) --------------------

/** A grown rosette of 32 leaves at the golden angle, as an SVG. */
export function Fallback() {
  const rand = mulberry32(7);
  const rows: { d: string; fill: string }[] = [];
  const shape = DEFAULT_SHAPE;
  const alpha = deg(GOLDEN_ANGLE_DEGREES);
  const items: { d: string; fill: string }[] = [];
  const k = 38;
  for (let i = 0; i < 32; i++) {
    const f = 2 * rand() - 1;
    const colour = `rgb(${Math.round(255 * 0.3 * rand())} ${Math.round(255 * (0.4 + 0.2 * rand()))} ${Math.round(255 * 0.1 * rand())})`;
    const g = 1.15 + 0.1 * Math.log10(1 + (31 - i));
    const leaf = buildLeaf(f, Math.min(g, 1), shape);
    const outline = mergeMargins(leaf.upper, leaf.lower);
    const tr = leafTransform(leaf, g, i, shape, alpha);
    const cos = Math.cos(tr.rotation);
    const sin = Math.sin(tr.rotation);
    const pts = outline.map((p) => {
      const x = (p[0] + tr.shift[0]) * tr.scale;
      const y = (p[1] + tr.shift[1]) * tr.scale;
      return `${(50 + k * (x * cos - y * sin)).toFixed(1)} ${(50 - k * (x * sin + y * cos)).toFixed(1)}`;
    });
    items.push({ d: `M${pts.join('L')}Z`, fill: colour });
  }
  rows.push(...items.reverse());
  return (
    <svg className={shared.fallbackSvg} viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" role="img" aria-label="A rosette of green leaves, each turned by the golden angle from the previous one">
      {rows.map((r, i) => (
        <path key={i} d={r.d} fill={r.fill} stroke="var(--stage-ink-muted)" strokeWidth="0.25" strokeOpacity="0.7" />
      ))}
    </svg>
  );
}
