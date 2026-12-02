import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, ButtonRow, Formula, PanelSection, Presets, Readout, Readouts, SERIES, Stage, Transport, useAnimationLoop, usePlayback, type ThemeColor } from '../../kit';
import algo from '../_algo/algo.module.css';
import { DrawnCanvas } from '../_algo/DrawnCanvas';
import { fitPlot } from '../_algo/layout';
import { NumberField } from '../_algo/NumberField';
import { Scroller } from '../_algo/Scroller';
import { extendedEuclid, modInverse, type EuclidRow } from './nt';
import { FULL_SCREEN, INT64_MAX, parseBig, type ModeParts } from './common';

const SPEC = { ink: '--stage-ink', muted: '--stage-ink-muted', edge: '--stage-edge', s0: SERIES[0], s1: SERIES[1], s2: SERIES[2], s3: SERIES[3], s4: SERIES[4], s5: SERIES[5], s6: SERIES[6], s7: SERIES[7] } as const;
const SERIES_KEYS = ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7'] as const;
const MAX_DRAW = 5000n;

const EXAMPLES: { id: string; a: string; b: string; note: string }[] = [
  { id: 'classic', a: '99', b: '78', note: 'gcd 3, with 99·(−11) + 78·14 = 3.' },
  { id: 'fibonacci', a: '233', b: '144', note: 'Consecutive Fibonacci numbers: the slowest case.' },
  { id: 'coprime', a: '240', b: '17', note: 'Coprime, so 17 has an inverse modulo 240.' },
  { id: 'rect', a: '1071', b: '462', note: 'The classic pair, gcd 21.' },
];

