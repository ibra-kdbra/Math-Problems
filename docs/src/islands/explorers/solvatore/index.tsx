/**
 * Solvatore explorer: the bit-based division property on the project's toy 16-bit SPN. Choose the constant
 * input bits, then watch a division trail through the rounds (SubCells through the S-box's division trail
 * table, the shuffle, MixColumn as copies followed by XORs) and see which output bits are balanced: a bit
 * is balanced exactly when no trail ends in its unit vector. The results are those of the project's SAT
 * model, and can be checked here by encrypting all the inputs under random keys.
 */
import { useMemo, useRef, useState, useEffect } from 'react';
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
  usePlayback,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import { StagePane, ViewSwitch, useElementWidth } from '../_shared/StageView';
import { DIVISION_TABLE, MAX_ROUNDS, SHUFFLE, bruteForce, copyRoutes, propagate, startVector, trailTo, type Trail } from './division';
import styles from './solvatore.module.css';

export const meta: ExplorerMeta = {
  title: 'Division property explorer',
  summary: 'Choose the constant input bits of a toy 16-bit cipher and watch the division trail round by round: copy, XOR and the S-box table decide which output bits are balanced.',
  aspect: '4 / 3',
};

const PITCH = 24;
const GRID = 4 * PITCH;
const hex = (v: number) => v.toString(16);
const nibble = (v: number, i: number) => (v >> (4 * i)) & 0xf;
const nodeX = (x0: number, k: number) => x0 + PITCH / 2 + k * PITCH;
const nodeY = (y0: number, i: number) => y0 + PITCH / 2 + i * PITCH;

function StateGrid({ x, y, vector, title, target, labels }: { x: number; y: number; vector: number; title: string; target?: number; labels?: boolean }) {
  return (
    <g>
      <text className={styles.title} x={x} y={y - 10}>
        {title}
      </text>
      {labels &&
        [0, 1, 2, 3].map((i) => (
          <text key={i} className={styles.note} x={x - 6} y={nodeY(y, i) + 4} textAnchor="end">
            cell {i}
          </text>
        ))}
      {Array.from({ length: 16 }, (_, p) => {
        const cell = p >> 2;
        const k = p & 3;
        return <circle key={p} className={styles.node} cx={nodeX(x, k)} cy={nodeY(y, cell)} r={8} data-on={(vector >> p) & 1 || undefined} data-target={target === p || undefined} />;
      })}
    </g>
  );
}

