import { useEffect, useMemo, useRef, useState } from 'react';
import { ControlGroup, ExplorerFrame, Formula, Transport, useAnimationLoop, usePlayback } from '../../kit';
import algo from '../_algo/algo.module.css';
import { modPowSteps } from './nt';
import { INT64_MAX, ModeTabs, SUMMARY, TITLE, parseBig, type ModeProps } from './common';
import styles from './nt.module.css';
import { Scroller } from '../_algo/Scroller';

const EXAMPLES = [
  { id: 'small', b: '7', e: '560', m: '561', note: '561 is the smallest Carmichael number: a^560 = 1 mod 561 for every a coprime to it, though 561 = 3 \u00b7 11 \u00b7 17 is not prime' },
  { id: 'fermat', b: '2', e: '1000', m: '1000003', note: '2^1000 mod the prime 1000003' },
  { id: 'big', b: '123456789', e: '987654321987654321', m: '1000000007', note: 'a 60-bit exponent needs only 60 squarings' },
];

export function PowerMode({ mode, setMode }: ModeProps) {
  const [bText, setBText] = useState('7');
  const [eText, setEText] = useState('560');
  const [mText, setMText] = useState('561');
  const [exampleId, setExampleId] = useState<string | null>('small');
  const playback = usePlayback({ autoplay: false });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pb = parseBig(bText, -INT64_MAX, INT64_MAX, 'The base');
  const pe = parseBig(eText, 0n, INT64_MAX, 'The exponent');
  const pm = parseBig(mText, 1n, INT64_MAX, 'The modulus');
  const error = pb.error ?? pe.error ?? pm.error;
  const result = useMemo(() => (pb.value !== null && pe.value !== null && pm.value !== null ? modPowSteps(pb.value, pe.value, pm.value) : null), [pb.value, pe.value, pm.value]);
  const total = result?.steps.length ?? 0;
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
      if (clock.current < 0.8) return;
      clock.current = 0;
      setShown((s) => {
        if (s + 1 >= total) playback.setPlaying(false);
        return Math.min(total, s + 1);
      });
    },
    { running: playback.playing, target: stageRef },
  );
  const done = shown >= total;
  const naive = useMemo(() => {
    if (!result || pb.value === null || pe.value === null || pm.value === null || pe.value > 200000n) return null;
    let r = 1n % pm.value;
    const base = ((pb.value % pm.value) + pm.value) % pm.value;
    for (let i = 0n; i < pe.value; i++) r = (r * base) % pm.value;
    return r;
  }, [result, pb.value, pe.value, pm.value]);
  const visible = result?.steps.slice(0, shown) ?? [];
  const bits = result?.bits ?? '';
  const current = shown - 1;

  return (
    <ExplorerFrame
      title={TITLE}
      summary={SUMMARY}
      actions={<ModeTabs mode={mode} setMode={setMode} />}
      formulas={
        <>
          <Scroller className={algo.formulaStack} label="Formula, scrollable">
            <p className={algo.formulaCaption}>Square and multiply</p>
            <Formula tex={String.raw`a^{e}=\prod_{i:\ e_i=1} a^{2^i},\qquad a^{2^{i+1}}=\bigl(a^{2^i}\bigr)^2`} display />
          </Scroller>
          <Scroller className={algo.formulaStack} label="Formula, scrollable">
            <p className={algo.formulaCaption}>Cost</p>
            <Formula tex={String.raw`\lfloor\log_2 e\rfloor+1\ \text{squarings, at most as many multiplications}`} display />
            {result && done && <Formula tex={`${pb.value}^{${pe.value}} \\equiv ${result.value} \\pmod{${pm.value}}`} display />}
          </Scroller>
        </>
      }
      stage={
        <div ref={stageRef} className={styles.stage} data-testid="power-stage">
          <p className={styles.stageHint}>
            Exponent in binary, lowest bit first. Each step squares the base; where the bit is 1 the base is also multiplied into the result.
          </p>
          <ol className={styles.bits} aria-label="Bits of the exponent, lowest first">
            {[...bits].reverse().map((bit, i) => (
              <li key={i} data-bit={bit} data-state={i === current ? 'current' : i < shown ? 'done' : 'todo'}>
                <span className={styles.bitIndex}>2<sup>{i}</sup></span>
                <span className={styles.bitValue}>{bit}</span>
              </li>
            ))}
          </ol>
          <div className={styles.ladder} data-testid="power-ladder">
            <table className={styles.steps}>
              <caption className={algo.srOnly}>Square-and-multiply steps</caption>
              <thead>
                <tr>
                  <th scope="col">bit</th>
                  <th scope="col">base before</th>
                  <th scope="col">result after</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((s) => (
                  <tr key={s.bit} data-multiplied={s.set} data-current={s.bit === current || undefined}>
                    <th scope="row">{s.bit}: {s.set ? '1' : '0'}</th>
                    <td>{String(s.base)}</td>
                    <td>{String(s.result)}{s.set ? ' \u2190 multiplied' : ''}</td>
                  </tr>
                ))}
                {total === 0 && (
                  <tr>
                    <td colSpan={3}>Exponent 0: the empty product, result = 1 mod m.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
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
          subject="exponentiation"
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
            <dl className={styles.facts}>
              <div><dt>Result</dt><dd data-testid="power-result">{done ? String(result.value) : '…'}</dd></div>
              <div><dt>Squarings</dt><dd>{result.steps.length}</dd></div>
              <div><dt>Multiplications</dt><dd>{result.steps.filter((s) => s.set).length}</dd></div>
              <div><dt>Check by repeated product</dt><dd>{naive === null ? 'exponent too large' : naive === result.value ? 'agrees' : 'differs'}</dd></div>
            </dl>
          )}
        </>
      }
      controls={
        <>
          <ControlGroup title={'Compute a\u1d49 mod m'}>
            <div className={algo.field}>
              <label className={algo.fieldLabel} htmlFor="mp-b">Base a</label>
              <input id="mp-b" className={algo.input} inputMode="numeric" value={bText} onChange={(e) => { setBText(e.target.value); setExampleId(null); }} aria-invalid={!!pb.error} autoComplete="off" spellCheck={false} />
            </div>
            <div className={algo.field}>
              <label className={algo.fieldLabel} htmlFor="mp-e">Exponent e</label>
              <input id="mp-e" className={algo.input} inputMode="numeric" value={eText} onChange={(e) => { setEText(e.target.value); setExampleId(null); }} aria-invalid={!!pe.error} autoComplete="off" spellCheck={false} />
            </div>
            <div className={algo.field}>
              <label className={algo.fieldLabel} htmlFor="mp-m">Modulus m</label>
              <input id="mp-m" className={algo.input} inputMode="numeric" value={mText} onChange={(e) => { setMText(e.target.value); setExampleId(null); }} aria-invalid={!!pm.error} autoComplete="off" spellCheck={false} />
            </div>
          </ControlGroup>
          <ControlGroup title="Examples">
            <div className={algo.presets} role="group" aria-label="Examples">
              {EXAMPLES.map((e) => (
                <button key={e.id} type="button" className={algo.presetButton} aria-pressed={exampleId === e.id} onClick={() => { setBText(e.b); setEText(e.e); setMText(e.m); setExampleId(e.id); }}>
                  <span className={algo.presetName}>{e.b}^{e.e} mod {e.m}</span>
                  <span className={algo.presetNote}>{e.note}</span>
                </button>
              ))}
            </div>
          </ControlGroup>
        </>
      }
      footer={
        <p>
          Exact for any 64-bit modulus (BigInt): the application forms its products in 128 bits for the same reason. The base is reduced into <Formula tex={String.raw`[0,m)`} /> first, so negative bases work.
        </p>
      }
    />
  );
}