export function useEuclid(active: boolean): ModeParts {
  const [aText, setAText] = useState('99');
  const [bText, setBText] = useState('78');
  const [exampleId, setExampleId] = useState<string | null>('classic');
  const playback = usePlayback({ autoplay: false });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pa = parseBig(aText, 0n, INT64_MAX, 'a');
  const pb = parseBig(bText, 0n, INT64_MAX, 'b');
  const result = useMemo(() => (pa.value !== null && pb.value !== null ? extendedEuclid(pa.value, pb.value) : null), [pa.value, pb.value]);
  const total = result?.rows.length ?? 0;
  const [shown, setShown] = useState(total);
  useEffect(() => {
    setShown(total);
    playback.setPlaying(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);
  const clock = useRef(0);
  useAnimationLoop(
    ({ dt }) => {
      clock.current += dt * playback.speedRef.current;
      if (clock.current < 1) return;
      clock.current = 0;
      setShown((s) => {
        if (s + 1 >= total) playback.setPlaying(false);
        return Math.min(total, s + 1);
      });
    },
    { running: playback.playing && active, target: stageRef },
  );

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number, c: Record<keyof typeof SPEC, ThemeColor>) => {
    if (!result || result.a === 0n || result.b === 0n || result.a > MAX_DRAW || result.b > MAX_DRAW) {
      ctx.fillStyle = c.muted.css;
      ctx.font = '14px Inter Variable, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(result && result.a > 0n && result.b > 0n ? 'The rectangle is too large to draw; the table is exact.' : 'Enter two positive numbers.', w / 2, h / 2);
      return;
    }
    const A = Number(result.a);
    const B = Number(result.b);
    const box = fitPlot(w, h, A / B, { left: 16, right: 16, top: 16, bottom: 16, hud: 3 });
    const scale = box.w / A;
    const ox = box.x;
    const oy = box.y;
    let x = 0;
    let y = 0;
    let rw = A;
    let rh = B;
    ctx.lineWidth = 1;
    ctx.strokeStyle = c.edge.css;
    ctx.strokeRect(ox + 0.5, oy + 0.5, A * scale, B * scale);
    for (let i = 0; i < Math.min(shown, result.rows.length); i++) {
      const row = result.rows[i]!;
      const side = Math.min(rw, rh);
      const q = Number(row.q);
      const col = c[SERIES_KEYS[i % 8]!];
      for (let k = 0; k < q; k++) {
        const sx = rw >= rh ? x + k * side : x;
        const sy = rw >= rh ? y : y + k * side;
        ctx.fillStyle = col.alpha(0.55);
        ctx.fillRect(ox + sx * scale, oy + sy * scale, side * scale, side * scale);
        ctx.strokeStyle = col.css;
        ctx.strokeRect(ox + sx * scale + 0.5, oy + sy * scale + 0.5, side * scale - 1, side * scale - 1);
      }
      if (side * scale > 36 && q > 0) {
        ctx.fillStyle = c.ink.css;
        ctx.font = `600 ${Math.min(18, Math.max(12, side * scale * 0.22))}px JetBrains Mono Variable, ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${side}`, ox + (x + side / 2) * scale, oy + (y + side / 2) * scale);
      }
      if (rw >= rh) {
        x += q * side;
        rw -= q * side;
      } else {
        y += q * side;
        rh -= q * side;
      }
    }
    if (shown < result.rows.length && rw > 0 && rh > 0) {
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = c.ink.css;
      ctx.strokeRect(ox + x * scale + 0.5, oy + y * scale + 0.5, rw * scale - 1, rh * scale - 1);
      ctx.setLineDash([]);
    }
  };

  const inverse = result && result.b > 1n ? modInverse(result.a, result.b) : null;
  const done = result !== null && shown >= total;
  const row: EuclidRow | undefined = result?.rows[Math.min(shown, total) - 1];
  const pick = (e: (typeof EXAMPLES)[number]) => {
    setAText(e.a);
    setBText(e.b);
    setExampleId(e.id);
  };
  const edit = (set: (v: string) => void) => (v: string) => {
    set(v);
    setExampleId(null);
  };

  return {
    stage: (
      <Stage key="euclid" label="The rectangle a by b cut into squares by Euclid's divisions" containerRef={stageRef} aspect="4 / 3" narrowAspect="4 / 5" snapshotName="euclid-squares">
        <DrawnCanvas
          spec={SPEC}
          draw={draw}
          deps={[result, shown]}
          label="The a by b rectangle tiled with squares: each division of Euclid's algorithm cuts q squares of side equal to the divisor."
        />
      </Stage>
    ),
    transport: (
      <Transport
        playing={playback.playing}
        onPlayPause={() => {
          if (!playback.playing && shown >= total) setShown(0);
          playback.toggle();
        }}
        onStep={() => setShown(Math.min(total, shown + 1))}
        onReset={() => setShown(0)}
        speed={playback.speed}
        onSpeedChange={playback.setSpeed}
        subject="algorithm"
      />
    ),
    hud: [
      { label: 'gcd(a, b)', value: <span data-testid="euclid-gcd">{result && done ? String(result.gcd) : '…'}</span> },
      { label: 'Bezout x, y', value: <span data-testid="euclid-bezout">{result && done ? `${result.x}, ${result.y}` : '…'}</span> },
      { label: 'Step', value: `${Math.min(shown, total)} of ${total}` },
    ],
    formulas: (
      <Formula
        tex={
          result && done
            ? String.raw`\gcd(a,b)=\gcd(b,\ a \bmod b),\qquad ${result.a}\cdot(${result.x}) + ${result.b}\cdot(${result.y}) = ${result.gcd}`
            : String.raw`\gcd(a,b)=\gcd(b,\ a \bmod b),\qquad a_i=q_i\,b_i+r_i`
        }
      />
    ),
    controls: (
      <>
        <Presets label="Examples" items={EXAMPLES.map((e) => ({ id: e.id, label: `${e.a}, ${e.b}`, hint: e.note }))} value={exampleId} onChange={(id) => pick(EXAMPLES.find((e) => e.id === id)!)} />
        <PanelSection title="Numbers">
          <NumberField id="nt-a" label="a" value={aText} onChange={edit(setAText)} error={pa.error} />
          <NumberField id="nt-b" label="b" value={bText} onChange={edit(setBText)} error={pb.error} hint="Whole numbers from 0 to 2⁶³ − 1, exact." />
          <ButtonRow>
            <Button size="sm" onClick={() => setShown(total)}>
              Show all steps
            </Button>
            <Button
              size="sm"
              onClick={() => {
                const t = aText;
                setAText(bText);
                setBText(t);
                setExampleId(null);
              }}
            >
              Swap a and b
            </Button>
          </ButtonRow>
        </PanelSection>
      </>
    ),
    readouts: result ? (
      <>
        <Readouts label="Euclid">
          <Readout label="Identity" value={done ? (result.a * result.x + result.b * result.y === result.gcd ? 'holds' : 'fails') : '…'} />
          <Readout label="Inverse of a mod b" value={<span data-testid="euclid-inverse">{done ? (inverse !== null ? String(inverse) : result.b <= 1n ? 'n/a' : 'none (gcd ≠ 1)') : '…'}</span>} />
        </Readouts>
        <Scroller className={algo.tableWrap} label="Division steps, scrollable">
          <table className={algo.table} data-testid="euclid-table">
            <caption>
              Division steps (step {Math.min(shown, total)} of {total})
            </caption>
            <thead>
              <tr>
                <th scope="col">i</th>
                <th scope="col">a</th>
                <th scope="col">b</th>
                <th scope="col">q</th>
                <th scope="col">r</th>
                <th scope="col">s</th>
                <th scope="col">t</th>
              </tr>
            </thead>
            <tbody>
              {result.rows.slice(0, shown).map((r) => (
                <tr key={r.i} data-current={r === row || undefined}>
                  <th scope="row">{r.i}</th>
                  <td>{String(r.a)}</td>
                  <td>{String(r.b)}</td>
                  <td>{String(r.q)}</td>
                  <td>{String(r.r)}</td>
                  <td>{String(r.s)}</td>
                  <td>{String(r.t)}</td>
                </tr>
              ))}
              {total === 0 && (
                <tr>
                  <td colSpan={7}>b = 0: no division is needed, gcd(a, 0) = a.</td>
                </tr>
              )}
            </tbody>
          </table>
        </Scroller>
      </>
    ) : undefined,
    model: (
      <>
        <p className={algo.formulaCaption}>Bezout coefficients (extended Euclid)</p>
        <Scroller className={algo.formulaRow} label="Formula, scrollable">
          <Formula tex={String.raw`r_i = a\,s_i + b\,t_i,\qquad s_{i+1}=s_{i-1}-q_i s_i,\ \ t_{i+1}=t_{i-1}-q_i t_i`} display />
        </Scroller>
        <p className={algo.formulaCaption}>Number of divisions</p>
        <Scroller className={algo.formulaRow} label="Formula, scrollable">
          <Formula tex={String.raw`\le\log_\varphi\min(a,b)\quad(\text{Lam\'e})`} display />
        </Scroller>
      </>
    ),
    about: 'Each division cuts q squares of side b from the rectangle that is left; the side of the last squares is the gcd. The number of divisions is largest for consecutive Fibonacci numbers.',
    keys: [FULL_SCREEN],
  };
}
