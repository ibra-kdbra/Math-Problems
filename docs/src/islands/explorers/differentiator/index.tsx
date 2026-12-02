/**
 * Differentiator explorer: type a formula and see how the C++ program treats it. The stage shows the plot
 * of f, f', the Taylor polynomial and the tangent, and, one click away, the typeset results, the expression
 * tree with the derivation rule by rule, and the simplification rewrites. The calculus is a TypeScript port
 * of the project's parser, differentiator, simplifier and power-series arithmetic (see the other files in
 * this folder), so both give the same results.
 */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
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
  SERIES,
  Select,
  Slider,
  Stage,
  Toggle,
  useHiDPICanvas,
  useThemeColors,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import { TextField } from '../_shared/TextField';
import { StagePane, ViewSwitch } from '../_shared/StageView';
import { clamp, fromPx, short, type View2D } from '../_shared/plot';
import type { Node } from './expr';
import { ExprTree } from './ExprTree';
import { buildBase, buildDetails, functionsOf, typeset, type Base } from './model';
import { derivativeTex } from './printer';
import { parse } from './parser';
import { ruleInfo, type Rewrite } from './rules';
import { drawPlot, fitView, type Curve } from './plotDraw';
import { layoutTree } from './tree';
import styles from './differentiator.module.css';

export const meta: ExplorerMeta = {
  title: 'Differentiator explorer',
  summary: 'Type a formula in x to see its derivative, expression tree, rule-by-rule derivation, Taylor polynomial and tangent, plotted together.',
  aspect: '4 / 3',
};

const EXAMPLES: { id: string; label: string; formula: string; point: number; note: string }[] = [
  { id: 'trig', label: 'Trig mix', formula: 'sin(x) + cos(x^2) / 3', point: 0.7, note: 'The project’s trig example.' },
  { id: 'readme', label: 'Cubic', formula: '(x - 3)^2 * (7 - x) + x^2', point: 0, note: 'The README example.' },
  { id: 'xx', label: 'x^x', formula: 'x^x', point: 1, note: 'The general power rule.' },
  { id: 'atan', label: 'atan', formula: 'atan(x)', point: 0, note: 'An inverse function.' },
  { id: 'gauss', label: 'Gaussian', formula: 'exp(-x^2)', point: 0, note: 'The chain rule.' },
  { id: 'cbrt', label: 'Cube root', formula: 'x^(1/3)', point: 1, note: 'Exact fractions.' },
  { id: 'tan', label: 'tan', formula: 'tan(x)', point: 0.5, note: 'Poles in the plot.' },
  { id: 'dom', label: 'sqrt + ln', formula: 'sqrt(x) + ln(x)', point: 2, note: 'Domain edges.' },
];

const SPEC = {
  ink: '--stage-ink',
  muted: '--stage-ink-muted',
  grid: '--stage-grid',
  f: SERIES[0],
  d1: SERIES[1],
  taylor: SERIES[2],
  tangent: SERIES[3],
  d2: SERIES[4],
} as const;

type View = 'plot' | 'results' | 'derive' | 'simplify';
type TreeChoice = 'typed' | 'source' | 'raw' | 'result';
const MAX_STEPS = 40;
const VIEWS = [
  { id: 'plot', label: 'Plot' },
  { id: 'results', label: 'Results' },
  { id: 'derive', label: 'Steps' },
  { id: 'simplify', label: 'Simplify' },
] as const;

function ordinal(order: number) {
  return order === 1 ? 'first' : order === 2 ? 'second' : order === 3 ? 'third' : `${order}th`;
}

