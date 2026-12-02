/**
 * Quine-McCluskey explorer: enter minterms and don't-cares (or click a Karnaugh map), watch the
 * grouping table, the prime implicants, the prime implicant chart and the minimum cover, which is
 * drawn on the map. Same algorithm as Unique_Algorithms/Quine-McCluskey/kmap_solver.py.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, ButtonRow, ExplorerFrame, Formula, PanelSection, Presets, Select, Stage, Transport, useAnimationLoop, usePlayback, type ExplorerMeta, type ExplorerProps } from '../../kit';
import { HtmlStage } from '../_algo/HtmlStage';
import { NumberField } from '../_algo/NumberField';
import { Rng } from '../_algo/rng';
import { Scroller } from '../_algo/Scroller';
import { Segmented } from '../_algo/Segmented';
import { ViewSwitch } from '../_shared/StageView';
import algo from '../_algo/algo.module.css';
import styles from './qm.module.css';
import {
  MAX_VARIABLES,
  colVarNames,
  coversTerm,
  cubeString,
  cubeText,
  cubeTex,
  formatTerms,
  mapLayout,
  minimise,
  parseTerms,
  rowVarNames,
  sopTex,
  sopText,
} from './qm';

export const meta: ExplorerMeta = {
  title: 'Quine-McCluskey minimiser',
  summary: 'Click the Karnaugh map or type minterms, then step through the grouping table, the prime implicants and every minimum sum of products.',
  aspect: '4 / 3',
};

/** Colours of the chosen terms on the map (the site's categorical palette). */
const TERM_COLOURS = ['--domain-1', '--domain-2', '--domain-3', '--domain-5', '--domain-7', '--domain-4', '--domain-9', '--domain-8'] as const;
const HUD_ROWS = 3;

type View = 'map' | 'grouping' | 'cover';
const VIEWS: readonly { id: View; label: string }[] = [
  { id: 'map', label: 'Map' },
  { id: 'grouping', label: 'Grouping' },
  { id: 'cover', label: 'Cover' },
];

interface Preset {
  id: string;
  name: string;
  note: string;
  n: number;
  minterms: number[];
  dontCares: number[];
}

const PRESETS: Preset[] = [
  { id: 'two-covers', name: 'Two covers', note: 'Four variables: three essential primes and two ways to finish.', n: 4, minterms: [0, 1, 2, 3, 6, 7, 8, 9, 11, 13, 14, 15], dontCares: [] },
  { id: 'dont-cares', name: 'Don’t-cares', note: 'B′ swallows the whole left column once 8-11 are free.', n: 4, minterms: [0, 1, 2, 3, 4], dontCares: [8, 9, 10, 11] },
  { id: 'three', name: 'Three variables', note: 'Minterms 0, 2, 4, 6, 7 give C′ + AB.', n: 3, minterms: [0, 2, 4, 6, 7], dontCares: [] },
  { id: 'five', name: 'Five variables', note: 'Two boards, A = 0 and A = 1, share terms across them.', n: 5, minterms: [0, 1, 2, 5, 6, 7, 8, 9, 10, 14, 15, 16, 17, 21, 25, 29, 31], dontCares: [3, 11, 19, 27] },
];

const valsFrom = (n: number, minterms: readonly number[], dontCares: readonly number[]) => {
  const v = new Uint8Array(1 << n);
  for (const m of minterms) v[m] = 1;
  for (const d of dontCares) v[d] = 2;
  return v;
};
const listOf = (v: Uint8Array, kind: number) => Array.from(v, (x, i) => (x === kind ? i : -1)).filter((i) => i >= 0);

