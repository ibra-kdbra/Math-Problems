import { useEffect, useMemo, useRef, useState } from 'react';
import { Formula, Legend, PanelSection, Presets, Readout, Readouts, Select, Slider, Stage, Toggle, Transport, useAnimationLoop, usePlayback, type ExplorerMeta } from '../../kit';
import { TextField } from '../_shared/TextField';
import { LongReadout, StagePane, ViewSwitch, useElementWidth } from '../_shared/StageView';
import { FIPS_VECTORS, KEY_SIZES, bytesToHex, encryptTrace, hamming, hexToBytes, roundKey, roundsFor, type KeyWord, type Snapshot } from './aes';
import type { ModeFrame } from './mode';
import styles from './crypto.module.css';

interface Panel {
  title: string;
  note?: string;
  state: number[];
  /** The state of the other (bit-flipped) encryption, for the avalanche view. */
  other?: number[];
  /** Compare with this state to mark the bytes the step changed. */
  previous?: number[];
  isKey?: boolean;
}

const CELL = 26;
const GAP = 2;
const PANEL = 4 * CELL + 3 * GAP;
const ARROW = 28;
const SLOT = PANEL + ARROW;
const PAD = 12;
const LABEL_H = 30;
const ROW_H = PANEL + LABEL_H + 10;

function panelsFor(round: number, rounds: number, snaps: Snapshot[], other: Snapshot[] | null, words: KeyWord[]): Panel[] {
  const find = (list: Snapshot[], r: number, step: Snapshot['step']) => list.find((s) => s.round === r && s.step === step)?.state;
  const at = (r: number, step: Snapshot['step']) => find(snaps, r, step)!;
  const alt = (r: number, step: Snapshot['step']) => (other ? find(other, r, step) : undefined);
  if (round === 0) {
    return [
      { title: 'Plaintext', state: at(0, 'input'), other: alt(0, 'input') },
      { title: 'Round key 0', note: 'the key itself', state: roundKey(words, 0), isKey: true },
      { title: 'AddRoundKey', note: 'XOR the key', state: at(0, 'AddRoundKey'), other: alt(0, 'AddRoundKey'), previous: at(0, 'input') },
    ];
  }
  const start = at(round - 1, 'AddRoundKey');
  const panels: Panel[] = [
    { title: `Round ${round} start`, state: start, other: alt(round - 1, 'AddRoundKey') },
    { title: 'SubBytes', note: 'S-box per byte', state: at(round, 'SubBytes'), other: alt(round, 'SubBytes'), previous: start },
    { title: 'ShiftRows', note: 'row r left by r', state: at(round, 'ShiftRows'), other: alt(round, 'ShiftRows'), previous: at(round, 'SubBytes') },
  ];
  if (round < rounds) panels.push({ title: 'MixColumns', note: 'column matrix', state: at(round, 'MixColumns'), other: alt(round, 'MixColumns'), previous: at(round, 'ShiftRows') });
  panels.push({ title: `Round key ${round}`, state: roundKey(words, round), isKey: true });
  panels.push({ title: 'AddRoundKey', note: 'XOR the key', state: at(round, 'AddRoundKey'), other: alt(round, 'AddRoundKey'), previous: at(round, round < rounds ? 'MixColumns' : 'ShiftRows') });
  return panels;
}