function StepView({ step, onActive, active }: { step: Rewrite; onActive: (n: Node | null) => void; active: boolean }) {
  const info = ruleInfo(step.rule);
  const parts = step.parts.map(([name, node]) => `${name} = ${typeset(node)}`).join(String.raw`,\quad `);
  const show = parts.length < 400 ? parts : '';
  return (
    <li
      className={styles.step}
      tabIndex={0}
      data-active={active || undefined}
      data-rule={step.rule}
      style={{ marginInlineStart: `${Math.min(step.depth, 6) * 0.75}rem` }}
      onMouseEnter={() => onActive(step.before)}
      onMouseLeave={() => onActive(null)}
      onFocus={() => onActive(step.before)}
      onBlur={() => onActive(null)}
    >
      <div className={styles.stepHead}>
        <p className={styles.stepTitle}>{info.title}</p>
        <span className={styles.stepRule}>
          <Formula tex={info.tex} />
        </span>
      </div>
      <div className={styles.stepMath}>
        <Formula tex={String.raw`\dfrac{d}{dx}\left[\,${typeset(step.before)}\,\right] = ${typeset(step.after)}`} />
      </div>
      {show && (
        <div className={styles.stepMath}>
          <Formula tex={show} />
        </div>
      )}
    </li>
  );
}

function SimplifyView({ step }: { step: Rewrite }) {
  const rules = [step.rule, ...step.also].map((r) => ruleInfo(r).title);
  return (
    <li className={styles.step} tabIndex={0} data-rule={step.rule}>
      <div className={styles.stepHead}>
        <p className={styles.stepTitle}>{rules.join(', ')}</p>
      </div>
      <div className={styles.stepMath}>
        <Formula tex={String.raw`${typeset(step.before)} \;\longrightarrow\; ${typeset(step.after)}`} />
      </div>
    </li>
  );
}