/** One round of the trail, in pixels (the text is 12 px): a wide layout of 660 px or a stacked one of 340 px. */
function RoundDiagram({ round, trail, target, index, narrow }: { round: number; trail: Trail; target: number; index: number; narrow: boolean }) {
  const r = trail[index]!;
  const gx = narrow ? [44, 196, 44] : [56, 236, 416];
  const gy = narrow ? [58, 58, 208] : [58, 58, 58];
  const y2 = narrow ? 350 : 206;
  const sliceStep = narrow ? 78 : 124;
  const sliceW = narrow ? 44 : 60;
  const sliceX0 = narrow ? 24 : 56;
  const afterX = narrow ? 44 : 540;
  const afterY = narrow ? y2 + 130 : y2 + 8;
  const vbW = narrow ? 340 : 656;
  const vbH = narrow ? 600 : 330;
  const routes = copyRoutes(r.afterShuffle, r.after);
  const gap = gx[1]! - (gx[0]! + GRID);
  const link = (x1: number, y1: number, i: number, x2: number, y2b: number, j: number) => `M${x1} ${nodeY(y1, i)}C${(x1 + x2) / 2} ${nodeY(y1, i)} ${(x1 + x2) / 2} ${nodeY(y2b, j)} ${x2} ${nodeY(y2b, j)}`;
  const sliceNodeY = (i: number) => y2 + 20 + i * PITCH;
  return (
    <svg className={styles.svg} width={vbW} height={vbH} viewBox={`0 0 ${vbW} ${vbH}`} data-stage-surface>
      <text className={styles.title} x={24} y={18}>
        Round {round} of the trail (filled = division value 1)
      </text>
      <StateGrid x={gx[0]!} y={gy[0]!} vector={r.before} title="Before the round" labels />
      <StateGrid x={gx[1]!} y={gy[1]!} vector={r.afterSubCells} title="After SubCells" />
      <StateGrid x={gx[2]!} y={gy[2]!} vector={r.afterShuffle} title="After the shuffle" labels={narrow} />
      {[0, 1, 2, 3].map((i) => {
        const sx = gx[0]! + GRID + (gap - 30) / 2;
        return (
          <g key={i}>
            <line className={styles.edge} style={{ strokeOpacity: 0.5 }} x1={gx[0]! + GRID + 2} x2={sx} y1={nodeY(gy[0]!, i)} y2={nodeY(gy[0]!, i)} />
            <rect className={styles.sbox} x={sx} y={nodeY(gy[0]!, i) - 10} width={30} height={20} />
            <text className={styles.note} x={sx + 15} y={nodeY(gy[0]!, i) + 4} textAnchor="middle">
              S
            </text>
            <line className={styles.edge} style={{ strokeOpacity: 0.5 }} x1={sx + 30} x2={gx[1]! - 2} y1={nodeY(gy[0]!, i)} y2={nodeY(gy[0]!, i)} />
          </g>
        );
      })}
      {!narrow && SHUFFLE.map((old, i) => <path key={i} className={styles.link} d={link(gx[1]! + GRID + 2, gy[1]!, old, gx[2]! - 2, gy[2]!, i)} />)}
      {narrow && (
        <text className={styles.note} x={gx[1]!} y={gy[1]! + GRID + 20}>
          cells 1, 2 swap
        </text>
      )}
      <text className={styles.title} x={24} y={y2 - 14}>
        {narrow ? 'MixColumn: copies, then XORs' : 'MixColumn: every input is copied to the other 3 rows (at most one copy per output), then XORed'}
      </text>
      {[0, 1, 2, 3].map((k) => {
        const x0 = sliceX0 + k * sliceStep;
        return (
          <g key={k}>
            <text className={styles.note} x={x0 + sliceW / 2} y={y2 + 4} textAnchor="middle">
              slice {k}
            </text>
            {[0, 1, 2, 3].flatMap((j) => [0, 1, 2, 3].filter((i) => i !== j).map((i) => <line key={`${j}-${i}`} className={styles.edge} x1={x0} y1={sliceNodeY(j)} x2={x0 + sliceW} y2={sliceNodeY(i)} />))}
            {routes
              .filter((rt) => (rt.from & 3) === k)
              .map((rt) => (
                <line key={rt.from} className={styles.route} x1={x0} y1={sliceNodeY(rt.from >> 2)} x2={x0 + sliceW} y2={sliceNodeY(rt.to >> 2)} />
              ))}
            {[0, 1, 2, 3].map((c) => (
              <g key={c}>
                <circle className={styles.node} cx={x0} cy={sliceNodeY(c)} r={8} data-on={(r.afterShuffle >> (4 * c + k)) & 1 || undefined} />
                <circle className={styles.node} cx={x0 + sliceW} cy={sliceNodeY(c)} r={8} data-on={(r.after >> (4 * c + k)) & 1 || undefined} />
              </g>
            ))}
          </g>
        );
      })}
      {!narrow && <path className={styles.link} d={`M${sliceX0 + 3 * sliceStep + sliceW + 12} ${sliceNodeY(1.5)}H${afterX - 2}`} />}
      <StateGrid x={afterX} y={afterY} vector={r.after} title={index === trail.length - 1 ? 'Output bits' : 'Next round'} target={index === trail.length - 1 ? target : undefined} labels={narrow} />
    </svg>
  );
}

const HEAT = (n: number) => `color-mix(in srgb, var(--domain-3) ${Math.round((n / 16) * 62)}%, var(--color-surface))`;

type View = 'trail' | 'bits' | 'check' | 'rules';
const VIEWS = [
  { id: 'trail', label: 'Trail' },
  { id: 'bits', label: 'Bits' },
  { id: 'check', label: 'Check' },
  { id: 'rules', label: 'Rules' },
] as const;

const PRESETS = [
  { id: 'one', label: 'One bit', hint: 'Bit 1 constant, 4 rounds: bits 0, 4, 8, 12 stay balanced.', mask: 1 << 1, rounds: 4 },
  { id: 'none', label: 'Nothing', hint: 'No constant bit: the full input space.', mask: 0, rounds: 4 },
  { id: 'two', label: 'Two bits', hint: 'Bits 0 and 5 constant, 3 rounds.', mask: (1 << 0) | (1 << 5), rounds: 3 },
  { id: 'cell', label: 'A cell', hint: 'A whole nibble constant, 2 rounds.', mask: 0xf, rounds: 2 },
];

