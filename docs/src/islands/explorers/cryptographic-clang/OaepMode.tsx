import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { Button, ButtonRow, Formula, Legend, PanelSection, Readout, Readouts, Stage, type ExplorerMeta } from '../../kit';
import { TextField } from '../_shared/TextField';
import { LongReadout, StagePane, ViewSwitch } from '../_shared/StageView';
import { bytesToHex, hexToBytes } from './aes';
import { OAEP_OVERHEAD, TEST_KEY, bigToBytes, bytesToBig, modPow, oaepDecode, oaepEncode, privateCrt, rsaPublic } from './rsa';
import { utf8 } from './sha256';
import type { ModeFrame } from './mode';
import styles from './crypto.module.css';

export const OAEP_META: ExplorerMeta = {
  title: 'Cryptography explorer',
  summary: 'Encrypt with RSA-OAEP under the project’s 2048-bit test key and watch the seed and the data block mask each other. Any change makes decryption fail.',
  aspect: '4 / 3',
};

const trunc = (hex: string, n = 64) => (hex.length > n ? `${hex.slice(0, n)}… (${hex.length / 2} bytes)` : hex);
const randomSeed = () => Array.from(crypto.getRandomValues(new Uint8Array(32)));

function Box({ x, y, w, h = 44, label, sub, color }: { x: number; y: number; w: number; h?: number; label: string; sub?: string; color: string }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={6} fill={`color-mix(in srgb, ${color} 30%, var(--color-surface))`} stroke={color} />
      <text x={x + w / 2} y={y + (sub ? 19 : h / 2 + 0.5)} textAnchor="middle" dominantBaseline={sub ? undefined : 'central'} fill="var(--color-fg)" fontFamily="var(--font-sans)" fontSize={12} fontWeight={650}>
        {label}
      </text>
      {sub && (
        <text x={x + w / 2} y={y + 35} textAnchor="middle" fill="var(--color-fg-muted)" fontFamily="var(--font-sans)" fontSize={12}>
          {sub}
        </text>
      )}
    </g>
  );
}

function XorNode({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={12} fill="var(--color-surface)" stroke="var(--stage-ink)" strokeWidth={1.5} />
      <path d={`M${x - 7} ${y}H${x + 7}M${x} ${y - 7}V${y + 7}`} stroke="var(--stage-ink)" strokeWidth={1.5} />
    </g>
  );
}

