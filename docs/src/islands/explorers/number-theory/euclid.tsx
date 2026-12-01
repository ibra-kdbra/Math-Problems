import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, ButtonRow, ControlGroup, ExplorerFrame, Formula, SERIES, Stage, Transport, useAnimationLoop, usePlayback } from '../../kit';
import algo from '../_algo/algo.module.css';
import { useDrawn } from '../_algo/useDrawn';
import { extendedEuclid, modInverse, type EuclidRow } from './nt';
import { INT64_MAX, ModeTabs, SUMMARY, TITLE, parseBig, type ModeProps } from './common';
import styles from './nt.module.css';
import { Scroller } from '../_algo/Scroller';

const SPEC = { ink: '--stage-ink', muted: '--stage-ink-muted', edge: '--stage-edge', s0: SERIES[0], s1: SERIES[1], s2: SERIES[2], s3: SERIES[3], s4: SERIES[4], s5: SERIES[5], s6: SERIES[6], s7: SERIES[7] } as const;
const SERIES_KEYS = ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7'] as const;
const MAX_DRAW = 5000n;

const EXAMPLES: { id: string; a: string; b: string; note: string }[] = [
  { id: 'classic', a: '99', b: '78', note: 'gcd 3, Bezout 99 · (−11) + 78 · 14 = 3' },
  { id: 'fibonacci', a: '233', b: '144', note: 'consecutive Fibonacci numbers: the slowest case, every quotient is 1' },
  { id: 'coprime', a: '240', b: '17', note: 'coprime, so 17 has an inverse modulo 240' },
  { id: 'rect', a: '1071', b: '462', note: 'the classic pair, gcd 21' },
];

