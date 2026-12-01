/**
 * Solvatore explorer: the bit-based division property on the project's toy 16-bit SPN. Choose the constant
 * input bits, then watch a division trail through the rounds (SubCells through the S-box's division trail
 * table, the shuffle, MixColumn as copies followed by XORs) and see which output bits are balanced: a bit
 * is balanced exactly when no trail ends in its unit vector. The results are those of the project's SAT
 * model, and can be checked here by encrypting all the inputs under random keys.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  ButtonRow,
  ControlGroup,
  ExplorerFrame,
  Formula,
  Legend,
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
import shared from '../_shared/shared.module.css';
import { DIVISION_TABLE, MAX_ROUNDS, SHUFFLE, bruteForce, copyRoutes, propagate, startVector, trailTo, type Trail } from './division';
import styles from './solvatore.module.css';

export const meta: ExplorerMeta = {
  title: 'Division property explorer',
  summary:
    'Choose the constant input bits of a toy 16-bit SPN and watch the division trail round by round: copy, XOR and the S-box table decide which output bits come out balanced, for every key.',
  aspect: '3 / 2',
};

const PITCH = 22;
const GRID = 4 * PITCH;
const hex = (v: number) => v.toString(16);
const nibble = (v: number, i: number) => (v >> (4 * i)) & 0xf;
const nodeX = (x0: number, k: number) => x0 + PITCH / 2 + k * PITCH;
const nodeY = (y0: number, i: number) => y0 + PITCH / 2 + i * PITCH;

function StateGrid({ x, y, vector, title, target, labels }: { x: number; y: number; vector: number; title: string; target?: number; labels?: boolean }) {
  return (
    <g>
      <text className={styles.title} x={x} y={y - 8}>
        {title}
      </text>
      {labels &&
        [0, 1, 2, 3].map((i) => (
          <text key={i} className={styles.note} x={x - 6} y={nodeY(y, i) + 3} textAnchor="end">
            cell {i}
          </text>
        ))}
      {Array.from({ length: 16 }, (_, p) => {
        const cell = p >> 2;
        const k = p & 3;
        return <circle key={p} className={styles.node} cx={nodeX(x, k)} cy={nodeY(y, cell)} r={7} data-on={(vector >> p) & 1 || undefined} data-target={target === p || undefined} />;
      })}
    </g>
  );
}

function RoundDiagram({ round, trail, target, index, narrow }: { round: number; trail: Trail; target: number; index: number; narrow: boolean }) {
  const r = trail[index]!;
  // positions: wide keeps three grids and the captions in a row; narrow stacks them for phones
  const gx = narrow ? [34, 190, 34] : [34, 200, 366];
  const gy = narrow ? [44, 44, 176] : [44, 44, 44];
  const captionX = narrow ? 160 : 500;
  const captionY = narrow ? 188 : 32;
  const y2 = narrow ? 322 : 180;
  const sliceStep = narrow ? 84 : 124;
  const sliceW = narrow ? 44 : 60;
  const afterX = narrow ? 34 : 570;
  const afterY = narrow ? 432 : y2 + 4;
  const vbW = narrow ? 360 : 720;
  const vbH = narrow ? 540 : 300;
  const routes = copyRoutes(r.afterShuffle, r.after);
  const gap = gx[1]! - (gx[0]! + GRID);
  const link = (x1: number, y1: number, i: number, x2: number, y2b: number, j: number) => `M${x1} ${nodeY(y1, i)}C${(x1 + x2) / 2} ${nodeY(y1, i)} ${(x1 + x2) / 2} ${nodeY(y2b, j)} ${x2} ${nodeY(y2b, j)}`;
  return (
    <svg className={styles.svg} viewBox={`0 0 ${vbW} ${vbH}`} preserveAspectRatio="xMidYMid meet" data-stage-surface>
      <text className={styles.title} x={34} y={16}>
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
            <rect className={styles.sbox} x={sx} y={nodeY(gy[0]!, i) - 9} width={30} height={18} />
            <text className={styles.note} x={sx + 15} y={nodeY(gy[0]!, i) + 3} textAnchor="middle">
              S
            </text>
            <line className={styles.edge} style={{ strokeOpacity: 0.5 }} x1={sx + 30} x2={gx[1]! - 2} y1={nodeY(gy[0]!, i)} y2={nodeY(gy[0]!, i)} />
          </g>
        );
      })}
      {!narrow && SHUFFLE.map((old, i) => <path key={i} className={styles.link} d={link(gx[1]! + GRID + 2, gy[1]!, old, gx[2]! - 2, gy[2]!, i)} />)}
      {narrow && (
        <text className={styles.note} x={gx[1]!} y={gy[1]! + GRID + 18}>
          next: cells 1 and 2 swap places
        </text>
      )}
      <g>
        <text className={styles.title} x={captionX} y={captionY}>
          This round
        </text>
        {[0, 1, 2, 3].map((i) => (
          <text key={i} className={styles.noteMono} x={captionX} y={captionY + 18 + i * 14}>
            S-box, cell {i}: {hex(nibble(r.before, i))} {'→'} {hex(nibble(r.afterSubCells, i))}
          </text>
        ))}
        <text className={styles.note} x={captionX} y={captionY + 84}>
          {'A nibble goes to a minimal v of its'}
        </text>
        <text className={styles.note} x={captionX} y={captionY + 97}>
          division trail table row (below).
        </text>
      </g>
      <text className={styles.title} x={34} y={y2 - 14}>
        {narrow ? 'MixColumn: copies, then XORs' : 'MixColumn: every input is copied to the other 3 rows (at most one copy per output), then XORed'}
      </text>
      {[0, 1, 2, 3].map((k) => {
        const x0 = (narrow ? 22 : 34) + k * sliceStep;
        const sliceNodeY = (i: number) => y2 + 12 + i * 22;
        return (
          <g key={k}>
            <text className={styles.note} x={x0 + sliceW / 2} y={y2 + 6} textAnchor="middle">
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
                <circle className={styles.node} cx={x0} cy={sliceNodeY(c)} r={7} data-on={(r.afterShuffle >> (4 * c + k)) & 1 || undefined} />
                <circle className={styles.node} cx={x0 + sliceW} cy={sliceNodeY(c)} r={7} data-on={(r.after >> (4 * c + k)) & 1 || undefined} />
              </g>
            ))}
          </g>
        );
      })}
      {!narrow && <path className={styles.link} d={`M${34 + 3 * sliceStep + 72} 220H556`} />}
      <StateGrid x={afterX} y={afterY} vector={r.after} title={index === trail.length - 1 ? `Output after ${trail.length} rounds` : 'Before the next round'} target={index === trail.length - 1 ? target : undefined} labels={narrow} />
    </svg>
  );
}

const HEAT = (n: number) => `color-mix(in srgb, var(--domain-3) ${Math.round((n / 16) * 62)}%, var(--color-surface))`;

export default function SolvatoreExplorer(_props: ExplorerProps) {
  const [constMask, setConstMask] = useState(1 << 1);
  const [rounds, setRounds] = useState(4);
  const [target, setTarget] = useState(1);
  const [shown, setShown] = useState(0);
  const [check, setCheck] = useState<{ zero: number[]; inputs: number; keys: number } | null>(null);
  const [scan, setScan] = useState<number[][] | null>(null);
  const [scanning, setScanning] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageWidth, setStageWidth] = useState(720);
  const playback = usePlayback({ autoplay: false });
  const carry = useRef(0);

  const start = startVector(constMask);
  const result = useMemo(() => propagate(start, rounds), [start, rounds]);
  const balanced = result.balanced[rounds]!;
  const balancedList = balanced.flatMap((b, i) => (b ? [i] : []));
  const trail = useMemo(() => trailTo(result, rounds, target), [result, rounds, target]);
  const index = Math.min(shown, rounds - 1);

  useEffect(() => setCheck(null), [constMask, rounds]);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const o = new ResizeObserver(() => setStageWidth(el.getBoundingClientRect().width));
    o.observe(el);
    setStageWidth(el.getBoundingClientRect().width);
    return () => o.disconnect();
  }, []);
  const narrow = stageWidth < 560;

  useAnimationLoop(
    ({ dt }) => {
      carry.current += dt * playback.speedRef.current;
      if (carry.current >= 1.2) {
        carry.current = 0;
        setShown((s) => (s >= rounds - 1 ? 0 : s + 1));
      }
    },
    { running: playback.playing && !!trail, target: stageRef },
  );

  const toggleConst = (bit: number) => setConstMask((m) => (m ^ (1 << bit)) & 0xffff);
  const constBits = [...Array(16).keys()].filter((i) => constMask & (1 << i));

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

  const presets = [
    { label: 'One constant bit (bit 1)', mask: 1 << 1, rounds: 4 },
    { label: 'Nothing constant', mask: 0, rounds: 4 },
    { label: 'Two constant bits (0 and 5)', mask: (1 << 0) | (1 << 5), rounds: 3 },
    { label: 'A whole cell constant', mask: 0xf, rounds: 2 },
  ];

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      formulas={
        <div className={styles.formulaStack} tabIndex={0} role="group" aria-label="Governing formulas">
          <Formula display tex={String.raw`\bigoplus_{x \in X} x^{u} = 0\ \text{ unless } u \succeq k \text{ for some } k \in K,\qquad x^u = \prod_{i:\,u_i=1} x_i`} />
          <Formula display tex={String.raw`\text{output bit } i \text{ is balanced after } R \text{ rounds} \iff \text{no division trail } k^0 \to k^1 \to \dots \to k^R \text{ ends in } e_i`} />
        </div>
      }
      stage={
        <Stage label="A division trail through one round of the toy cipher" containerRef={stageRef} aspect={narrow ? '360 / 540' : '720 / 300'} narrowAspect={narrow ? '360 / 540' : '720 / 300'} maxHeight="none" snapshotName="division-trail">
          {trail ? (
            <RoundDiagram round={index + 1} trail={trail} target={target} index={index} narrow={narrow} />
          ) : (
            <p className={shared.textHint} style={{ padding: 'var(--space-5)' }}>
              Output bit {target} is balanced after {rounds} rounds: no division trail from the input vector reaches the unit vector e<sub>{target}</sub>, so its XOR over all inputs is 0 whatever the key. Choose another output bit below to see a trail.
            </p>
          )}
        </Stage>
      }
      transport={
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
      }
      legend={
        <Legend
          label="Nodes"
          items={[
            { color: 'var(--color-accent)', label: 'Division value 1', shape: 'dot' },
            { color: 'var(--stage-ink-muted)', label: 'Division value 0', shape: 'dot' },
            { color: 'var(--domain-2)', label: 'The output bit the trail ends in', shape: 'dot' },
            { color: 'var(--color-accent)', label: 'The copy chosen for each active input', shape: 'line' },
          ]}
        />
      }
      readouts={
        <>
          <p className={balancedList.length ? styles.good : styles.caution} role="status">
            {balancedList.length
              ? `After ${rounds} rounds with bit${constBits.length === 1 ? '' : 's'} ${constBits.length ? constBits.join(', ') : '(none)'} constant, ${balancedList.length} output bit${balancedList.length === 1 ? ' is' : 's are'} balanced: ${balancedList.join(', ')}. Their XOR over all ${2 ** (16 - constBits.length)} inputs is 0 for every key.`
              : `After ${rounds} rounds no output bit is balanced for this choice of constant bits: a trail reaches every unit vector. (The model gives a lower bound: a bit it calls unbalanced may be balanced anyway.)`}
          </p>
          <section className={styles.card} aria-label="Output bits">
            <p className={shared.cardTitle}>Output bits after {rounds} rounds. Green: balanced. Red: a division trail exists. Select one to see its trail.</p>
            <div className={styles.outGrid} role="group" aria-label="Output bits">
              {Array.from({ length: 16 }, (_, p) => (
                <button key={p} type="button" className={styles.out} data-balanced={balanced[p]} aria-pressed={target === p} onClick={() => { setTarget(p); setShown(0); }}>
                  <span>bit {p}</span>
                  <small>{balanced[p] ? 'balanced' : 'trail exists'}</small>
                </button>
              ))}
            </div>
            <p className={styles.small}>Bit p of cell c is bit number 4c + p, least significant first; cell 0 is the least significant nibble.</p>
          </section>
          <Readouts label="Search sizes">
            <Readout label="Active input bits" value={16 - constBits.length} decimals={0} note={`${(2 ** (16 - constBits.length)).toLocaleString('en-GB')} inputs`} />
            <Readout label="Reachable vectors" value={result.counts[rounds]!.toLocaleString('en-GB')} note={`after ${rounds} rounds; ${result.counts.map((c) => c.toLocaleString('en-GB')).join(', ')} after 0, 1, \u2026`} wide />
            <Readout label="Balanced bits" value={balancedList.length} decimals={0} note="of 16" />
          </Readouts>
          <section className={styles.card} aria-label="Balanced bits per round">
            <p className={shared.cardTitle}>Balanced output bits against the number of rounds, for these constant bits</p>
            <svg className={styles.chart} style={{ maxInlineSize: '26rem' }} viewBox="0 0 360 90" role="img" aria-label={`Balanced bits after 1 to ${MAX_ROUNDS} rounds: ${Array.from({ length: MAX_ROUNDS }, (_, i) => result.balanced[i + 1]?.filter(Boolean).length ?? '').join(', ')}`}>
              {Array.from({ length: Math.min(MAX_ROUNDS, rounds) }, (_, i) => {
                const n = result.balanced[i + 1]!.filter(Boolean).length;
                return (
                  <g key={i}>
                    <rect className={styles.chartBar} data-current={i + 1 === rounds || undefined} x={20 + i * 42} y={70 - (n / 16) * 56} width={30} height={(n / 16) * 56 || 1} rx={2} />
                    <text x={35 + i * 42} y={66 - (n / 16) * 56} textAnchor="middle">
                      {n}
                    </text>
                    <text x={35 + i * 42} y={84} textAnchor="middle">
                      {i + 1}
                    </text>
                  </g>
                );
              })}
              <text x={355} y={84} textAnchor="end">
                rounds
              </text>
            </svg>
          </section>
          <section className={styles.card} aria-label="Check by encryption">
            <p className={shared.cardTitle}>Check against the cipher itself: XOR the outputs over all {(2 ** (16 - constBits.length)).toLocaleString('en-GB')} inputs, for 12 random keys</p>
            <ButtonRow>
              <Button size="sm" onClick={runCheck}>
                Run the check</Button>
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
                <p className={styles.small}>A bit the model calls balanced must give 0 for every key; a bit it calls unbalanced gives 0 for about half of the keys, or for all of them when the cancellation is invisible to the two-subset rules.</p>
              </>
            )}
          </section>
          <section className={styles.card} aria-label="Scan of single constant bits">
            <p className={shared.cardTitle}>Scan: balanced output bits for every single constant bit (rows: rounds)</p>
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
                          <button type="button" style={{ ['--heat' as string]: HEAT(n) }} aria-label={`Constant bit ${c}, ${r + 1} rounds: ${n} balanced bits. Select.`} onClick={() => { setConstMask(1 << c); setRounds(r + 1); setShown(0); }}>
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
          <section className={styles.rules} aria-label="The rules">
            <p className={shared.cardTitle}>The rules a division trail follows (all values are 0 or 1)</p>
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
            <p className={styles.small}>
              This toy cipher has no AND gates, but ciphers such as Simon and Speck do: there, a division value of 1 on an AND input passes to the output, which is why many rounds of those ciphers stay distinguishable. MixColumn here is a linear layer, built from copies and XORs as in the project&rsquo;s SAT model; the key addition changes nothing.
            </p>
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
                    <tr key={u} data-active={trail && Array.from({ length: 4 }, (_, i) => nibble(trail[index]!.before, i)).includes(u) ? '' : undefined}>
                      <td className={styles.mono}>{hex(u)}</td>
                      <td className={styles.mono}>{vs.map(hex).join('  ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      }
      controls={
        <>
          <ControlGroup title="Constant input bits">
            <div className={shared.chips} role="group" aria-label="Examples">
              {presets.map((p) => (
                <button key={p.label} type="button" className={shared.chip} aria-pressed={constMask === p.mask && rounds === p.rounds} onClick={() => { setConstMask(p.mask); setRounds(p.rounds); setShown(0); }}>
                  {p.label}
                </button>
              ))}
            </div>
            <div className={styles.bitGrid} role="group" aria-label="Input bits: pressed bits are constant, the others take all values">
              {Array.from({ length: 16 }, (_, p) => (
                <button key={p} type="button" className={styles.bitButton} aria-pressed={Boolean(constMask & (1 << p))} aria-label={`Input bit ${p}, cell ${p >> 2}: ${constMask & (1 << p) ? 'constant' : 'active'}`} onClick={() => toggleConst(p)}>
                  {p}
                </button>
              ))}
            </div>
            <p className={styles.small}>Pressed bits are held constant (their value does not matter); the others run through all values. Rows are the cells, columns the bit within the cell.</p>
          </ControlGroup>
          <ControlGroup title="Rounds">
            <Slider label="Rounds" value={rounds} onChange={(v) => { setRounds(Math.round(v)); setShown(0); }} min={1} max={MAX_ROUNDS} step={1} decimals={0} hint="One round: SubCells, shuffle, MixColumn, key addition." />
            {trail && <Slider label="Round shown" value={index + 1} onChange={(v) => setShown(Math.round(v) - 1)} min={1} max={rounds} step={1} decimals={0} />}
          </ControlGroup>
        </>
      }
      footer={
        <p>
          The cipher is the project&rsquo;s <code>toy</code>: the PRESENT S-box on four nibbles, a swap of nibbles 1 and 2, MixColumn (every nibble becomes the XOR of the other three) and a key addition. Instead of asking a SAT solver about one unit vector at a time, the explorer lists every division vector reachable after each round (up to 65,536), which gives exactly the same answers
          as CryptoMiniSat for every input set and round count (the tests compare 21 input sets for 1 to 8 rounds with the project&rsquo;s results).
        </p>
      }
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