/** The two-round Feistel-like structure of OAEP: seed and DB mask each other through MGF1. Natural size 720 x 360, text 12 px. */
function OaepDiagram({ psLength, messageLength, k, scale }: { psLength: number; messageLength: number; k: number; scale: number }) {
  const line = { stroke: 'var(--stage-ink-muted)', strokeWidth: 1.5, fill: 'none', markerEnd: 'url(#oaep-arrow)' } as const;
  const dbLen = k - 33;
  const parts = [
    { label: 'H(L)', n: 32, color: 'var(--domain-3)', min: 44 },
    { label: '00…', n: psLength, color: 'var(--domain-4)', min: 34 },
    { label: '01', n: 1, color: 'var(--domain-8)', min: 26 },
    { label: 'M', n: messageLength, color: 'var(--domain-1)', min: 26 },
  ];
  const BAR = 260;
  const raw = parts.map((p) => Math.max(p.min, (p.n / dbLen) * BAR));
  const total = raw.reduce((a, b) => a + b, 0);
  const widths = raw.map((w) => (w / total) * BAR);
  let px = 16;
  return (
    <svg className={styles.svg} width={720 * scale} height={316 * scale} viewBox="0 0 720 316" data-stage-surface role="img" aria-label="The OAEP encoding: the seed and the data block mask each other">
      <defs>
        <marker id="oaep-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 L8 4 L0 8 Z" className={styles.arrowHead} />
        </marker>
      </defs>
      <text x={16} y={18} fill="var(--stage-ink)" fontFamily="var(--font-sans)" fontSize={12} fontWeight={650}>
        Encoding: two masks, each depending on all of the other half
      </text>
      {/* top lane: seed -> xor -> maskedSeed */}
      <Box x={16} y={34} w={130} label="seed" sub="32 random bytes" color="var(--domain-2)" />
      <path d="M146 56H468" {...line} />
      <XorNode x={480} y={56} />
      <path d="M492 56H566" {...line} />
      <Box x={570} y={34} w={134} label="maskedSeed" sub="32 bytes" color="var(--domain-2)" />
      {/* MGF1 paths */}
      <path d="M81 78V140H330V236" {...line} />
      <path d="M440 250V150H480V68" {...line} />
      <Box x={150} y={125} w={130} h={30} label="MGF1(seed)" color="var(--domain-5)" />
      <Box x={420} y={135} w={150} h={30} label="MGF1(maskedDB)" color="var(--domain-5)" />
      {/* bottom lane: DB -> xor -> maskedDB */}
      <text x={16} y={222} fill="var(--stage-ink)" fontFamily="var(--font-sans)" fontSize={12} fontWeight={650}>
        DB = H(L) ‖ 00…0 ‖ 01 ‖ M ({dbLen} bytes)
      </text>
      {parts.map((p, i) => {
        const w = widths[i]!;
        const x0 = px;
        px += w;
        return (
          <g key={i}>
            <rect x={x0} y={238} width={Math.max(w - 1, 2)} height={24} rx={3} fill={`color-mix(in srgb, ${p.color} 40%, var(--color-surface))`} stroke={p.color} />
            {w >= 28 && (
              <text x={x0 + w / 2} y={251} textAnchor="middle" dominantBaseline="central" fill="var(--color-fg)" fontFamily="var(--font-mono)" fontSize={12}>
                {p.label}
              </text>
            )}
          </g>
        );
      })}
      <path d="M280 250H317" {...line} />
      <XorNode x={330} y={250} />
      <path d="M342 250H566" {...line} />
      <Box x={570} y={228} w={134} label="maskedDB" sub={`${dbLen} bytes`} color="var(--domain-1)" />
      <text x={16} y={300} fill="var(--stage-ink)" fontFamily="var(--font-mono)" fontSize={12}>
        EM = 00 ‖ maskedSeed ‖ maskedDB ({k} bytes), c = EM^e mod n
      </text>
    </svg>
  );
}

type View = 'diagram' | 'ciphertext' | 'textbook';
const VIEWS = [
  { id: 'diagram', label: 'Diagram' },
  { id: 'ciphertext', label: 'Ciphertext' },
  { id: 'textbook', label: 'Textbook' },
] as const;