export default function SolvatoreExplorer(_props: ExplorerProps) {
  const [constMask, setConstMask] = useState(1 << 1);
  const [rounds, setRounds] = useState(4);
  const [target, setTarget] = useState(1);
  const [shown, setShown] = useState(0);
  const [view, setView] = useState<View>('trail');
  const [preset, setPreset] = useState<string | null>('one');
  const [check, setCheck] = useState<{ zero: number[]; inputs: number; keys: number } | null>(null);
  const [scan, setScan] = useState<number[][] | null>(null);
  const [scanning, setScanning] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const stageWidth = useElementWidth(stageRef);
  const playback = usePlayback({ autoplay: false });
  const carry = useRef(0);

  const start = startVector(constMask);
  const result = useMemo(() => propagate(start, rounds), [start, rounds]);
  const balanced = result.balanced[rounds]!;
  const balancedList = balanced.flatMap((b, i) => (b ? [i] : []));
  const trail = useMemo(() => trailTo(result, rounds, target), [result, rounds, target]);
  const index = Math.min(shown, rounds - 1);

  useEffect(() => setCheck(null), [constMask, rounds]);
  const narrow = stageWidth < 560;

  useAnimationLoop(
    ({ dt }) => {
      carry.current += dt * playback.speedRef.current;
      if (carry.current >= 1.2) {
        carry.current = 0;
        setShown((s) => (s >= rounds - 1 ? 0 : s + 1));
      }
    },
    { running: view === 'trail' && playback.playing && !!trail, target: stageRef },
  );

  const toggleConst = (bit: number) => {
    setConstMask((m) => (m ^ (1 << bit)) & 0xffff);
    setPreset(null);
  };
  const constBits = [...Array(16).keys()].filter((i) => constMask & (1 << i));
  const choose = (mask: number, r: number, id: string | null = null) => {
    setConstMask(mask);
    setRounds(r);
    setShown(0);
    setPreset(id);
  };

  const runCheck = () => {
    let seed = 20261201;
    const rnd = () => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      return (seed >>> 8) & 0xffff;
    };
    const keys = 12;
    const keySets = Array.from({ length: keys }, () => Array.from({ length: rounds }, () => rnd()));
    const { zeroCount, inputs } = bruteForce(constMask, rounds, keySets);
    setCheck({ zero: zeroCount, inputs, keys });
  };

  const runScan = async () => {
    setScanning(true);
    setScan(null);
    const table: number[][] = [];
    for (let r = 1; r <= 5; r++) {
      const row: number[] = [];
      for (let c = 0; c < 16; c++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        row.push(propagate(startVector(1 << c), r).balanced[r]!.filter(Boolean).length);
      }
      table.push(row);
    }
    setScan(table);
    setScanning(false);
  };

  const statusText = balancedList.length
    ? `After ${rounds} rounds with bit${constBits.length === 1 ? '' : 's'} ${constBits.length ? constBits.join(', ') : '(none)'} constant, ${balancedList.length} output bit${balancedList.length === 1 ? ' is' : 's are'} balanced: ${balancedList.join(', ')}. Their XOR over all ${2 ** (16 - constBits.length)} inputs is 0 for every key.`
    : `After ${rounds} rounds no output bit is balanced for this choice of constant bits: a trail reaches every unit vector. (The model gives a lower bound: a bit it calls unbalanced may be balanced anyway.)`;
  const status = (
    <p className={balancedList.length ? styles.good : styles.caution} role="status">
      {statusText}
    </p>
  );

  const round = trail ? trail[index]! : null;

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <Stage label="A division trail through one round of the toy cipher" containerRef={stageRef} aspect="4 / 3" narrowAspect="4 / 5" snapshotName="division-trail" snapshot={view === 'trail'}>
          {view === 'trail' && (
            <StagePane label="A division trail through one round" hud={2} center>
              {status}
              {trail && round ? (
                <>
                  <ul className={styles.sboxList} aria-label="The S-box on each cell in this round">
                    {[0, 1, 2, 3].map((i) => (
                      <li key={i}>
                        S-box, cell {i}: {hex(nibble(round.before, i))} {'→'} {hex(nibble(round.afterSubCells, i))}
                      </li>
                    ))}
                  </ul>
                  <RoundDiagram round={index + 1} trail={trail} target={target} index={index} narrow={narrow} />
                </>
              ) : (
                <p className={styles.small}>
                  Output bit {target} is balanced after {rounds} rounds: no division trail from the input vector reaches the unit vector e<sub>{target}</sub>, so its XOR over all inputs is 0 whatever the key. Choose another output bit in the Bits view to see a trail.
                </p>
              )}
            </StagePane>
          )}
          {view === 'bits' && (
            <StagePane label="The output bits and the scan" hud={2}>
              {status}
              <section className={styles.block} aria-label="Output bits">
                <p className={styles.blockTitle}>Output bits after {rounds} rounds. Green: balanced. Red: a division trail exists. Select one to see its trail.</p>
                <div className={styles.outGrid} role="group" aria-label="Output bits">
                  {Array.from({ length: 16 }, (_, p) => (
                    <button
                      key={p}
                      type="button"
                      className={styles.out}
                      data-balanced={balanced[p]}
                      aria-pressed={target === p}
                      onClick={() => {
                        setTarget(p);
                        setShown(0);
                        setView('trail');
                      }}
                    >
                      <span>bit {p}</span>
                      <small>{balanced[p] ? 'balanced' : 'trail exists'}</small>
                    </button>
                  ))}
                </div>
                <p className={styles.small}>Bit p of cell c is bit number 4c + p, least significant first; cell 0 is the least significant nibble.</p>
              </section>
              <section className={styles.block} aria-label="Balanced bits per round">
                <p className={styles.blockTitle}>Balanced output bits against the number of rounds, for these constant bits</p>
                <svg className={styles.chart} width={380} height={112} viewBox="0 0 380 112" role="img" aria-label={`Balanced bits after 1 to ${MAX_ROUNDS} rounds: ${Array.from({ length: MAX_ROUNDS }, (_, i) => result.balanced[i + 1]?.filter(Boolean).length ?? '').join(', ')}`}>
                  {Array.from({ length: Math.min(MAX_ROUNDS, rounds) }, (_, i) => {
                    const n = result.balanced[i + 1]!.filter(Boolean).length;
                    return (
                      <g key={i}>
                        <rect className={styles.chartBar} data-current={i + 1 === rounds || undefined} x={20 + i * 42} y={80 - (n / 16) * 56} width={30} height={(n / 16) * 56 || 1} rx={2} />
                        <text x={35 + i * 42} y={74 - (n / 16) * 56} textAnchor="middle">
                          {n}
                        </text>
                        <text x={35 + i * 42} y={100} textAnchor="middle">
                          {i + 1}
                        </text>
                      </g>
                    );
                  })}
                  <text x={376} y={100} textAnchor="end">
                    rounds
                  </text>
                </svg>
              </section>
              <section className={styles.block} aria-label="Scan of single constant bits">
                <p className={styles.blockTitle}>Scan: balanced output bits for every single constant bit (rows: rounds)</p>
                <ButtonRow>
                  <Button size="sm" onClick={runScan} disabled={scanning}>
                    {scanning ? 'Scanning\u2026' : 'Scan 16 bits, 1 to 5 rounds'}
                  </Button>
                </ButtonRow>
                {scan && (
                  <table className={styles.heat}>
                    <thead>
                      <tr>
                        <th scope="col">rounds</th>
                        {Array.from({ length: 16 }, (_, c) => (
                          <th key={c} scope="col">
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {scan.map((row, r) => (
                        <tr key={r}>
                          <th scope="row">{r + 1}</th>
                          {row.map((n, c) => (
                            <td key={c}>
                              <button type="button" style={{ ['--heat' as string]: HEAT(n) }} aria-label={`Constant bit ${c}, ${r + 1} rounds: ${n} balanced bits. Select.`} onClick={() => choose(1 << c, r + 1)}>
                                {n}
                              </button>
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            </StagePane>
          )}
          {view === 'check' && (
            <StagePane label="The check by encryption" hud={2}>
              {status}
              <section className={styles.block} aria-label="Check by encryption">
                <p className={styles.blockTitle}>XOR the outputs over all {(2 ** (16 - constBits.length)).toLocaleString('en-GB')} inputs, for 12 random keys</p>
                <ButtonRow>
                  <Button size="sm" onClick={runCheck}>
                    Run the check
                  </Button>
                </ButtonRow>
                {check && (
                  <>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th scope="col">Output bit</th>
                          <th scope="col">XOR was 0 for</th>
                          <th scope="col">Model says</th>
                        </tr>
                      </thead>
                      <tbody>
                        {check.zero.map((z, i) => (
                          <tr key={i} data-active={target === i || undefined}>
                            <td className={styles.mono}>{i}</td>
                            <td className={styles.mono}>
                              {z} of {check.keys} keys
                            </td>
                            <td>{balanced[i] ? (z === check.keys ? 'balanced: confirmed' : 'balanced: CONTRADICTED') : z === check.keys ? 'unbalanced, yet zero here (the model is a lower bound)' : 'unbalanced: confirmed'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className={styles.small}>A bit the model calls balanced must give 0 for every key; an unbalanced one gives 0 for about half of the keys, or for all when the cancellation is invisible to the two-subset rules.</p>
                  </>
                )}
              </section>
            </StagePane>
          )}
          {view === 'rules' && (
            <StagePane label="The rules of the division property" hud={2}>
              <section className={styles.rules} aria-label="The rules">
                <p className={styles.blockTitle}>The rules a division trail follows (all values are 0 or 1)</p>
                <div className={styles.ruleRow} tabIndex={0} role="group" aria-label="Rule">
                  <span className={styles.ruleName}>COPY</span>
                  <Formula tex={String.raw`a \to (b_1,\dots,b_m):\quad a = b_1 + \dots + b_m\ \ (\text{at most one } b_j \text{ is } 1)`} />
                </div>
                <div className={styles.ruleRow} tabIndex={0} role="group" aria-label="Rule">
                  <span className={styles.ruleName}>XOR</span>
                  <Formula tex={String.raw`(a_1,\dots,a_m) \to b:\quad b = a_1 + \dots + a_m`} />
                </div>
                <div className={styles.ruleRow} tabIndex={0} role="group" aria-label="Rule">
                  <span className={styles.ruleName}>AND</span>
                  <Formula tex={String.raw`(a_1, a_2) \to b:\quad b = a_1 \lor a_2`} />
                </div>
                <div className={styles.ruleRow} tabIndex={0} role="group" aria-label="Rule">
                  <span className={styles.ruleName}>S-box</span>
                  <Formula tex={String.raw`u \to v \text{ if the ANF of } S(x)^v \text{ has a monomial } x^w,\ w \succeq u;\ \text{only minimal } v \text{ are kept}`} />
                </div>
                <p className={styles.small}>This toy cipher has no AND gates, but Simon and Speck do: a division value of 1 on an AND input passes to the output.</p>
              </section>
              <section className={styles.block} aria-label="The division trail table">
                <div className={styles.scroll} tabIndex={0} role="group" aria-label="Division trail table of the PRESENT S-box">
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th scope="col">Input u</th>
                        <th scope="col">Minimal outputs v (hexadecimal)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {DIVISION_TABLE.map((vs, u) => (
                        <tr key={u} data-active={round && Array.from({ length: 4 }, (_, i) => nibble(round.before, i)).includes(u) ? '' : undefined}>
                          <td className={styles.mono}>{hex(u)}</td>
                          <td className={styles.mono}>{vs.map(hex).join('  ')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </StagePane>
          )}
        </Stage>
      }
      transport={
        <>
          {view === 'trail' && (
            <Transport
              playing={playback.playing}
              onPlayPause={playback.toggle}
              onStep={() => setShown((s) => (s >= rounds - 1 ? 0 : s + 1))}
              onReset={() => setShown(0)}
              speed={playback.speed}
              onSpeedChange={playback.setSpeed}
              subject="trail animation"
              disabled={!trail}
            />
          )}
          <ViewSwitch label="View" items={VIEWS} value={view} onChange={setView} />
        </>
      }
      hud={[
        { label: 'Balanced bits', value: `${balancedList.length} of 16` },
        { label: 'Rounds', value: rounds, decimals: 0 },
      ]}
      formulas={<Formula tex={String.raw`\text{output bit } i \text{ is balanced after } R \text{ rounds} \iff \text{no trail } k^0 \to \dots \to k^R \text{ ends in } e_i`} />}
      legend={
        view === 'trail' ? (
          <Legend
            label="Nodes"
            items={[
              { color: 'var(--color-accent)', label: 'Division value 1', shape: 'dot' },
              { color: 'var(--stage-ink-muted)', label: 'Division value 0', shape: 'dot' },
              { color: 'var(--domain-2)', label: 'The output bit the trail ends in', shape: 'dot' },
              { color: 'var(--color-accent)', label: 'The copy chosen for each active input', shape: 'line' },
            ]}
          />
        ) : undefined
      }
      controls={
        <>
          <Presets items={PRESETS.map(({ id, label, hint }) => ({ id, label, hint }))} value={preset} onChange={(id) => { const p = PRESETS.find((x) => x.id === id)!; choose(p.mask, p.rounds, id); }} label="Examples" />
          <PanelSection title="Constant bits" summary={constBits.length ? constBits.join(', ') : 'none'}>
            <div className={styles.bitGrid} role="group" aria-label="Input bits: pressed bits are constant, the others take all values">
              {Array.from({ length: 16 }, (_, p) => (
                <button key={p} type="button" className={styles.bitButton} aria-pressed={Boolean(constMask & (1 << p))} aria-label={`Input bit ${p}, cell ${p >> 2}: ${constMask & (1 << p) ? 'constant' : 'active'}`} onClick={() => toggleConst(p)}>
                  {p}
                </button>
              ))}
            </div>
            <p className={styles.small}>Pressed bits are constant, the others run through all values. Rows are cells, columns the bit within the cell.</p>
          </PanelSection>
          <PanelSection title="Rounds" summary={`${rounds}`}>
            <Slider label="Rounds" value={rounds} onChange={(v) => { setRounds(Math.round(v)); setShown(0); setPreset(null); }} min={1} max={MAX_ROUNDS} step={1} decimals={0} hint="SubCells, shuffle, MixColumn, key." />
            {trail && <Slider label="Round shown" value={index + 1} onChange={(v) => setShown(Math.round(v) - 1)} min={1} max={rounds} step={1} decimals={0} />}
          </PanelSection>
        </>
      }
      readouts={
        <Readouts label="Search sizes">
          <Readout label="Active input bits" value={16 - constBits.length} decimals={0} note={`${(2 ** (16 - constBits.length)).toLocaleString('en-GB')} inputs`} />
          <Readout label="Reachable vectors" value={result.counts[rounds]!.toLocaleString('en-GB')} note={`after ${rounds} rounds; ${result.counts.map((c) => c.toLocaleString('en-GB')).join(', ')} after 0, 1, \u2026`} />
          <Readout label="Output bit shown" value={target} decimals={0} note={balanced[target] ? 'balanced: no trail' : 'a trail exists'} />
        </Readouts>
      }
      model={<Formula display tex={String.raw`\bigoplus_{x \in X} x^{u} = 0\ \text{ unless } u \succeq k \text{ for some } k \in K,\qquad x^u = \prod_{i:\,u_i=1} x_i`} />}
      about="The cipher is the project’s toy: the PRESENT S-box on four nibbles, a swap of nibbles 1 and 2, MixColumn and a key addition. Instead of asking a SAT solver about one unit vector at a time, the explorer lists every division vector reachable after each round, which gives the same answers as CryptoMiniSat. Each nibble goes to a minimal v of its row in the division trail table."
      keys={[
        { keys: 'Click a bit', action: 'In Bits: show its trail' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

// ---- Static picture shown before the explorer loads (rendered on the server) ----------------------

/** A division vector as the explorer draws it: the input with bit 1 constant. */
export function Fallback() {
  return (
    <svg className={styles.fallbackSvg} viewBox="0 0 120 100" preserveAspectRatio="xMidYMid meet" role="img" aria-label="A 4 by 4 grid of bits; every bit except bit 1 is filled, which means a division value of 1 on the active input bits">
      {Array.from({ length: 16 }, (_, p) => (
        <circle key={p} className={styles.node} cx={22 + (p & 3) * 24} cy={14 + (p >> 2) * 24} r={8} data-on={p === 1 ? undefined : 1} />
      ))}
    </svg>
  );
}
