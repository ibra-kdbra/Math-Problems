import { useEffect, useMemo, useRef, useState } from 'react';
import { Formula, PanelSection, Presets, Readout, Readouts, Stage, Transport, useAnimationLoop, usePlayback } from '../../kit';
import algo from '../_algo/algo.module.css';
import { HtmlStage } from '../_algo/HtmlStage';
import { NumberField } from '../_algo/NumberField';
import { Scroller } from '../_algo/Scroller';
import { modPowSteps } from './nt';
import { FULL_SCREEN, INT64_MAX, parseBig, type ModeParts } from './common';
import styles from './nt.module.css';

const EXAMPLES = [
  { id: 'small', label: '7^560', b: '7', e: '560', m: '561', note: '561 = 3·11·17 is the smallest Carmichael number: 7⁵⁶⁰ ≡ 1.' },
  { id: 'fermat', label: '2^1000', b: '2', e: '1000', m: '1000003', note: '2¹⁰⁰⁰ modulo the prime 1000003.' },
  { id: 'big', label: 'Large', b: '123456789', e: '987654321987654321', m: '1000000007', note: 'A 60-bit exponent needs only 60 squarings.' },
];

export function usePower(active: boolean): ModeParts {
  const [bText, setBText] = useState('7');
  const [eText, setEText] = useState('560');
  const [mText, setMText] = useState('561');
  const [exampleId, setExampleId] = useState<string | null>('small');
  const playback = usePlayback({ autoplay: false });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pb = parseBig(bText, -INT64_MAX, INT64_MAX, 'The base');
  const pe = parseBig(eText, 0n, INT64_MAX, 'The exponent');
  const pm = parseBig(mText, 1n, INT64_MAX, 'The modulus');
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
    { running: playback.playing && active, target: stageRef },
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
  const edit = (set: (v: string) => void) => (v: string) => {
    set(v);
    setExampleId(null);
  };

  return {
    stage: (
      <Stage key="power" label="Square-and-multiply: the bits of the exponent and each step" containerRef={stageRef} aspect="4 / 3" narrowAspect="4 / 5" snapshot={false}>
        <HtmlStage hudRows={3} testId="power-stage" label="Square-and-multiply steps, scrollable">
          <p className={styles.hint}>Exponent in binary, lowest bit first: each step squares the base, and a 1 multiplies it into the result.</p>
          <ol className={styles.bits} aria-label="Bits of the exponent, lowest first">
            {[...bits].reverse().map((bit, i) => (
              <li key={i} data-bit={bit} data-state={i === current ? 'current' : i < shown ? 'done' : 'todo'}>
                <span className={styles.bitIndex}>
                  2<sup>{i}</sup>
                </span>
                <span className={styles.bitValue}>{bit}</span>
              </li>
            ))}
          </ol>
          <div data-testid="power-ladder">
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
                    <th scope="row">
                      {s.bit}: {s.set ? '1' : '0'}
                    </th>
                    <td>{String(s.base)}</td>
                    <td>
                      {String(s.result)}
                      {s.set ? ' ← multiplied' : ''}
                    </td>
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
        </HtmlStage>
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
        subject="exponentiation"
      />
    ),
    hud: [
      { label: 'Result', value: <span data-testid="power-result">{result && done ? String(result.value) : '…'}</span> },
      { label: 'Squarings', value: result ? String(result.steps.length) : '–' },
      { label: 'Multiplications', value: result ? String(result.steps.filter((s) => s.set).length) : '–' },
    ],
    formulas: (
      <Formula
        tex={
          result && done && pb.value !== null && pe.value !== null && pm.value !== null
            ? `a^{e}=\\prod_{i:\\ e_i=1} a^{2^i},\\qquad ${pb.value}^{${pe.value}} \\equiv ${result.value} \\pmod{${pm.value}}`
            : String.raw`a^{e}=\prod_{i:\ e_i=1} a^{2^i},\qquad a^{2^{i+1}}=\bigl(a^{2^i}\bigr)^2`
        }
      />
    ),
    controls: (
      <>
        <Presets
          label="Examples"
          items={EXAMPLES.map((e) => ({ id: e.id, label: e.label, hint: e.note }))}
          value={exampleId}
          onChange={(id) => {
            const e = EXAMPLES.find((x) => x.id === id)!;
            setBText(e.b);
            setEText(e.e);
            setMText(e.m);
            setExampleId(id);
          }}
        />
        <PanelSection title="Numbers">
          <NumberField id="mp-b" label="Base a" value={bText} onChange={edit(setBText)} error={pb.error} />
          <NumberField id="mp-e" label="Exponent e" value={eText} onChange={edit(setEText)} error={pe.error} />
          <NumberField id="mp-m" label="Modulus m" value={mText} onChange={edit(setMText)} error={pm.error} hint="Exact for any 64-bit modulus; negative bases work." />
        </PanelSection>
      </>
    ),
    readouts: result ? (
      <Readouts label="Check">
        <Readout label="Repeated product" value={naive === null ? 'exponent too large' : naive === result.value ? 'agrees' : 'differs'} />
      </Readouts>
    ) : undefined,
    model: (
      <>
        <p className={algo.formulaCaption}>Cost</p>
        <Scroller className={algo.formulaRow} label="Formula, scrollable">
          <Formula tex={String.raw`\lfloor\log_2 e\rfloor+1\ \text{squarings, at most as many multiplications}`} display />
        </Scroller>
      </>
    ),
    about: 'Exact for any 64-bit modulus (BigInt); the application forms its products in 128 bits for the same reason. The base is reduced into [0, m) first, so negative bases work.',
    keys: [FULL_SCREEN],
  };
}