export function useOaepMode(active: boolean): ModeFrame {
  const [message, setMessage] = useState('attack at dawn');
  const [label, setLabel] = useState('');
  const [seed, setSeed] = useState<number[]>(() => Array.from({ length: 32 }, (_, i) => i));
  const [seedText, setSeedText] = useState(bytesToHex(Array.from({ length: 32 }, (_, i) => i)));
  const [previous, setPrevious] = useState<string | null>(null);
  const [wrongLabel, setWrongLabel] = useState(false);
  const [flipBit, setFlipBit] = useState(false);
  const [view, setView] = useState<View>('diagram');
  const stageRef = useRef<HTMLDivElement | null>(null);
  const k = 256;
  const dMessage = useDeferredValue(message);
  const dLabel = useDeferredValue(label);

  const msgBytes = useMemo(() => utf8(dMessage), [dMessage]);
  const max = k - OAEP_OVERHEAD;
  const tooLong = msgBytes.length > max;
  const seedParsed = hexToBytes(seedText);
  const seedError = !seedParsed || seedParsed.length !== 32 ? 'The seed is 32 bytes: 64 hex digits.' : null;
  const usedSeed = seedParsed && seedParsed.length === 32 ? seedParsed : seed;

  const result = useMemo(() => {
    if (!active || tooLong) return null;
    const encoding = oaepEncode(msgBytes, utf8(dLabel), usedSeed, k);
    const c = rsaPublic(bytesToBig(encoding.em), TEST_KEY);
    const cipher = bigToBytes(c, k);
    return { encoding, cipher };
  }, [active, msgBytes, dLabel, usedSeed, tooLong]);

  const decrypted = useMemo(() => {
    if (!result) return null;
    const cipher = result.cipher.slice();
    if (flipBit) cipher[100]! ^= 0x10;
    const c = bytesToBig(cipher);
    if (c >= TEST_KEY.n) return { ok: false as const, text: null };
    const em = bigToBytes(privateCrt(c, TEST_KEY), k);
    const plain = oaepDecode(em, utf8(wrongLabel ? `${dLabel}x` : dLabel));
    return plain ? { ok: true as const, text: new TextDecoder().decode(new Uint8Array(plain)) } : { ok: false as const, text: null };
  }, [result, flipBit, wrongLabel, dLabel]);

  const textbook = useMemo(() => (active && msgBytes.length > 0 && msgBytes.length < 200 ? modPow(bytesToBig(msgBytes), TEST_KEY.e, TEST_KEY.n) : null), [active, msgBytes]);
  const e = result?.encoding;
  const hex = (b: number[]) => bytesToHex(b);
  const cipherHex = result ? hex(result.cipher) : '';

  const reseed = () => {
    if (cipherHex) setPrevious(cipherHex);
    const s = randomSeed();
    setSeed(s);
    setSeedText(bytesToHex(s));
  };

  const status = decrypted ? (
    <p className={decrypted.ok ? styles.good : styles.bad} role="status">
      {decrypted.ok
        ? `Decryption succeeds and returns “${decrypted.text}”.`
        : wrongLabel
          ? 'Decryption fails: the label hash inside the block does not match. Every kind of failure gives the same answer, so an attacker learns nothing from the way it fails.'
          : 'Decryption fails: the changed ciphertext decodes to a block whose padding is wrong (every kind of failure gives the same answer).'}
    </p>
  ) : (
    <p className={styles.bad} role="status">
      {tooLong ? 'The message is too long for this key.' : 'Nothing to show yet.'}
    </p>
  );

  return {
    summary: OAEP_META.summary,
    stage: (
      <Stage label="The OAEP encoding: seed and data block masking each other" containerRef={stageRef} aspect="4 / 3" narrowAspect="4 / 5" snapshot={view === 'diagram'}>
        {view === 'diagram' && (
          <StagePane label="The OAEP encoding" hud={2} center dock={false}>
            {result && <OaepDiagram psLength={result.encoding.psLength} messageLength={msgBytes.length} k={k} scale={1} />}
          </StagePane>
        )}
        {view === 'ciphertext' && (
          <StagePane label="The ciphertext" hud={2} dock={false}>
            {result && (
              <div className={styles.stack}>
                <p className={styles.chartTitle}>Ciphertext c, {k} bytes</p>
                <pre className={styles.hexBlock} tabIndex={0} aria-label="Ciphertext in hexadecimal">
                  {cipherHex}
                </pre>
                {previous && (
                  <>
                    <p className={styles.chartTitle}>The previous ciphertext of the same message, with another seed</p>
                    <pre className={styles.hexBlock} tabIndex={0} aria-label="Previous ciphertext in hexadecimal">
                      {trunc(previous, 160)}
                    </pre>
                    <p className={styles.note}>{previous === cipherHex ? 'Identical: the seed has not changed.' : 'Completely different: the random seed changes every bit of the block, so equal messages cannot be recognised.'}</p>
                  </>
                )}
              </div>
            )}
          </StagePane>
        )}
        {view === 'textbook' && (
          <StagePane label="Compared with textbook RSA" hud={2} dock={false}>
            <div className={styles.stack}>
              <p className={styles.chartTitle}>The same message, with and without padding</p>
              <table className={styles.table} aria-label="OAEP compared with textbook RSA">
                <thead>
                  <tr>
                    <th scope="col">Scheme</th>
                    <th scope="col">Ciphertext of this message</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Textbook RSA</td>
                    <td className={styles.mono}>{textbook !== null ? `${trunc(textbook.toString(16), 48)}, every time` : 'a fixed number'}</td>
                  </tr>
                  <tr>
                    <td>OAEP</td>
                    <td className={styles.mono}>{trunc(cipherHex, 48)}, new with every seed</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </StagePane>
        )}
      </Stage>
    ),
    views: <ViewSwitch label="View" tone="panel" size="sm" items={VIEWS} value={view} onChange={setView} />,
    hud: [
      { label: 'Message', value: msgBytes.length, decimals: 0, unit: 'bytes' },
      { label: 'Decryption', value: decrypted ? (decrypted.ok ? 'succeeds' : 'fails') : '–' },
    ],
    formulas: <Formula tex={String.raw`\mathit{maskedDB} = DB \oplus \mathrm{MGF1}(\mathit{seed}),\qquad \mathit{maskedSeed} = \mathit{seed} \oplus \mathrm{MGF1}(\mathit{maskedDB})`} />,
    legend:
      view === 'diagram' ? (
        <Legend
          label="Parts"
          items={[
            { color: 'var(--domain-2)', label: 'Seed and masked seed', shape: 'square' },
            { color: 'var(--domain-1)', label: 'Message and masked data block', shape: 'square' },
            { color: 'var(--domain-4)', label: 'Zero padding PS', shape: 'square' },
            { color: 'var(--domain-3)', label: 'Hash of the label', shape: 'square' },
          ]}
        />
      ) : undefined,
    controls: (
      <>
        <PanelSection title="Message" summary={`${msgBytes.length} bytes`}>
          <TextField label="Message" name="message" rows={3} value={message} onChange={setMessage} error={tooLong ? `${msgBytes.length} bytes: at most ${max} fit in a ${k}-byte block.` : null} />
          <TextField label="Label L (optional)" name="label" value={label} onChange={setLabel} />
        </PanelSection>
        <PanelSection title="Seed" defaultOpen={false} summary={`${seedText.slice(0, 8)}…`}>
          <TextField label="Seed (32 bytes, hex)" name="seed" wrap value={seedText} onChange={(v) => { setSeedText(v); const b = hexToBytes(v); if (b && b.length === 32) setSeed(b); }} error={seedError} />
          <ButtonRow>
            <Button size="sm" onClick={reseed}>
              New random seed
            </Button>
          </ButtonRow>
        </PanelSection>
        <PanelSection title="Attack the ciphertext" summary={wrongLabel ? 'wrong label' : flipBit ? 'bit flipped' : 'none'}>
          <Button size="sm" pressed={wrongLabel} onClick={() => setWrongLabel(!wrongLabel)}>
            {wrongLabel ? 'Decrypting with the wrong label' : 'Decrypt with the wrong label'}
          </Button>
          <Button size="sm" pressed={flipBit} onClick={() => setFlipBit(!flipBit)}>
            {flipBit ? 'One ciphertext bit is flipped' : 'Flip one ciphertext bit'}
          </Button>
        </PanelSection>
      </>
    ),
    readouts: e ? (
      <>
        {status}
        <Readouts label="The blocks">
        <Readout label="Message" tex="M" value={`${msgBytes.length} bytes`} note={`at most ${max} for a ${k}-byte modulus`} />
        <Readout label="Zero padding" tex="PS" value={`${e.psLength} bytes`} />
        <LongReadout label="Label hash H(L)" value={hex(e.lHash)} />
        <LongReadout label="Seed" value={hex(usedSeed)} />
        <LongReadout label="Masked seed" value={hex(e.maskedSeed)} />
        <LongReadout label="Masked data block (start)" value={trunc(hex(e.maskedDb), 64)} />
        </Readouts>
      </>
    ) : (
      status
    ),
    model: (
      <Formula
        display
        tex={String.raw`\begin{aligned} DB &= H(L)\,\|\,0^{\,k-|M|-66}\,\|\,\mathtt{01}\,\|\,M\\ EM &= \mathtt{00}\,\|\,\mathit{maskedSeed}\,\|\,\mathit{maskedDB},\quad c = EM^{e} \bmod n \end{aligned}`}
      />
    ),
    about: 'Textbook RSA gives the same ciphertext for the same message and lets anyone combine ciphertexts; OAEP fixes both with a random seed and two masks. The ciphertext for the seed 00 01 … 1f, the label “lbl” and the message “hello world” is checked byte for byte against the C implementation. Decryption checks the padding without branching on secret bytes and reports every failure alike, which defeats Manger’s attack.',
    keys: [{ keys: 'F', action: 'Full screen' }],
  };
}