export function EuclidMode({ mode, setMode }: ModeProps) {
  const [aText, setAText] = useState('99');
  const [bText, setBText] = useState('78');
  const [exampleId, setExampleId] = useState<string | null>('classic');
  const playback = usePlayback({ autoplay: false });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pa = parseBig(aText, 0n, INT64_MAX, 'a');
  const pb = parseBig(bText, 0n, INT64_MAX, 'b');
  const error = pa.error ?? pb.error;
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
    { running: playback.playing, target: stageRef },
  );

  const { ref } = useDrawn(
    SPEC,
    (ctx, w, h, c) => {
      if (!result || result.a === 0n || result.b === 0n || result.a > MAX_DRAW || result.b > MAX_DRAW) {
        ctx.fillStyle = c.muted.css;
        ctx.font = '13px Inter Variable, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(result && result.a > 0n && result.b > 0n ? 'The rectangle is too large to draw; the table is exact.' : 'Enter two positive numbers.', w / 2, h / 2);
        return;
      }
      const A = Number(result.a);
      const B = Number(result.b);
      const pad = 18;
      const scale = Math.min((w - 2 * pad) / A, (h - 2 * pad) / B);
      const ox = (w - A * scale) / 2;
      const oy = (h - B * scale) / 2;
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
        const bigEnough = side * scale > 26;
        if (bigEnough && q > 0) {
          ctx.fillStyle = c.ink.css;
          ctx.font = `600 ${Math.min(16, Math.max(10, side * scale * 0.22))}px JetBrains Mono Variable, ui-monospace, monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const sx = rw >= rh ? x : x;
          const sy = y;
          ctx.fillText(`${side}`, ox + (sx + side / 2) * scale, oy + (sy + side / 2) * scale);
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
    },
    [result, shown],
  );

  const inverse = result && result.b > 1n ? modInverse(result.a, result.b) : null;
  const done = result !== null && shown >= total;
  const row: EuclidRow | undefined = result?.rows[Math.min(shown, total) - 1];

  const pick = (e: (typeof EXAMPLES)[number]) => {
    setAText(e.a);
    setBText(e.b);
    setExampleId(e.id);
  };

  return (
    <ExplorerFrame
      title={TITLE}
      summary={SUMMARY}
      actions={<ModeTabs mode={mode} setMode={setMode} />}
      formulas={
        <>
          <Scroller className={algo.formulaStack} label="Formula, scrollable">
            <p className={algo.formulaCaption}>Euclid&rsquo;s algorithm</p>
            <Formula tex={String.raw`\gcd(a,b)=\gcd(b,\ a \bmod b),\qquad a_i=q_i\,b_i+r_i`} display />
          </Scroller>
          <Scroller className={algo.formulaStack} label="Formula, scrollable">
            <p className={algo.formulaCaption}>Bezout coefficients (extended Euclid)</p>
            <Formula tex={String.raw`r_i = a\,s_i + b\,t_i,\qquad s_{i+1}=s_{i-1}-q_i s_i,\ \ t_{i+1}=t_{i-1}-q_i t_i`} display />
            {result && <Formula tex={String.raw`${result.a}\cdot(${done ? result.x : '\\ ?'}) + ${result.b}\cdot(${done ? result.y : '\\ ?'}) = ${done ? result.gcd : '\\ ?'}`} display />}
          </Scroller>
        </>
      }
      stage={
        <Stage label="The rectangle a by b cut into squares by Euclid's divisions" containerRef={stageRef} aspect="4 / 3" narrowAspect="1 / 1" snapshotName="euclid-squares">
          <canvas ref={ref} className={algo.canvas} role="img" aria-label="The a by b rectangle tiled with squares: each division of Euclid's algorithm cuts q squares of side equal to the divisor." />
        </Stage>
      }
      transport={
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
      }
      readouts={
        <>
          {error && (
            <p className={`${algo.status} ${algo.statusBad}`} role="alert">
              {error}
            </p>
          )}
          {result && (
            <>
              <Scroller className={algo.tableWrap} label="Table, scrollable">
                <table className={algo.table} data-testid="euclid-table">
                  <caption>Division steps (step {Math.min(shown, total)} of {total})</caption>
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
              <dl className={styles.facts}>
                <div><dt>gcd(a, b)</dt><dd data-testid="euclid-gcd">{done ? String(result.gcd) : '…'}</dd></div>
                <div><dt>Bezout x, y</dt><dd data-testid="euclid-bezout">{done ? `${result.x}, ${result.y}` : '…'}</dd></div>
                <div><dt>Identity</dt><dd>{done ? (result.a * result.x + result.b * result.y === result.gcd ? 'holds' : 'fails') : '…'}</dd></div>
                <div><dt>Inverse of a mod b</dt><dd data-testid="euclid-inverse">{done ? (inverse !== null ? String(inverse) : result.b <= 1n ? 'n/a' : 'none (gcd ≠ 1)') : '…'}</dd></div>
              </dl>
            </>
          )}
        </>
      }
      controls={
        <>
          <ControlGroup title="Numbers">
            <div className={algo.field}>
              <label className={algo.fieldLabel} htmlFor="nt-a">a</label>
              <input id="nt-a" className={algo.input} inputMode="numeric" value={aText} onChange={(e) => { setAText(e.target.value); setExampleId(null); }} aria-invalid={!!pa.error} autoComplete="off" spellCheck={false} />
            </div>
            <div className={algo.field}>
              <label className={algo.fieldLabel} htmlFor="nt-b">b</label>
              <input id="nt-b" className={algo.input} inputMode="numeric" value={bText} onChange={(e) => { setBText(e.target.value); setExampleId(null); }} aria-invalid={!!pb.error} autoComplete="off" spellCheck={false} />
            </div>
            <ButtonRow>
              <Button size="sm" onClick={() => setShown(total)}>Show all steps</Button>
              <Button size="sm" onClick={() => { const t = aText; setAText(bText); setBText(t); }}>Swap a and b</Button>
            </ButtonRow>
            <p className={algo.note}>Whole numbers from 0 to 2<sup>63</sup> &minus; 1, exact (BigInt), as in the application.</p>
          </ControlGroup>
          <ControlGroup title="Examples">
            <div className={algo.presets} role="group" aria-label="Examples">
              {EXAMPLES.map((e) => (
                <button key={e.id} type="button" className={algo.presetButton} aria-pressed={exampleId === e.id} onClick={() => pick(e)}>
                  <span className={algo.presetName}>gcd({e.a}, {e.b})</span>
                  <span className={algo.presetNote}>{e.note}</span>
                </button>
              ))}
            </div>
          </ControlGroup>
        </>
      }
      footer={
        <p>
          Each division cuts <Formula tex="q_i" /> squares of side <Formula tex="b_i" /> from the rectangle that is left; the side of the last squares is the gcd. The number of divisions is at most about <Formula tex={String.raw`\log_\varphi \min(a,b)`} /> (Lam&eacute;), attained by consecutive Fibonacci numbers.
        </p>
      }
    />
  );
}