export default function DifferentiatorExplorer(_props: ExplorerProps) {
  const first = EXAMPLES[0]!;
  const [text, setText] = useState(first.formula);
  const [example, setExample] = useState<string | null>(first.id);
  const [dOrder, setDOrder] = useState(2);
  const [tOrder, setTOrder] = useState(5);
  const [point, setPoint] = useState(first.point);
  const [show, setShow] = useState({ f: true, d1: true, d2: false, taylor: true, tangent: true });
  const [view, setView] = useState<View>('plot');
  const [treeChoice, setTreeChoice] = useState<TreeChoice>('source');
  const [stepOrder, setStepOrder] = useState(1);
  const [showTrivial, setShowTrivial] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [highlight, setHighlight] = useState<Node | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);

  const deferred = useDeferredValue(text);
  const base = useMemo(() => buildBase(deferred, dOrder), [deferred, dOrder]);
  const goodRef = useRef<Base | null>(null);
  if (base.structure) goodRef.current = base;
  const good = goodRef.current;
  const details = useMemo(() => (good ? buildDetails(good, tOrder, point) : null), [good, tOrder, point]);
  const fns = useMemo(() => (good ? functionsOf(good) : null), [good]);
  const structure = good?.structure ?? null;

  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, get2d, metricsRef, metrics } = useHiDPICanvas();
  const theme = useThemeColors(SPEC);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const view2d = useRef<View2D>({ cx: first.point, cy: 0, sx: 80, sy: 80 });
  const fitted = useRef<Node | null>(null);

  // ---- plot -------------------------------------------------------------------------------
  const curves = useCallback((): Curve[] => {
    const t = themeRef.current;
    if (!fns || !details || !t.ready) return [];
    const c = t.colors;
    const out: Curve[] = [];
    if (show.d2 && fns.d2) out.push({ fn: fns.d2, color: c.d2.css, width: 1.5, dash: [2, 3] });
    if (show.tangent && details.tangentFn) out.push({ fn: details.tangentFn, color: c.tangent.css, width: 1.75, dash: [7, 4] });
    if (show.taylor) out.push({ fn: details.taylorFn, color: c.taylor.css, width: 2.25 });
    if (show.d1 && fns.d1) out.push({ fn: fns.d1, color: c.d1.css, width: 2 });
    if (show.f) out.push({ fn: fns.f, color: c.f.css, width: 2.75 });
    return out;
  }, [fns, details, show]);

  const draw = useCallback(() => {
    const ctx = get2d();
    const t = themeRef.current;
    const { width, height } = metricsRef.current;
    if (!ctx || !t.ready || width === 0) return;
    const c = t.colors;
    const pointValue = fns && details ? fns.f(details.expansion.point) : NaN;
    drawPlot(ctx, view2d.current, width, height, { grid: c.grid.css, axis: c.muted.css, label: c.muted.css, ink: c.ink.css }, curves(), details ? { x: details.expansion.point, y: pointValue, color: c.tangent.css } : null, cursor);
  }, [get2d, metricsRef, curves, fns, details, cursor]);

  const queued = useRef(0);
  const requestDraw = useCallback(() => {
    if (queued.current) return;
    queued.current = requestAnimationFrame(() => {
      queued.current = 0;
      draw();
    });
  }, [draw]);
  useEffect(() => () => cancelAnimationFrame(queued.current), []);

  // Fit the view to a new function (not to a changed point or order).
  useEffect(() => {
    const m = metricsRef.current;
    if (!fns || !structure || m.width === 0) return;
    if (fitted.current === structure.input) return;
    fitted.current = structure.input;
    view2d.current = fitView(fns.f, point, 4, m.width, m.height);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fns, structure, metrics.width, metrics.height]);

  useEffect(() => {
    draw();
  }, [draw, metrics, theme.colors, theme.scheme, view]);

  const refit = useCallback(() => {
    const m = metricsRef.current;
    if (!fns || m.width === 0) return;
    view2d.current = fitView(fns.f, point, 4, m.width, m.height);
    requestDraw();
  }, [fns, point, metricsRef, requestDraw]);

  // Pointer, wheel and keyboard control of the view.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const moved = useRef(0);
  const zoomAt = useCallback(
    (factor: number, px?: number, py?: number) => {
      const { width, height } = metricsRef.current;
      const ax = px ?? width / 2;
      const ay = py ?? height / 2;
      const v = view2d.current;
      const [wx, wy] = fromPx(v, width, height, ax, ay);
      v.sx = clamp(v.sx * factor, 1e-3, 1e7);
      v.sy = clamp(v.sy * factor, 1e-3, 1e7);
      v.cx = wx - (ax - width / 2) / v.sx;
      v.cy = wy + (ay - height / 2) / v.sy;
      requestDraw();
    },
    [metricsRef, requestDraw],
  );
  const pan = useCallback(
    (dxPx: number, dyPx: number) => {
      const v = view2d.current;
      v.cx -= dxPx / v.sx;
      v.cy += dyPx / v.sy;
      requestDraw();
    },
    [requestDraw],
  );

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved.current = 0;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      pinch.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const prev = pointers.current.get(e.pointerId);
    if (!prev) {
      const { width, height } = metricsRef.current;
      setCursor(fromPx(view2d.current, width, height, e.clientX - rect.left, 0)[0]);
      return;
    }
    const next = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, next);
    if (pointers.current.size === 1) {
      moved.current += Math.abs(next.x - prev.x) + Math.abs(next.y - prev.y);
      pan(next.x - prev.x, next.y - prev.y);
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      moved.current += 10;
      if (pinch.current > 0) zoomAt(distance / pinch.current, (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top);
      pinch.current = distance;
    }
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const wasTap = pointers.current.size === 1 && moved.current < 5 && e.type === 'pointerup';
    pointers.current.delete(e.pointerId);
    pinch.current = 0;
    if (wasTap) {
      const rect = e.currentTarget.getBoundingClientRect();
      const { width, height } = metricsRef.current;
      const x = fromPx(view2d.current, width, height, e.clientX - rect.left, 0)[0];
      setExample(null);
      setPoint(clamp(Number(x.toFixed(2)), -10, 10));
    }
  };
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - rect.left, e.clientY - rect.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [canvasRef, zoomAt]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const handled = {
      ArrowLeft: () => pan(40, 0),
      ArrowRight: () => pan(-40, 0),
      ArrowUp: () => pan(0, 40),
      ArrowDown: () => pan(0, -40),
      '+': () => zoomAt(1.2),
      '=': () => zoomAt(1.2),
      '-': () => zoomAt(1 / 1.2),
      '0': refit,
    }[e.key];
    if (handled) {
      e.preventDefault();
      handled();
    }
  };

  // ---- text results ----------------------------------------------------------------------------
  const resultRows = useMemo(() => {
    if (!structure) return [];
    const rows: { key: string; label: string; tex: string }[] = [];
    rows.push({ key: 'f', label: 'The function', tex: `f(x) = ${typeset(structure.input)}` });
    if (structure.simplified !== structure.input) rows.push({ key: 'fs', label: 'Simplified', tex: `f(x) = ${typeset(structure.simplified)}` });
    for (const stage of structure.stages) rows.push({ key: `d${stage.order}`, label: `Derivative ${stage.order}`, tex: `${derivativeTex(stage.order)} = ${typeset(stage.simplified)}` });
    return rows;
  }, [structure]);

  const stage = structure?.stages[Math.min(stepOrder, structure.stages.length) - 1] ?? null;
  const treeRoot: Node | null = !structure ? null : treeChoice === 'typed' ? structure.input : !stage ? structure.simplified : treeChoice === 'source' ? stage.source : treeChoice === 'raw' ? stage.raw : stage.simplified;
  const deriveSteps = useMemo(() => {
    if (!stage) return [] as Rewrite[];
    return stage.deriveSteps.filter((s) => showTrivial || !s.trivial).sort((a, b) => a.sequence - b.sequence);
  }, [stage, showTrivial]);
  const simplifySteps = useMemo(() => {
    if (!structure) return [] as Rewrite[];
    const steps = stage ? stage.simplifySteps : structure.inputSteps;
    return steps.filter((s) => showTrivial || !s.trivial);
  }, [structure, stage, showTrivial]);

  // ---- live values -----------------------------------------------------------------------------
  const a = details?.expansion.point ?? point;
  const probe = cursor ?? a + 1;
  const fProbe = fns ? fns.f(probe) : NaN;
  const tProbe = details ? details.taylorFn(probe) : NaN;
  const firstDerivative = structure?.stages[0];

  const taylorFormula = String.raw`T_n(x) = \sum_{k=0}^{n} \frac{f^{(k)}(a)}{k!}\,(x-a)^k`;
  const treeLabels: Record<TreeChoice, string> = {
    typed: 'As typed',
    source: stage && stage.order > 1 ? `Differentiated: f${'′'.repeat(Math.min(stage.order - 1, 3))}` : 'Differentiated: simplified f',
    raw: 'Derivative, before simplifying',
    result: 'Derivative, simplified',
  };
  const stageOptions = structure ? structure.stages.map((s) => ({ value: s.order, label: `Order ${s.order}` })) : [{ value: 1, label: 'Order 1' }];
  const onPlot = view === 'plot';
  const choose = (ex: (typeof EXAMPLES)[number]) => {
    setText(ex.formula);
    setPoint(ex.point);
    setExample(ex.id);
    setStepOrder(1);
    setHighlight(null);
  };

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <Stage
          label="The function, its derivative, the Taylor polynomial and the tangent"
          containerRef={stageRef}
          aspect="4 / 3"
          narrowAspect="4 / 5"
          snapshotName="differentiator-plot"
          snapshot={onPlot}
          toolbar={
            onPlot ? (
              <>
                <Button size="sm" variant="ghost" icon="zoom-in" label="Zoom in" onClick={() => zoomAt(1.25)} />
                <Button size="sm" variant="ghost" icon="zoom-out" label="Zoom out" onClick={() => zoomAt(1 / 1.25)} />
                <Button size="sm" variant="ghost" icon="reset" label="Fit the view" onClick={refit} />
              </>
            ) : undefined
          }
        >
          <div className={styles.plotBox} data-hidden={!onPlot || undefined}>
            <canvas
              ref={canvasRef}
              className={styles.canvas}
              role="img"
              tabIndex={0}
              aria-label="Plot of f, f prime, the Taylor polynomial and the tangent. Arrow keys pan, plus and minus zoom, zero fits the view."
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onPointerLeave={() => setCursor(null)}
              onDoubleClick={refit}
              onKeyDown={onKeyDown}
            />
          </div>
          {view === 'results' && (
            <StagePane label="Results, typeset" testId="differentiator-results">
              <dl className={styles.results}>
                {resultRows.map((row) => (
                  <div key={row.key + row.tex.slice(0, 24)} className={styles.resultRow}>
                    <dt className={styles.resultName}>{row.label}</dt>
                    <dd className={styles.resultBody} tabIndex={0} role="group" aria-label={`${row.label} (typeset)`}>
                      <Formula tex={row.tex} />
                    </dd>
                  </div>
                ))}
                {structure && details && (
                  <>
                    <div className={styles.resultRow}>
                      <dt className={styles.resultName}>Taylor, order {tOrder}</dt>
                      <dd className={styles.resultBody} tabIndex={0} role="group" aria-label="Taylor polynomial (typeset)">
                        <Formula tex={String.raw`T_{${tOrder}}(x) = ${details.polynomialTex}`} />
                      </dd>
                    </div>
                    <div className={styles.resultRow}>
                      <dt className={styles.resultName}>Tangent at a = {short(a, 4)}</dt>
                      <dd className={styles.resultBody} tabIndex={0} role="group" aria-label="Tangent line (typeset)">
                        {details.tangentTex ? <Formula tex={details.tangentTex} /> : <span className={styles.muted}>{details.tangentMessage}</span>}
                      </dd>
                    </div>
                  </>
                )}
              </dl>
              {structure?.omittedReason && <p className={styles.note}>Higher derivatives are left out: {structure.omittedReason}.</p>}
              {details && (
                <div className={styles.block}>
                  <h4 className={styles.blockTitle}>Taylor coefficients</h4>
                  <div className={styles.tableScroll}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th scope="col">k</th>
                          <th scope="col">
                            <Formula tex={String.raw`f^{(k)}(a)`} />
                          </th>
                          <th scope="col">
                            <Formula tex={String.raw`c_k = f^{(k)}(a)\,/\,k!`} />
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {details.coefficients.map((c) => (
                          <tr key={c.k}>
                            <td>{c.k}</td>
                            <td className={styles.num}>{short(c.derivative, 8)}</td>
                            <td className={styles.num}>{c.text}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </StagePane>
          )}
          {view === 'derive' && (
            <StagePane label="Expression tree and derivation">
              {structure && treeRoot && (
                <>
                  <div className={styles.block}>
                    <h4 className={styles.blockTitle}>{treeLabels[treeChoice]}</h4>
                    <ExprTree root={treeRoot} highlight={highlight} caption={treeLabels[treeChoice]} />
                  </div>
                  <div className={styles.block}>
                    <h4 className={styles.blockTitle}>
                      Rules for the {stage ? ordinal(stage.order) : 'first'} derivative ({deriveSteps.length})
                    </h4>
                    {deriveSteps.length === 0 ? (
                      <p className={styles.note}>The expression has no steps to show.</p>
                    ) : (
                      <ol className={styles.steps} aria-label="Differentiation rules in the order they are applied, outermost first">
                        {(showAll ? deriveSteps : deriveSteps.slice(0, MAX_STEPS)).map((s) => (
                          <StepView key={s.sequence} step={s} active={highlight === s.before} onActive={setHighlight} />
                        ))}
                      </ol>
                    )}
                    {deriveSteps.length > MAX_STEPS && (
                      <ButtonRow>
                        <Button size="sm" onClick={() => setShowAll(!showAll)}>
                          {showAll ? 'Show fewer steps' : `Show all ${deriveSteps.length} steps`}
                        </Button>
                      </ButtonRow>
                    )}
                    {stage && (
                      <div className={styles.resultBody} tabIndex={0} role="group" aria-label="The simplified derivative (typeset)">
                        <Formula tex={String.raw`\text{then simplified:}\quad ${derivativeTex(stage.order)} = ${typeset(stage.simplified)}`} />
                      </div>
                    )}
                  </div>
                </>
              )}
            </StagePane>
          )}
          {view === 'simplify' && (
            <StagePane label="Simplification rewrites">
              {structure && (
                <div className={styles.block}>
                  <h4 className={styles.blockTitle}>
                    {stage ? `Simplifying derivative ${stage.order}` : 'Simplifying the input'} ({simplifySteps.length})
                  </h4>
                  {simplifySteps.length === 0 ? (
                    <p className={styles.note}>Nothing to simplify: the expression is already in its canonical form.</p>
                  ) : (
                    <ol className={styles.steps} aria-label="Simplification rewrites, innermost first">
                      {(showAll ? simplifySteps : simplifySteps.slice(0, MAX_STEPS)).map((s) => (
                        <SimplifyView key={s.sequence} step={s} />
                      ))}
                    </ol>
                  )}
                  {simplifySteps.length > MAX_STEPS && (
                    <ButtonRow>
                      <Button size="sm" onClick={() => setShowAll(!showAll)}>
                        {showAll ? 'Show fewer rewrites' : `Show all ${simplifySteps.length} rewrites`}
                      </Button>
                    </ButtonRow>
                  )}
                </div>
              )}
            </StagePane>
          )}
        </Stage>
      }
      transport={<ViewSwitch label="View" items={VIEWS} value={view} onChange={setView} />}
      hud={
        onPlot
          ? [
              { label: 'Point a', value: a, decimals: 2 },
              { label: 'f(a)', value: details?.expansion.value ?? NaN, decimals: 4 },
              { label: 'f′(a)', value: details?.expansion.slope ?? NaN, decimals: 4 },
            ]
          : undefined
      }
      formulas={
        firstDerivative ? (
          <Formula tex={`${derivativeTex(1)} = ${typeset(firstDerivative.simplified)}`} />
        ) : (
          <Formula tex={String.raw`f'(x) = \lim_{h\to 0}\frac{f(x+h)-f(x)}{h}`} />
        )
      }
      legend={
        onPlot ? (
          <Legend
            label="Curves"
            items={[
              { color: `var(${SERIES[0]})`, label: 'f(x)' },
              { color: `var(${SERIES[1]})`, label: 'f′(x)' },
              { color: `var(${SERIES[2]})`, label: `Taylor, order ${tOrder}` },
              { color: `var(${SERIES[3]})`, label: 'Tangent at a', shape: 'dashed' },
              ...(show.d2 ? [{ color: `var(${SERIES[4]})`, label: 'f″(x)', shape: 'dashed' as const }] : []),
            ]}
          />
        ) : undefined
      }
      controls={
        <>
          <Presets
            items={EXAMPLES.map(({ id, label, formula, note }) => ({ id, label, hint: `${formula}: ${note}` }))}
            value={example}
            onChange={(id) => choose(EXAMPLES.find((x) => x.id === id)!)}
            label="Examples"
          />
          <PanelSection title="Formula">
            <TextField
              label="f(x) ="
              name="formula"
              value={text}
              onChange={(v) => {
                setText(v);
                setExample(null);
                setHighlight(null);
              }}
              error={base.error ? base.error.shown : null}
              hint="+ − * / ^, sin cos tan asin acos atan sinh cosh tanh exp ln sqrt, pi, e. Write 2*x, not 2x."
            />
          </PanelSection>
          <PanelSection title="Expansion">
            <Slider label="Expansion point" tex="a" value={point} onChange={(v) => { setExample(null); setPoint(v); }} min={-10} max={10} step={0.05} decimals={2} hint="Clicking the plot sets it too." />
            <Slider label="Taylor order" tex="n" value={tOrder} onChange={(v) => setTOrder(Math.round(v))} min={0} max={20} step={1} decimals={0} />
          </PanelSection>
          <PanelSection title="Curves" defaultOpen={false} summary="f, f′, T, tangent">
            <Toggle label="f(x)" checked={show.f} onChange={(v) => setShow({ ...show, f: v })} />
            <Toggle label="First derivative" checked={show.d1} onChange={(v) => setShow({ ...show, d1: v })} />
            <Toggle label="Second derivative" checked={show.d2} onChange={(v) => setShow({ ...show, d2: v })} />
            <Toggle label="Taylor polynomial" checked={show.taylor} onChange={(v) => setShow({ ...show, taylor: v })} />
            <Toggle label="Tangent" checked={show.tangent} onChange={(v) => setShow({ ...show, tangent: v })} />
          </PanelSection>
          <PanelSection title="Derivation" defaultOpen={false} summary={`order ${Math.min(stepOrder, structure?.stages.length ?? 1)} of ${dOrder}`}>
            <Slider label="Derivatives computed" value={dOrder} onChange={(v) => setDOrder(Math.round(v))} min={1} max={4} step={1} decimals={0} hint="Each order is simplified before the next." />
            <Select label="Derivative shown" value={Math.min(stepOrder, structure?.stages.length ?? 1)} options={stageOptions} onChange={setStepOrder} />
            <Select
              label="Expression tree"
              value={treeChoice}
              options={(['typed', 'source', 'raw', 'result'] as const).map((id) => ({ value: id, label: treeLabels[id] }))}
              onChange={setTreeChoice}
            />
            <Toggle label="Show trivial steps" checked={showTrivial} onChange={setShowTrivial} hint="Constants, x′ = 1, reordering." />
          </PanelSection>
        </>
      }
      readouts={
        <Readouts label="Values at the cursor">
          <Readout label={cursor === null ? 'f at a + 1' : 'f at the cursor'} tex="f(x)" value={fProbe} decimals={5} note={`x = ${short(probe, 4)}`} />
          <Readout label="Taylor polynomial" tex="T_n(x)" value={tProbe} decimals={5} />
          <Readout label="Taylor error" tex="|f - T_n|" value={Math.abs(fProbe - tProbe)} decimals={6} />
        </Readouts>
      }
      model={
        <>
          <Formula tex={taylorFormula} display />
          <Formula tex={String.raw`y = f(a) + f'(a)\,(x-a)`} display />
        </>
      }
      about="Each formula is parsed into an interned tree, differentiated by the C++ rules, simplified bottom-up and differentiated again. Taylor coefficients come from power-series arithmetic on the original formula, so high orders stay cheap."
      keys={[
        { keys: 'Drag', action: 'Pan the plot' },
        { keys: ['Scroll', 'Pinch'], action: 'Zoom' },
        { keys: 'Click', action: 'Move the point a' },
        { keys: ['←', '→', '↑', '↓'], action: 'Pan (plot focused)' },
        { keys: ['+', '-'], action: 'Zoom' },
        { keys: '0', action: 'Fit the view' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

// ---- Static picture shown before the explorer loads (rendered on the server) -------------------

/** The expression tree of the default formula, as an SVG. Deterministic, so it needs no JavaScript. */
export function Fallback() {
  const parsed = parse('sin(x) + cos(x^2) / 3');
  if (!parsed.expression) return null;
  const layout = layoutTree(parsed.expression);
  const dx = 11;
  const dy = 16;
  const width = (layout.slots - 1) * dx + 20;
  const height = (layout.levels - 1) * dy + 20;
  const px = (x: number) => 10 + x * dx;
  const py = (y: number) => 10 + y * dy;
  return (
    <svg className={styles.fallbackSvg} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Expression tree of sin(x) + cos(x^2) / 3">
      <g stroke="var(--stage-ink-muted)" strokeWidth={0.6} strokeOpacity={0.7}>
        {layout.items.map((item) =>
          item.parent < 0 ? null : <line key={item.index} x1={px(layout.items[item.parent]!.x)} y1={py(layout.items[item.parent]!.y)} x2={px(item.x)} y2={py(item.y)} />,
        )}
      </g>
      <g fontFamily="var(--font-mono)" fontSize={4.5} textAnchor="middle" dominantBaseline="central">
        {layout.items.map((item) => (
          <g key={item.index} transform={`translate(${px(item.x)} ${py(item.y)})`}>
            <circle r={5.2} fill="var(--color-surface)" stroke={item.kind === 'operator' ? 'var(--domain-1)' : item.kind === 'function' ? 'var(--domain-3)' : 'var(--stage-ink-muted)'} strokeWidth={0.8} />
            <text fill="var(--stage-ink)">{item.label.length > 3 ? item.label.slice(0, 3) : item.label}</text>
          </g>
        ))}
      </g>
    </svg>
  );
}