function StateCells({ panel, x, y }: { panel: Panel; x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      {panel.state.map((b, i) => {
        const col = Math.floor(i / 4);
        const row = i % 4;
        const diffBits = panel.other ? hamming([b], [panel.other[i]!]) : 0;
        const changed = !panel.isKey && panel.previous && panel.previous[i] !== b;
        return (
          <g
            key={i}
            className={styles.cell}
            data-changed={(!panel.other && changed) || undefined}
            data-key={panel.isKey || undefined}
            transform={`translate(${col * (CELL + GAP)} ${row * (CELL + GAP)})`}
          >
            <rect
              width={CELL}
              height={CELL}
              style={diffBits > 0 ? { fill: `color-mix(in srgb, var(--domain-2) ${Math.round(18 + diffBits * 8)}%, var(--color-surface))`, stroke: 'var(--domain-2)' } : undefined}
            />
            <text x={CELL / 2} y={CELL / 2 + 0.5} textAnchor="middle" dominantBaseline="central">
              {b.toString(16).padStart(2, '0')}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** The state before and after each step of the round, drawn at its natural size times `scale` (text stays at 12 px or more). */
function RoundView({ panels, perRow, scale }: { panels: Panel[]; perRow: number; scale: number }) {
  const rows = Math.ceil(panels.length / perRow);
  const cols = Math.min(perRow, panels.length);
  const width = PAD * 2 + cols * SLOT - ARROW;
  const height = PAD + rows * ROW_H;
  return (
    <svg className={styles.svg} width={width * scale} height={height * scale} viewBox={`0 0 ${width} ${height}`} data-stage-surface>
      <defs>
        <marker id="aes-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 L8 4 L0 8 Z" className={styles.arrowHead} />
        </marker>
      </defs>
      {panels.map((panel, k) => {
        const col = k % perRow;
        const row = Math.floor(k / perRow);
        const x = PAD + col * SLOT;
        const y = PAD + row * ROW_H;
        const next = panels[k + 1];
        return (
          <g key={k}>
            <text className={styles.panelTitle} x={x} y={y + 12}>
              {panel.title}
            </text>
            {panel.note && (
              <text className={styles.panelNote} x={x} y={y + 28}>
                {panel.note}
              </text>
            )}
            <StateCells panel={panel} x={x} y={y + LABEL_H} />
            {next && !panel.isKey && col < perRow - 1 && !next.isKey && (
              <path d={`M${x + PANEL + 4} ${y + LABEL_H + PANEL / 2} H${x + SLOT - 5}`} className={styles.arrow} markerEnd="url(#aes-arrow)" />
            )}
            {next?.isKey && col < perRow - 1 && (
              <text className={styles.opLabel} x={x + PANEL + 8} y={y + LABEL_H + PANEL / 2 + 5}>
                {'⊕'}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** Bits that differ between the two encryptions after every step, in pixels at scale 1 (12 px text). */
function AvalancheChart({ a, b, selected, width }: { a: Snapshot[]; b: Snapshot[]; selected: number; width: number }) {
  const W = Math.max(340, Math.min(760, width));
  const H = 270;
  const L = 40;
  const R = 12;
  const T = 14;
  const B = 56;
  const n = a.length;
  const x = (i: number) => L + (i / (n - 1)) * (W - L - R);
  const y = (bits: number) => T + (1 - bits / 128) * (H - T - B);
  const points = a.map((s, i) => hamming(s.state, b[i]!.state));
  const rounds = a[a.length - 1]!.round;
  const firstOfRound = (r: number) => a.findIndex((s) => s.round === r);
  const every = rounds > 10 && W < 560 ? 2 : 1;
  return (
    <svg className={styles.chart} width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Number of differing bits between the two encryptions after each step; it grows from ${points[0]} to about 64 within a few rounds`} data-stage-surface>
      {selected > 0 && selected <= rounds && (
        <rect className={styles.chartSel} x={x(firstOfRound(selected))} y={T} width={x(a.findLastIndex((s) => s.round === selected)) - x(firstOfRound(selected))} height={H - T - B} />
      )}
      {[0, 32, 64, 96, 128].map((v) => (
        <g key={v}>
          <line className={v === 64 ? styles.chartRef : styles.chartGrid} x1={L} x2={W - R} y1={y(v)} y2={y(v)} />
          <text x={L - 6} y={y(v) + 4} textAnchor="end">
            {v}
          </text>
        </g>
      ))}
      {Array.from({ length: rounds + 1 }, (_, r) => (r % every === 0 ? (
        <text key={r} x={x(firstOfRound(r))} y={H - B + 18}>
          {r}
        </text>
      ) : null))}
      <text x={L + (W - L - R) / 2} y={H - 10} textAnchor="middle">
        round
      </text>
      <polyline className={styles.chartLine} points={points.map((p, i) => `${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(' ')} />
      {points.map((p, i) => (
        <circle key={i} className={styles.chartDot} cx={x(i)} cy={y(p)} r={2.5} />
      ))}
    </svg>
  );
}

export const AES_META: ExplorerMeta = {
  title: 'Cryptography explorer',
  summary: 'Follow a 4×4 state through every AES round with the key schedule, and flip one input bit to watch it spread. Checked against FIPS-197.',
  aspect: '4 / 3',
};

function parseHexField(text: string, lengths: number[], what: string): { bytes: number[] | null; error: string | null } {
  const bytes = hexToBytes(text);
  if (!bytes) return { bytes: null, error: `${what} must be hexadecimal digits, two per byte.` };
  if (!lengths.includes(bytes.length)) return { bytes: null, error: `${what} has ${bytes.length} bytes; it needs ${lengths.join(' or ')}.` };
  return { bytes, error: null };
}

type View = 'rounds' | 'spread' | 'keys';
const VIEWS = [
  { id: 'rounds', label: 'Rounds' },
  { id: 'spread', label: 'Spread' },
  { id: 'keys', label: 'Keys' },
] as const;

export function useAesMode(active: boolean): ModeFrame {
  const [keyText, setKeyText] = useState(FIPS_VECTORS[1]!.key);
  const [plainText, setPlainText] = useState(FIPS_VECTORS[1]!.plaintext);
  const [vector, setVector] = useState<string | null>('c1');
  const [round, setRound] = useState(1);
  const [avalanche, setAvalanche] = useState(true);
  const [bit, setBit] = useState(0);
  const [view, setView] = useState<View>('rounds');
  const stageRef = useRef<HTMLDivElement | null>(null);
  const width = useElementWidth(stageRef, 720, active);
  const playback = usePlayback({ autoplay: false });
  const carry = useRef(0);

  const key = parseHexField(keyText, [16, 24, 32], 'The key');
  const plain = parseHexField(plainText, [16], 'The block');
  const valid = key.bytes && plain.bytes;
  const rounds = key.bytes ? roundsFor(key.bytes.length) : 10;
  const shownRound = Math.min(round, rounds);

  const flipped = useMemo(() => {
    if (!plain.bytes) return null;
    const copy = plain.bytes.slice();
    copy[bit >> 3]! ^= 0x80 >> (bit & 7);
    return copy;
  }, [plain.bytes, bit]);

  const trace = useMemo(() => (active && valid ? encryptTrace(plain.bytes!, key.bytes!) : null), [active, valid, plain.bytes, key.bytes]);
  const otherTrace = useMemo(() => (active && valid && flipped ? encryptTrace(flipped, key.bytes!) : null), [active, valid, flipped, key.bytes]);

  useAnimationLoop(
    ({ dt }) => {
      carry.current += dt * playback.speedRef.current;
      if (carry.current >= 1.1) {
        carry.current = 0;
        setRound((r) => (r >= rounds ? 0 : r + 1));
      }
    },
    { running: active && playback.playing && !!trace, target: stageRef },
  );
  useEffect(() => {
    if (!active && playback.playing) playback.setPlaying(false);
  }, [active, playback]);

  const panels = trace ? panelsFor(shownRound, rounds, trace.snapshots, avalanche ? otherTrace?.snapshots ?? null : null, trace.words) : [];
  const perRow = width >= 500 ? 3 : 2;
  const naturalW = PAD * 2 + Math.min(perRow, Math.max(1, panels.length)) * SLOT - ARROW;
  const scale = Math.min(1.15, Math.max(1, (width - 40) / naturalW));
  const known = trace ? FIPS_VECTORS.find((v) => v.ciphertext === bytesToHex(trace.output) && v.key === keyText.toLowerCase().replace(/\s/g, '') && v.plaintext === plainText.toLowerCase().replace(/\s/g, '')) : null;
  const finalDiff = trace && otherTrace ? hamming(trace.output, otherTrace.output) : 0;
  const special = trace?.words.slice(4 * shownRound, 4 * shownRound + 4).find((w) => w.how !== 'xor' && w.how !== 'key');
  const keyBits = (key.bytes?.length ?? 16) * 8;

  const applyVector = (id: string) => {
    const v = FIPS_VECTORS.find((x) => x.id === id)!;
    setKeyText(v.key);
    setPlainText(v.plaintext);
    setVector(id);
  };
  const keyHex = (words: KeyWord[], r: number) => words.slice(4 * r, 4 * r + 4).map((w) => bytesToHex(w.bytes));

  const status = trace ? (
    known ? (
      <p className={styles.good} role="status">
        Matches {known.label}: the ciphertext is <span className={styles.mono}>{known.ciphertext}</span>.
      </p>
    ) : (
      <p className={styles.note} role="status">
        Ciphertext: <span className={styles.mono}>{bytesToHex(trace.output)}</span>
      </p>
    )
  ) : (
    <p className={styles.bad} role="status">
      {key.error ?? plain.error ?? 'Enter a valid key and block to see the rounds.'}
    </p>
  );

  return {
    summary: AES_META.summary,
    stage: (
      <Stage label="The AES state through one round" containerRef={stageRef} aspect="4 / 3" narrowAspect="4 / 5" snapshotName="aes-round" snapshot={view !== 'keys'}>
        {view === 'rounds' && (
          <StagePane label="The state through the steps of one round" hud={2} center>
            {status}
            {trace && <RoundView panels={panels} perRow={perRow} scale={scale} />}
          </StagePane>
        )}
        {view === 'spread' && (
          <StagePane label="How one flipped bit spreads" hud={2} center>
            {status}
            {avalanche && trace && otherTrace ? (
              <div className={styles.chartBlock}>
                <p className={styles.chartTitle}>Bits that differ after each step, with input bit {bit} flipped (of 128)</p>
                <AvalancheChart a={trace.snapshots} b={otherTrace.snapshots} selected={shownRound} width={width - 48} />
              </div>
            ) : (
              <p className={styles.note}>Switch on “Flip one input bit” in the panel to see the spread.</p>
            )}
          </StagePane>
        )}
        {view === 'keys' && (
          <StagePane label="The key schedule" hud={2}>
            {status}
            {trace && (
              <div className={styles.stack}>
                <p className={styles.chartTitle}>Words w[4r] to w[4r+3] of each round key</p>
                <table className={styles.table} aria-label="Key schedule: the round keys">
                  <thead>
                    <tr>
                      <th scope="col">Round</th>
                      <th scope="col">w[4r]</th>
                      <th scope="col">w[4r+1]</th>
                      <th scope="col">w[4r+2]</th>
                      <th scope="col">w[4r+3]</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from({ length: rounds + 1 }, (_, r) => (
                      <tr key={r} data-active={r === shownRound || undefined}>
                        <td>{r}</td>
                        {keyHex(trace.words, r).map((w, i) => (
                          <td key={i} className={styles.mono}>
                            {w}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {special?.rot && special.sub && (
                  <p className={styles.note}>
                    Round key {shownRound}, first word: RotWord({bytesToHex(trace.words[special.index - 1]!.bytes)}) = {bytesToHex(special.rot)}; SubWord = {bytesToHex(special.sub)}
                    {special.rcon !== undefined ? `; XOR Rcon ${special.rcon.toString(16).padStart(2, '0')}000000` : ''}; then XOR the word {key.bytes ? key.bytes.length / 4 : 4} positions earlier.
                  </p>
                )}
              </div>
            )}
          </StagePane>
        )}
      </Stage>
    ),
    transport: (
      <>
        <Transport
          playing={playback.playing}
          onPlayPause={playback.toggle}
          onStep={() => setRound((r) => (r >= rounds ? 0 : r + 1))}
          onReset={() => setRound(0)}
          speed={playback.speed}
          onSpeedChange={playback.setSpeed}
          subject="round animation"
        />
        <ViewSwitch label="View" items={VIEWS} value={view} onChange={setView} />
      </>
    ),
    hud: [
      { label: 'Round', value: `${shownRound} of ${rounds}` },
      { label: 'Differing bits', value: avalanche && otherTrace ? finalDiff : '–', decimals: 0 },
    ],
    formulas: <Formula tex={String.raw`S(b) = v \oplus (v\lll 1) \oplus (v\lll 2) \oplus (v\lll 3) \oplus (v\lll 4) \oplus \mathtt{63},\quad v = b^{-1}\ \text{in } \mathrm{GF}(2^8)`} />,
    legend:
      view === 'rounds' ? (
        <Legend
          label="Cells"
          items={[
            { color: 'var(--domain-1)', label: 'Changed by this step', shape: 'square' },
            { color: 'var(--domain-4)', label: 'Round key', shape: 'square' },
            ...(avalanche ? [{ color: 'var(--domain-2)', label: 'Differs from the flipped-bit run', shape: 'square' as const }] : []),
          ]}
        />
      ) : undefined,
    controls: (
      <>
        <Presets
          items={FIPS_VECTORS.map((v) => ({ id: v.id, label: v.label, hint: `Key ${v.key.length * 4} bits: ciphertext ${v.ciphertext.slice(0, 8)}…` }))}
          value={vector}
          onChange={applyVector}
          label="Test vectors from FIPS-197"
        />
        <PanelSection title="Input" summary={`AES-${keyBits}`}>
          <TextField label="Key (hex)" name="key" value={keyText} onChange={(v) => { setKeyText(v); setVector(null); }} error={key.error} hint="16, 24 or 32 bytes." />
          <TextField label="Block (hex)" name="block" value={plainText} onChange={(v) => { setPlainText(v); setVector(null); }} error={plain.error} hint="One 16-byte block." />
          <Select
            label="Key size"
            value={key.bytes ? key.bytes.length * 8 : 128}
            options={KEY_SIZES.map((s) => ({ value: s as number, label: `AES-${s}` }))}
            onChange={(size) => {
              setKeyText(bytesToHex(Array.from({ length: size / 8 }, (_, i) => i)));
              setVector(null);
            }}
          />
        </PanelSection>
        <PanelSection title="Round" summary={`${shownRound} of ${rounds}`}>
          <Slider label="Round" value={shownRound} onChange={(v) => setRound(Math.round(v))} min={0} max={rounds} step={1} decimals={0} hint="Round 0 adds the key." />
        </PanelSection>
        <PanelSection title="Avalanche" defaultOpen={false} summary={avalanche ? `on, bit ${bit}` : 'off'}>
          <Toggle label="Flip one input bit" checked={avalanche} onChange={setAvalanche} />
          <Slider label="Bit to flip" value={bit} onChange={(v) => setBit(Math.round(v))} min={0} max={127} step={1} decimals={0} hint={`Byte ${bit >> 3}, bit ${7 - (bit & 7)} from the least significant.`} />
        </PanelSection>
      </>
    ),
    readouts: (
      <Readouts label="The encryption">
        <LongReadout label="Ciphertext" value={trace ? bytesToHex(trace.output) : '–'} />
        <Readout label="Rounds" tex="N_r" value={rounds} decimals={0} note={`key of ${keyBits} bits: ${key.bytes ? key.bytes.length / 4 : 4} words`} />
        <Readout label="Differing output bits" value={avalanche && otherTrace ? finalDiff : '–'} decimals={0} note={avalanche ? 'of 128, after flipping one input bit' : 'switch on the bit flip'} />
      </Readouts>
    ),
    model: (
      <Formula
        display
        tex={String.raw`\begin{pmatrix} s'_0\\ s'_1\\ s'_2\\ s'_3\end{pmatrix} = \begin{pmatrix} 2&3&1&1\\ 1&2&3&1\\ 1&1&2&3\\ 3&1&1&2\end{pmatrix}\begin{pmatrix} s_0\\ s_1\\ s_2\\ s_3\end{pmatrix},\quad N_r = ${rounds}`}
      />
    ),
    about: 'The state is a column-major 4×4 array of bytes, as in FIPS-197. SubBytes inverts each byte in GF(2⁸) and applies the affine map; the project computes it bitsliced, with the same values as the table. Appendix B and C vectors are checked, the first round of appendix B step by step.',
    keys: [{ keys: 'F', action: 'Full screen' }],
  };
}
