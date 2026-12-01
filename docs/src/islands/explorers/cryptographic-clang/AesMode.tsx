import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, ControlGroup, ExplorerFrame, Formula, Legend, Readout, Readouts, Select, Slider, Stage, Transport, useAnimationLoop, usePlayback, type ExplorerMeta } from '../../kit';
import { TextField } from '../_shared/TextField';
import shared from '../_shared/shared.module.css';
import { FIPS_VECTORS, KEY_SIZES, bytesToHex, encryptTrace, hamming, hexToBytes, roundKey, roundsFor, type KeyWord, type Snapshot } from './aes';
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

const CELL = 24;
const TOP_PAD = 30;
const GAP = 2;
const PANEL = 4 * CELL + 3 * GAP;
const PAD = 12;
const LABEL_H = 26;

function panelsFor(round: number, rounds: number, snaps: Snapshot[], other: Snapshot[] | null, words: KeyWord[]): Panel[] {
  const find = (list: Snapshot[], r: number, step: Snapshot['step']) => list.find((s) => s.round === r && s.step === step)?.state;
  const at = (r: number, step: Snapshot['step']) => find(snaps, r, step)!;
  const alt = (r: number, step: Snapshot['step']) => (other ? find(other, r, step) : undefined);
  if (round === 0) {
    return [
      { title: 'Plaintext', state: at(0, 'input'), other: alt(0, 'input') },
      { title: 'Round key 0 (the key)', state: roundKey(words, 0), isKey: true },
      { title: 'AddRoundKey', note: 'XOR with the key', state: at(0, 'AddRoundKey'), other: alt(0, 'AddRoundKey'), previous: at(0, 'input') },
    ];
  }
  const start = at(round - 1, 'AddRoundKey');
  const panels: Panel[] = [
    { title: `Round ${round} start`, state: start, other: alt(round - 1, 'AddRoundKey') },
    { title: 'SubBytes', note: 'S-box on every byte', state: at(round, 'SubBytes'), other: alt(round, 'SubBytes'), previous: start },
    { title: 'ShiftRows', note: 'row r left by r', state: at(round, 'ShiftRows'), other: alt(round, 'ShiftRows'), previous: at(round, 'SubBytes') },
  ];
  if (round < rounds) panels.push({ title: 'MixColumns', note: 'columns times 3x³+x²+x+2', state: at(round, 'MixColumns'), other: alt(round, 'MixColumns'), previous: at(round, 'ShiftRows') });
  panels.push({ title: `Round key ${round}`, state: roundKey(words, round), isKey: true });
  panels.push({ title: 'AddRoundKey', note: 'XOR with the round key', state: at(round, 'AddRoundKey'), other: alt(round, 'AddRoundKey'), previous: at(round, round < rounds ? 'MixColumns' : 'ShiftRows') });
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

function RoundView({ panels, perRow }: { panels: Panel[]; perRow: number }) {
  const slot = PANEL + 26;
  const rows = Math.ceil(panels.length / perRow);
  const cols = Math.min(perRow, panels.length);
  const width = PAD * 2 + cols * slot - 26;
  const height = PAD + TOP_PAD + rows * (PANEL + LABEL_H + 12);
  return (
    <svg className={styles.svg} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" data-stage-surface>
      <defs>
        <marker id="aes-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 L8 4 L0 8 Z" className={styles.arrowHead} />
        </marker>
      </defs>
      {panels.map((panel, k) => {
        const col = k % perRow;
        const row = Math.floor(k / perRow);
        const x = PAD + col * slot;
        const y = TOP_PAD + row * (PANEL + LABEL_H + 12);
        const next = panels[k + 1];
        return (
          <g key={k}>
            <text className={styles.panelTitle} x={x} y={y + 9}>
              {panel.title}
            </text>
            {panel.note && (
              <text className={styles.panelNote} x={x} y={y + 20}>
                {panel.note}
              </text>
            )}
            <StateCells panel={panel} x={x} y={y + LABEL_H} />
            {next && !panel.isKey && col < perRow - 1 && k + 1 < panels.length && !next.isKey && (
              <path d={`M${x + PANEL + 4} ${y + LABEL_H + PANEL / 2} H${x + slot - 5}`} className={styles.arrow} markerEnd="url(#aes-arrow)" />
            )}
            {next?.isKey && col < perRow - 1 && <text className={styles.opLabel} x={x + PANEL + 6} y={y + LABEL_H + PANEL / 2 + 3}>{'→'}</text>}
          </g>
        );
      })}
    </svg>
  );
}

function AvalancheChart({ a, b, selected }: { a: Snapshot[]; b: Snapshot[]; selected: number }) {
  const W = 520;
  const H = 150;
  const L = 34;
  const R = 8;
  const T = 10;
  const B = 24;
  const n = a.length;
  const x = (i: number) => L + (i / (n - 1)) * (W - L - R);
  const y = (bits: number) => T + (1 - bits / 128) * (H - T - B);
  const points = a.map((s, i) => hamming(s.state, b[i]!.state));
  const rounds = a[a.length - 1]!.round;
  const firstOfRound = (r: number) => a.findIndex((s) => s.round === r);
  return (
    <svg className={styles.chart} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Number of differing bits between the two encryptions after each step; it grows from ${points[0]} to about 64 within a few rounds`}>
      {selected > 0 && selected <= rounds && (
        <rect className={styles.chartSel} x={x(firstOfRound(selected))} y={T} width={x(a.findLastIndex((s) => s.round === selected)) - x(firstOfRound(selected))} height={H - T - B} />
      )}
      {[0, 32, 64, 96, 128].map((v) => (
        <g key={v}>
          <line className={v === 64 ? styles.chartRef : styles.chartGrid} x1={L} x2={W - R} y1={y(v)} y2={y(v)} />
          <text x={L - 5} y={y(v) + 3} textAnchor="end">
            {v}
          </text>
        </g>
      ))}
      {Array.from({ length: rounds + 1 }, (_, r) => (
        <text key={r} x={x(firstOfRound(r))} y={H - 8}>
          {r}
        </text>
      ))}
      <text x={W - R} y={T + 8} textAnchor="end">
        steps, grouped by round
      </text>
      <polyline className={styles.chartLine} points={points.map((p, i) => `${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(' ')} />
      {points.map((p, i) => (
        <circle key={i} className={styles.chartDot} cx={x(i)} cy={y(p)} r={2} />
      ))}
    </svg>
  );
}

export const AES_META: ExplorerMeta = {
  title: 'Cryptography explorer: AES rounds',
  summary:
    'Follow a 4×4 state through SubBytes, ShiftRows, MixColumns and AddRoundKey for every round, with the key schedule, and flip one input bit to watch it spread. Checked against the FIPS-197 test vectors.',
  aspect: '3 / 2',
};

function parseHexField(text: string, lengths: number[], what: string): { bytes: number[] | null; error: string | null } {
  const bytes = hexToBytes(text);
  if (!bytes) return { bytes: null, error: `${what} must be hexadecimal digits, two per byte.` };
  if (!lengths.includes(bytes.length)) return { bytes: null, error: `${what} has ${bytes.length} bytes; it needs ${lengths.join(' or ')}.` };
  return { bytes, error: null };
}

export function AesMode({ tabs }: { tabs: ReactNode }) {
  const [keyText, setKeyText] = useState(FIPS_VECTORS[1]!.key);
  const [plainText, setPlainText] = useState(FIPS_VECTORS[1]!.plaintext);
  const [vector, setVector] = useState<string | null>('c1');
  const [round, setRound] = useState(1);
  const [avalanche, setAvalanche] = useState(true);
  const [bit, setBit] = useState(0);
  const [width, setWidth] = useState(720);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const playback = usePlayback({ autoplay: false });
  const carry = useRef(0);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const o = new ResizeObserver(() => setWidth(el.getBoundingClientRect().width));
    o.observe(el);
    setWidth(el.getBoundingClientRect().width);
    return () => o.disconnect();
  }, []);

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

  const trace = useMemo(() => (valid ? encryptTrace(plain.bytes!, key.bytes!) : null), [valid, plain.bytes, key.bytes]);
  const otherTrace = useMemo(() => (valid && flipped ? encryptTrace(flipped, key.bytes!) : null), [valid, flipped, key.bytes]);

  useAnimationLoop(
    ({ dt }) => {
      carry.current += dt * playback.speedRef.current;
      if (carry.current >= 1.1) {
        carry.current = 0;
        setRound((r) => (r >= rounds ? 0 : r + 1));
      }
    },
    { running: playback.playing && !!trace, target: stageRef },
  );

  const panels = trace ? panelsFor(shownRound, rounds, trace.snapshots, avalanche ? otherTrace?.snapshots ?? null : null, trace.words) : [];
  const perRow = width >= 640 ? Math.min(panels.length, 6) : width >= 420 ? 3 : 2;
  const known = trace ? FIPS_VECTORS.find((v) => v.ciphertext === bytesToHex(trace.output) && v.key === keyText.toLowerCase().replace(/\s/g, '') && v.plaintext === plainText.toLowerCase().replace(/\s/g, '')) : null;
  const finalDiff = trace && otherTrace ? hamming(trace.output, otherTrace.output) : 0;
  const special = trace?.words.slice(4 * shownRound, 4 * shownRound + 4).find((w) => w.how !== 'xor' && w.how !== 'key');
  const rows = Math.ceil(panels.length / Math.max(1, perRow));
  const aspectW = PAD * 2 + Math.min(perRow, Math.max(1, panels.length)) * (PANEL + 26) - 26;
  const aspectH = PAD + TOP_PAD + rows * (PANEL + LABEL_H + 12);
  const aspect = `${aspectW} / ${Math.max(aspectH, Math.round(aspectW / 3.2))}`;

  const applyVector = (id: string) => {
    const v = FIPS_VECTORS.find((x) => x.id === id)!;
    setKeyText(v.key);
    setPlainText(v.plaintext);
    setVector(id);
  };

  const keyHex = (words: KeyWord[], r: number) => words.slice(4 * r, 4 * r + 4).map((w) => bytesToHex(w.bytes));

  return (
    <ExplorerFrame
      title={AES_META.title}
      summary={AES_META.summary}
      actions={tabs}
      formulas={
        <div className={styles.formulaStack} tabIndex={0} role="group" aria-label="Governing formulas">
          <Formula display tex={String.raw`S(b) = v \oplus (v\lll 1) \oplus (v\lll 2) \oplus (v\lll 3) \oplus (v\lll 4) \oplus \mathtt{63},\quad v = b^{254} = b^{-1}`} />
          <Formula display tex={String.raw`\begin{pmatrix} s'_0\\ s'_1\\ s'_2\\ s'_3\end{pmatrix} = \begin{pmatrix} 2&3&1&1\\ 1&2&3&1\\ 1&1&2&3\\ 3&1&1&2\end{pmatrix}\begin{pmatrix} s_0\\ s_1\\ s_2\\ s_3\end{pmatrix},\qquad N_r = ${rounds}\ \text{rounds for a ${(key.bytes?.length ?? 16) * 8}-bit key}`} />
        </div>
      }
      stage={
        <Stage label="The AES state through one round" containerRef={stageRef} aspect={aspect} narrowAspect={aspect} maxHeight="70vh" snapshotName="aes-round">
          {trace ? <RoundView panels={panels} perRow={perRow} /> : <p className={shared.textHint} style={{ padding: 'var(--space-4)' }}>Enter a valid key and block to see the rounds.</p>}
        </Stage>
      }
      transport={
        <Transport
          playing={playback.playing}
          onPlayPause={playback.toggle}
          onStep={() => setRound((r) => (r >= rounds ? 0 : r + 1))}
          onReset={() => setRound(0)}
          speed={playback.speed}
          onSpeedChange={playback.setSpeed}
          subject="round animation"
        />
      }
      legend={
        <Legend
          label="Cells"
          items={[
            { color: 'var(--domain-1)', label: 'Byte changed by this step', shape: 'square' },
            { color: 'var(--domain-4)', label: 'Round key', shape: 'square' },
            ...(avalanche ? [{ color: 'var(--domain-2)', label: 'Bits that differ from the encryption with one flipped input bit (stronger = more bits)', shape: 'square' as const }] : []),
          ]}
        />
      }
      readouts={
        <>
          {known ? (
            <p className={styles.good} role="status">
              Matches {known.label}: the ciphertext is {known.ciphertext}.
            </p>
          ) : (
            trace && (
              <p className={styles.note} role="status">
                Ciphertext: <span className={styles.mono}>{bytesToHex(trace.output)}</span>
              </p>
            )
          )}
          <Readouts label="The encryption">
            <Readout label="Ciphertext" wide value={trace ? bytesToHex(trace.output) : '–'} />
            <Readout label="Rounds" tex="N_r" value={rounds} decimals={0} note={`key of ${(key.bytes?.length ?? 16) * 8} bits: ${key.bytes ? key.bytes.length / 4 : 4} words`} />
            <Readout label="Differing output bits" value={avalanche && otherTrace ? finalDiff : '–'} decimals={0} note={avalanche ? 'of 128, after flipping one input bit' : 'switch on the bit flip'} />
          </Readouts>
          {avalanche && trace && otherTrace && (
            <div className={styles.chartBlock}>
              <p className={styles.chartTitle}>Avalanche: bits that differ after each step, when input bit {bit} is flipped</p>
              <AvalancheChart a={trace.snapshots} b={otherTrace.snapshots} selected={shownRound} />
            </div>
          )}
          {trace && (
            <div className={styles.stack}>
              <p className={styles.chartTitle}>Key schedule (words w[4r] to w[4r+3] of each round key)</p>
              <div className={styles.scroll} tabIndex={0} role="group" aria-label="Key schedule: the round keys">
                <table className={styles.table}>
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
              </div>
              {special?.rot && special.sub && (
                <p className={styles.note}>
                  Round key {shownRound}, first word: RotWord({bytesToHex(trace.words[special.index - 1]!.bytes)}) = {bytesToHex(special.rot)}; SubWord = {bytesToHex(special.sub)}
                  {special.rcon !== undefined ? `; XOR Rcon ${special.rcon.toString(16).padStart(2, '0')}000000` : ''}; then XOR the word {key.bytes ? key.bytes.length / 4 : 4} positions earlier.
                </p>
              )}
            </div>
          )}
        </>
      }
      controls={
        <>
          <ControlGroup title="Input">
            <div className={shared.chips} role="group" aria-label="Test vectors from FIPS-197">
              {FIPS_VECTORS.map((v) => (
                <button key={v.id} type="button" className={shared.chip} aria-pressed={vector === v.id} onClick={() => applyVector(v.id)}>
                  {v.label}
                </button>
              ))}
            </div>
            <TextField label="Key (hex)" name="key" value={keyText} onChange={(v) => { setKeyText(v); setVector(null); }} error={key.error} hint="16, 24 or 32 bytes for AES-128, AES-192 or AES-256." />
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
          </ControlGroup>
          <ControlGroup title="Round">
            <Slider label="Round" value={shownRound} onChange={(v) => setRound(Math.round(v))} min={0} max={rounds} step={1} decimals={0} hint="Round 0 adds the key; the last round has no MixColumns." />
          </ControlGroup>
          <ControlGroup title="Avalanche">
            <Button size="sm" pressed={avalanche} onClick={() => setAvalanche(!avalanche)}>
              {avalanche ? 'Flipping one input bit' : 'Flip one input bit'}
            </Button>
            <Slider label="Bit to flip" value={bit} onChange={(v) => setBit(Math.round(v))} min={0} max={127} step={1} decimals={0} hint={`Byte ${bit >> 3}, bit ${7 - (bit & 7)} counted from the least significant.`} />
          </ControlGroup>
        </>
      }
      footer={
        <p>
          The state is a column-major 4×4 array of bytes, as in FIPS-197. SubBytes inverts each byte in GF(2<sup>8</sup>) and applies the affine map (the project computes this in a tower field with bitsliced AND and XOR instead of a table; the values are the same).
          Test vectors: appendix B and C of FIPS-197 for 128, 192 and 256-bit keys; the first round of appendix B is checked step by step.
        </p>
      }
    />
  );
}