export default function QuineMcCluskeyExplorer(_props: ExplorerProps) {
  const first = PRESETS[0]!;
  const [n, setN] = useState(first.n);
  const [vals, setVals] = useState<Uint8Array>(() => valsFrom(first.n, first.minterms, first.dontCares));
  const [mText, setMText] = useState(() => formatTerms(first.minterms));
  const [dText, setDText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [preset, setPreset] = useState<string | null>(first.id);
  const [coverIndex, setCoverIndex] = useState(0);
  const [pinned, setPinned] = useState<number | null>(null);
  const [view, setView] = useState<View>('map');
  const playback = usePlayback({ autoplay: false });
  const tableRef = useRef<HTMLDivElement | null>(null);

  const minterms = useMemo(() => listOf(vals, 1), [vals]);
  const dontCares = useMemo(() => listOf(vals, 2), [vals]);
  const result = useMemo(() => minimise(n, minterms, dontCares), [n, minterms, dontCares]);
  const K = result.columns.length;
  const last = K + 4;
  const [revealed, setRevealed] = useState(last);
  const shown = Math.min(revealed, last);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  /** The view that tells the story of a step: the table while merging, the chart while choosing, the map at the end. */
  const viewFor = (step: number): View => (step <= K + 1 ? 'grouping' : step <= K + 3 ? 'cover' : 'map');
  const goTo = (next: number) => {
    const target = Math.max(0, Math.min(last, next));
    if (viewFor(target) !== viewFor(shownRef.current)) setView(viewFor(target));
    shownRef.current = target;
    setRevealed(target);
  };

  useEffect(() => {
    setCoverIndex(0);
    setPinned(null);
    setRevealed(K + 4);
    playback.setPlaying(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const elapsed = useRef(0);
  useAnimationLoop(
    ({ dt }) => {
      elapsed.current += dt * playback.speedRef.current;
      if (elapsed.current < 1.2) return;
      elapsed.current = 0;
      if (shownRef.current + 1 >= last) playback.setPlaying(false);
      goTo(shownRef.current + 1);
    },
    { running: playback.playing, target: tableRef },
  );

  const applyVals = (next: Uint8Array, nVars = n) => {
    setVals(next);
    setMText(formatTerms(listOf(next, 1)));
    setDText(formatTerms(listOf(next, 2)));
    setError(null);
    setPreset(null);
    if (nVars !== n) setN(nVars);
  };
  const applyPreset = (p: Preset) => {
    applyVals(valsFrom(p.n, p.minterms, p.dontCares), p.n);
    setPreset(p.id);
  };
  const changeN = (k: number) => {
    const next = new Uint8Array(1 << k);
    for (let i = 0; i < Math.min(next.length, vals.length); i++) next[i] = vals[i]!;
    applyVals(next, k);
  };
  const cycle = (t: number) => {
    const next = vals.slice();
    next[t] = (next[t]! + 1) % 3;
    applyVals(next);
  };
  const onText = (kind: 'm' | 'd', text: string) => {
    if (kind === 'm') setMText(text);
    else setDText(text);
    const mine = parseTerms(kind === 'm' ? text : mText, n);
    const other = parseTerms(kind === 'd' ? text : dText, n);
    const err = mine.error ?? other.error;
    if (err) return setError(err);
    const clash = mine.terms.find((t) => other.terms.includes(t));
    if (clash !== undefined) return setError(`Term ${clash} is listed both as a minterm and as a don't-care`);
    setError(null);
    setPreset(null);
    setVals(valsFrom(n, kind === 'm' ? mine.terms : other.terms, kind === 'm' ? other.terms : mine.terms));
  };
  const randomise = () => {
    const rng = new Rng(Math.floor(Math.random() * 1e9));
    const next = new Uint8Array(1 << n);
    for (let i = 0; i < next.length; i++) {
      const r = rng.next();
      next[i] = r < 0.4 ? 1 : r < 0.5 ? 2 : 0;
    }
    applyVals(next);
  };

  const cover = result.covers[Math.min(coverIndex, result.covers.length - 1)] ?? [];
  const coverVisible = shown >= K + 4;
  const primesVisible = shown >= K + 1;
  const chartVisible = shown >= K + 2;
  const essentialVisible = shown >= K + 3;
  const layout = useMemo(() => mapLayout(n), [n]);
  const colourOf = (primeIndex: number) => `var(${TERM_COLOURS[cover.indexOf(primeIndex) % TERM_COLOURS.length]})`;
  const phaseName = shown <= K ? `Merging, column ${Math.max(1, shown)} of ${K}` : shown === K + 1 ? 'Prime implicants found' : shown === K + 2 ? 'Prime implicant chart' : shown === K + 3 ? 'Essential primes marked' : 'Minimum cover chosen';
  const vars = Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i)).join(',');
  const coverCount = `${result.coverCount}${result.coverCount > result.covers.length || result.coverTruncated ? '+' : ''}`;

  const mapBoards = (
    <div className={styles.boards}>
      {Array.from({ length: layout.boards }, (_, b) => (
        <table key={b} className={styles.board} aria-label={layout.boards > 1 ? `Karnaugh map, ${layout.boardLabels[b]}` : 'Karnaugh map'}>
          <thead>
            <tr>
              <th className={styles.corner} scope="col">
                <span className={styles.axisNote}>{layout.boards > 1 ? layout.boardLabels[b] : ''}</span>
                <span className={styles.axisNote}>
                  {rowVarNames(n)}\{colVarNames(n)}
                </span>
              </th>
              {layout.colLabels.map((l, c) => (
                <th key={c} scope="col" className={styles.axis}>
                  {l || '·'}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: layout.rows }, (_, r) => (
              <tr key={r}>
                <th scope="row" className={styles.axis}>
                  {layout.rowLabels[r] || '·'}
                </th>
                {Array.from({ length: layout.cols }, (_, c) => {
                  const t = layout.term(b, r, c);
                  const v = vals[t]!;
                  const covering = coverVisible ? cover.filter((pi) => coversTerm(result.primes[pi]!, t)) : [];
                  const pinHit = pinned !== null && coversTerm(result.primes[pinned]!, t);
                  const label = `${vars} = ${t.toString(2).padStart(n, '0')}, term ${t}: ${v === 1 ? 'minterm' : v === 2 ? "don't-care" : 'zero'}`;
                  return (
                    <td key={c}>
                      <button type="button" className={styles.cell} data-value={v} data-pinned={pinHit || undefined} data-term={t} onClick={() => cycle(t)}>
                        <span className={algo.srOnly}>{label}. Activate to change.</span>
                        <span className={styles.cellValue} aria-hidden="true">
                          {v === 1 ? '1' : v === 2 ? 'X' : '0'}
                        </span>
                        <span className={styles.cellIndex} aria-hidden="true">
                          {t}
                        </span>
                        {covering.length > 0 && (
                          <span className={styles.stripes} aria-hidden="true">
                            {covering.map((pi) => (
                              <i key={pi} style={{ background: colourOf(pi) }} />
                            ))}
                          </span>
                        )}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      formulas={
        <>
          {coverVisible ? <Formula tex={`f = ${sopTex(result, cover)}`} /> : <span className={algo.note}>f = … (step to the end, or choose Show all)</span>}
          <span className={algo.srOnly} data-testid="qm-sop">
            {coverVisible ? `f = ${sopText(result, cover)}` : ''}
          </span>
        </>
      }
      stage={
        <Stage
          label="Karnaugh map, grouping table and prime implicant chart"
          containerRef={tableRef}
          aspect="4 / 3"
          narrowAspect="4 / 5"
          snapshot={false}
        >
          <HtmlStage beside={view !== 'cover'} hudRows={HUD_ROWS} testId="kmap" label={`${view === 'map' ? 'Karnaugh map' : view === 'grouping' ? 'Grouping table' : 'Prime implicant chart'}, scrollable`}>
            {view === 'map' && <div className={styles.mapZone}>{mapBoards}</div>}
            {view === 'grouping' && (
              <div className={styles.derivation}>
                <div className={styles.columns}>
                  {result.columns.slice(0, Math.max(shown, 0)).map((col, ci) => (
                    <table key={ci} className={styles.group} data-column={ci}>
                      <caption>
                        Column {ci + 1}: {ci === 0 ? 'terms' : `cubes of ${1 << ci}`}
                      </caption>
                      <tbody>
                        {col.map((g) => (
                          <GroupRows key={g.ones} ones={g.ones} cubes={g.cubes} n={n} primesVisible={primesVisible} />
                        ))}
                      </tbody>
                    </table>
                  ))}
                  {shown === 0 && <p className={algo.note}>Step forward to merge terms that differ in one bit.</p>}
                </div>
              </div>
            )}
            {view === 'cover' &&
              (chartVisible ? (
                <div className={styles.chartWrap}>
                  <Scroller className={algo.tableWrap} label="Prime implicant chart, scrollable">
                    <table className={`${algo.table} ${styles.chart}`} data-testid="qm-chart">
                      <caption className={algo.srOnly}>Prime implicant chart: a cross marks a minterm that a prime implicant covers.</caption>
                      <thead>
                        <tr>
                          <th scope="col">Prime implicant</th>
                          {result.minterms.map((m) => (
                            <th key={m} scope="col">
                              {m}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {result.primes.map((p, i) => {
                          const inCover = coverVisible && cover.includes(i);
                          return (
                            <tr key={i} data-in-cover={inCover || undefined} data-essential={essentialVisible && p.essential ? 'true' : undefined}>
                              <th scope="row">
                                <button type="button" className={styles.primeButton} aria-pressed={pinned === i} onClick={() => setPinned(pinned === i ? null : i)} title="Highlight this prime on the map">
                                  <span className={styles.mono}>{cubeString(p, n)}</span> <span>{cubeText(p, n)}</span>
                                  {essentialVisible && p.essential ? (
                                    <span className={styles.star} aria-label="essential">
                                      {' '}
                                      ★
                                    </span>
                                  ) : null}
                                </button>
                              </th>
                              {result.minterms.map((m, j) => {
                                const only = essentialVisible && result.coverage[i]![j] && result.coverage.filter((row) => row[j]).length === 1;
                                return (
                                  <td key={m} data-only={only || undefined}>
                                    {result.coverage[i]![j] ? <span className={only ? styles.ring : undefined}>×</span> : ''}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </Scroller>
                </div>
              ) : (
                <p className={algo.note}>Step forward to the prime implicant chart.</p>
              ))}
          </HtmlStage>
        </Stage>
      }
      transport={
        <Transport
          playing={playback.playing}
          onPlayPause={() => {
            if (!playback.playing && shown >= last) goTo(0);
            playback.toggle();
          }}
          onStep={() => goTo(shown + 1)}
          onReset={() => goTo(0)}
          speed={playback.speed}
          onSpeedChange={playback.setSpeed}
          subject="derivation"
        />
      }
      hud={[
        { label: 'Prime implicants', value: <span data-testid="qm-primes">{primesVisible ? result.primes.length : '–'}</span> },
        { label: 'Essential', value: <span data-testid="qm-essential">{essentialVisible ? result.essential.length : '–'}</span> },
        { label: 'Minimum covers', value: <span data-testid="qm-covers">{coverVisible ? coverCount : '–'}</span> },
      ]}
      actions={<ViewSwitch label="View" tone="panel" items={VIEWS} value={view} onChange={setView} />}
      legend={
        view === 'map' && coverVisible && cover.length <= 5 ? (
          <ul className={styles.legend} aria-label="Terms of the chosen cover">
            {cover.map((pi) => (
              <li key={pi}>
                <span className={styles.swatch} style={{ background: colourOf(pi) }} aria-hidden="true" /> <Formula tex={cubeTex(result.primes[pi]!, n)} />
              </li>
            ))}
          </ul>
        ) : undefined
      }
      controls={
        <>
          <Presets
            label="Examples"
            items={PRESETS.map((p) => ({ id: p.id, label: p.name, hint: p.note }))}
            value={preset}
            onChange={(id) => applyPreset(PRESETS.find((p) => p.id === id)!)}
          />
          <PanelSection title="Function">
            <Select label="Variables" value={n} options={Array.from({ length: MAX_VARIABLES - 1 }, (_, i) => ({ value: i + 2, label: `${i + 2} (${Array.from({ length: i + 2 }, (_, k) => String.fromCharCode(65 + k)).join('')})` }))} onChange={changeN} />
            <NumberField id="qm-minterms" label="Minterms" value={mText} onChange={(v) => onText('m', v)} placeholder="0, 1, 4-7" error={error} inputMode="text" hint="Ranges such as 4-7 work. Or click the map to cycle 0, 1 and X." />
            <NumberField id="qm-dontcares" label="Don’t-cares" value={dText} onChange={(v) => onText('d', v)} placeholder="optional" inputMode="text" />
            <ButtonRow>
              <Button size="sm" onClick={() => applyVals(new Uint8Array(1 << n))}>
                Clear
              </Button>
              <Button size="sm" onClick={randomise}>
                Random function
              </Button>
              <Button size="sm" onClick={() => goTo(last)}>
                Show all
              </Button>
            </ButtonRow>
          </PanelSection>
          <PanelSection title="Result" defaultOpen={false} summary={coverVisible ? `${result.cost.terms} terms, ${result.cost.literals} literals` : undefined}>
            {coverVisible ? (
              <>
                <p className={algo.note}>
                  {coverCount} minimum {result.coverCount === 1 ? 'sum' : 'sums'} of products, each of {result.cost.terms} terms and {result.cost.literals} literals.
                </p>
                {result.coverCount > 1 && (
                  <Segmented label="Minimum cover shown on the map" value={Math.min(coverIndex, result.covers.length - 1)} options={result.covers.slice(0, 8).map((_, i) => ({ value: i, label: `Cover ${i + 1}` }))} onChange={setCoverIndex} />
                )}
                {cover.length > 5 && (
                  <ul className={styles.legend} aria-label="Terms of the chosen cover">
                    {cover.map((pi) => (
                      <li key={pi}>
                        <span className={styles.swatch} style={{ background: colourOf(pi) }} aria-hidden="true" /> <Formula tex={cubeTex(result.primes[pi]!, n)} />
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p className={algo.note}>Appears at the last step.</p>
            )}
          </PanelSection>
        </>
      }
      readouts={
        <p className={algo.note} role="status" data-testid="qm-phase">
          Step {shown} of {last}: {shown === 0 ? 'the terms' : phaseName}
        </p>
      }
      model={
        <>
          <p className={algo.formulaCaption}>The function</p>
          <Scroller className={algo.formulaRow} label="Formula, scrollable">
            <Formula tex={`f(${vars}) = \\sum m\\bigl(${minterms.join(',') || '\\;'}\\bigr)${dontCares.length ? ` + d\\bigl(${dontCares.join(',')}\\bigr)` : ''}`} display />
          </Scroller>
        </>
      }
      about="A cross in the chart marks a minterm that a prime covers; a ringed cross is alone in its column, so that prime is essential, and the coloured bars on the map show the chosen cover. Two cubes merge when they have the same dashes and differ in exactly one bit; a cube that never merges is prime, and a prime that alone covers some minterm is essential. The rest is covered by branch and bound, as kmap_solver.py does."
      keys={[
        { keys: ['Enter', 'Space'], action: 'Cycle the focused cell: 0, 1, X' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

function GroupRows({ ones, cubes, n, primesVisible }: { ones: number; cubes: { value: number; mask: number; terms: number[]; merged: boolean }[]; n: number; primesVisible: boolean }) {
  return (
    <>
      <tr className={styles.groupHead}>
        <th colSpan={3} scope="colgroup">
          {ones} {ones === 1 ? 'one' : 'ones'}
        </th>
      </tr>
      {cubes.map((c) => (
        <tr key={`${c.value}-${c.mask}`} data-merged={c.merged} data-prime={primesVisible && !c.merged ? 'true' : undefined}>
          <td className={styles.mono}>{cubeString(c, n)}</td>
          <td className={styles.terms}>({c.terms.join(', ')})</td>
          <td className={styles.mark}>{c.merged ? <span title="merged into a larger cube">✓</span> : primesVisible ? <strong title="prime implicant">P</strong> : ''}</td>
        </tr>
      ))}
    </>
  );
}

export function Fallback() {
  const cells = [1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1, 0, 0, 0, 1, 1];
  return (
    <svg className={algo.fallbackSvg} viewBox="0 0 100 100" role="img" aria-label="A four-variable Karnaugh map with grouped cells" preserveAspectRatio="xMidYMid meet">
      {cells.map((v, i) => (
        <rect key={i} x={14 + (i % 4) * 18} y={14 + Math.floor(i / 4) * 18} width={16} height={16} rx={2} fill={v ? 'var(--domain-1)' : 'var(--color-surface-3)'} fillOpacity={v ? 0.75 : 1} />
      ))}
    </svg>
  );
}
