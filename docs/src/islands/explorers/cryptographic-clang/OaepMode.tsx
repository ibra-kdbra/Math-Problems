import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { Button, ButtonRow, ControlGroup, ExplorerFrame, Formula, Legend, Readout, Readouts, Stage, type ExplorerMeta } from '../../kit';
import { TextField } from '../_shared/TextField';
import shared from '../_shared/shared.module.css';
import { bytesToHex, hexToBytes } from './aes';
import { OAEP_OVERHEAD, TEST_KEY, bigToBytes, bytesToBig, modPow, oaepDecode, oaepEncode, privateCrt, rsaPublic } from './rsa';
import { utf8 } from './sha256';
import styles from './crypto.module.css';

export const OAEP_META: ExplorerMeta = {
  title: 'Cryptography explorer: RSA-OAEP',
  summary:
    'Encrypt a message with RSA-OAEP (SHA-256, MGF1) under the project’s 2048-bit test key and watch the seed and the data block mask each other. The same message encrypts differently every time; any change makes decryption fail.',
  aspect: '3 / 2',
};

const trunc = (hex: string, n = 64) => (hex.length > n ? `${hex.slice(0, n)}… (${hex.length / 2} bytes)` : hex);
const randomSeed = () => Array.from(crypto.getRandomValues(new Uint8Array(32)));

function Box({ x, y, w, h = 30, label, sub, color }: { x: number; y: number; w: number; h?: number; label: string; sub?: string; color: string }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={5} fill={`color-mix(in srgb, ${color} 30%, var(--color-surface))`} stroke={color} />
      <text x={x + w / 2} y={y + (sub ? 13 : h / 2 + 0.5)} textAnchor="middle" dominantBaseline={sub ? undefined : 'central'} fill="var(--color-fg)" fontFamily="var(--font-sans)" fontSize={10.5} fontWeight={650}>
        {label}
      </text>
      {sub && (
        <text x={x + w / 2} y={y + 25} textAnchor="middle" fill="var(--stage-ink-muted)" fontFamily="var(--font-sans)" fontSize={8.5}>
          {sub}
        </text>
      )}
    </g>
  );
}

function XorNode({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={11} fill="var(--color-surface)" stroke="var(--stage-ink)" strokeWidth={1.5} />
      <path d={`M${x - 6} ${y}H${x + 6}M${x} ${y - 6}V${y + 6}`} stroke="var(--stage-ink)" strokeWidth={1.5} />
    </g>
  );
}

/** The two-round Feistel-like structure of OAEP: seed and DB mask each other through MGF1. */
function OaepDiagram({ psLength, messageLength, k }: { psLength: number; messageLength: number; k: number }) {
  const line = { stroke: 'var(--stage-ink-muted)', strokeWidth: 1.5, fill: 'none', markerEnd: 'url(#oaep-arrow)' } as const;
  // the parts of DB drawn proportionally inside a box 210 wide
  const dbLen = k - 33;
  const parts = [
    { label: 'H(L)', n: 32, color: 'var(--domain-3)' },
    { label: '00…', n: psLength, color: 'var(--domain-4)' },
    { label: '01', n: 1, color: 'var(--domain-8)' },
    { label: 'M', n: messageLength, color: 'var(--domain-1)' },
  ];
  const widths = parts.map((p) => Math.max(14, (p.n / dbLen) * 190));
  const total = widths.reduce((a, b) => a + b, 0);
  let px = 20;
  return (
    <svg className={styles.svg} viewBox="0 0 660 250" preserveAspectRatio="xMidYMid meet" data-stage-surface>
      <defs>
        <marker id="oaep-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 L8 4 L0 8 Z" className={styles.arrowHead} />
        </marker>
      </defs>
      <text x={20} y={16} fill="var(--stage-ink)" fontFamily="var(--font-sans)" fontSize={11} fontWeight={650}>
        Encoding: two masks, each depending on all of the other half
      </text>
      {/* top lane: seed -> xor -> maskedSeed */}
      <Box x={20} y={34} w={110} label="seed" sub="32 random bytes" color="var(--domain-2)" />
      <path d="M130 49H420" {...line} />
      <XorNode x={440} y={49} />
      <path d="M451 49H506" {...line} />
      <Box x={510} y={34} w={130} label="maskedSeed" sub="32 bytes" color="var(--domain-2)" />
      {/* bottom lane: DB -> xor -> maskedDB */}
      <g>
        {parts.map((p, i) => {
          const w = (widths[i]! / total) * 190;
          const x0 = px;
          px += w;
          return <rect key={i} x={x0} y={158} width={Math.max(w - 1, 2)} height={20} rx={2} fill={`color-mix(in srgb, ${p.color} 40%, var(--color-surface))`} stroke={p.color} />;
        })}
        {(() => {
          let lx = 20;
          return parts.map((p, i) => {
            const w = (widths[i]! / total) * 190;
            const cx = lx + w / 2;
            lx += w;
            return (
              <text key={i} x={cx} y={172} textAnchor="middle" fill="var(--color-fg)" fontFamily="var(--font-mono)" fontSize={8.5}>
                {w > 16 ? p.label : ''}
              </text>
            );
          });
        })()}
        <text x={20} y={150} fill="var(--stage-ink)" fontFamily="var(--font-sans)" fontSize={10} fontWeight={650}>
          DB = H(L) ‖ 00…0 ‖ 01 ‖ M ({dbLen} bytes)
        </text>
      </g>
      <path d="M212 168H262" {...line} />
      <XorNode x={274} y={168} />
      <path d="M285 168H506" {...line} />
      <Box x={510} y={153} w={130} label="maskedDB" sub={`${dbLen} bytes`} color="var(--domain-1)" />
      {/* MGF1(seed): from the seed down to the first xor */}
      <path d="M75 64V100H274V155" {...line} />
      <Box x={150} y={85} w={110} h={26} label="MGF1(seed)" color="var(--domain-5)" />
      {/* MGF1(maskedDB): from the data block up to the second xor */}
      <path d="M400 168V100H440V62" {...line} />
      <Box x={345} y={85} w={110} h={26} label="MGF1(maskedDB)" color="var(--domain-5)" />
      <text x={20} y={214} fill="var(--stage-ink)" fontFamily="var(--font-mono)" fontSize={11}>
        EM = 00 ‖ maskedSeed ‖ maskedDB  ({k} bytes)    c = EM^e mod n
      </text>
      <text x={20} y={232} fill="var(--stage-ink-muted)" fontFamily="var(--font-sans)" fontSize={9.5}>
        Decoding runs the same two masks in the opposite order: seed = maskedSeed ⊕ MGF1(maskedDB), then DB = maskedDB ⊕ MGF1(seed).
      </text>
    </svg>
  );
}

export function OaepMode({ tabs }: { tabs: ReactNode }) {
  const [message, setMessage] = useState('attack at dawn');
  const [label, setLabel] = useState('');
  const [seed, setSeed] = useState<number[]>(() => Array.from({ length: 32 }, (_, i) => i));
  const [seedText, setSeedText] = useState(bytesToHex(Array.from({ length: 32 }, (_, i) => i)));
  const [previous, setPrevious] = useState<string | null>(null);
  const [wrongLabel, setWrongLabel] = useState(false);
  const [flipBit, setFlipBit] = useState(false);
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
    if (tooLong) return null;
    const encoding = oaepEncode(msgBytes, utf8(dLabel), usedSeed, k);
    const c = rsaPublic(bytesToBig(encoding.em), TEST_KEY);
    const cipher = bigToBytes(c, k);
    return { encoding, cipher };
  }, [msgBytes, dLabel, usedSeed, tooLong]);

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

  const textbook = useMemo(() => (msgBytes.length > 0 && msgBytes.length < 200 ? modPow(bytesToBig(msgBytes), TEST_KEY.e, TEST_KEY.n) : null), [msgBytes]);
  const textbookAgain = textbook;
  const e = result?.encoding;
  const hex = (b: number[]) => bytesToHex(b);
  const cipherHex = result ? hex(result.cipher) : '';

  const reseed = () => {
    if (cipherHex) setPrevious(cipherHex);
    const s = randomSeed();
    setSeed(s);
    setSeedText(bytesToHex(s));
  };

  return (
    <ExplorerFrame
      title={OAEP_META.title}
      summary={OAEP_META.summary}
      actions={tabs}
      formulas={
        <div className={styles.formulaStack} tabIndex={0} role="group" aria-label="Governing formulas">
          <Formula
            display
            tex={String.raw`\begin{aligned} DB &= H(L)\,\|\,0^{\,k-|M|-66}\,\|\,\mathtt{01}\,\|\,M, & \mathit{maskedDB} &= DB \oplus \mathrm{MGF1}(\mathit{seed},\,k-33),\\ \mathit{maskedSeed} &= \mathit{seed} \oplus \mathrm{MGF1}(\mathit{maskedDB},\,32), & EM &= \mathtt{00}\,\|\,\mathit{maskedSeed}\,\|\,\mathit{maskedDB},\quad c = EM^{e} \bmod n \end{aligned}`}
          />
        </div>
      }
      stage={
        <Stage label="The OAEP encoding: seed and data block masking each other" aspect="660 / 250" narrowAspect="4 / 3" snapshotName="rsa-oaep">
          {result ? <OaepDiagram psLength={result.encoding.psLength} messageLength={msgBytes.length} k={k} /> : <p className={shared.textHint} style={{ padding: 'var(--space-4)' }}>The message is too long for this key.</p>}
        </Stage>
      }
      legend={
        <Legend
          label="Parts"
          items={[
            { color: 'var(--domain-2)', label: 'The random seed and its masked form', shape: 'square' },
            { color: 'var(--domain-1)', label: 'The message and the masked data block', shape: 'square' },
            { color: 'var(--domain-4)', label: 'Zero padding PS', shape: 'square' },
            { color: 'var(--domain-3)', label: 'Hash of the label', shape: 'square' },
          ]}
        />
      }
      readouts={
        <>
          {decrypted && (
            <p className={decrypted.ok ? styles.good : styles.bad} role="status">
              {decrypted.ok
                ? `Decryption succeeds and returns “${decrypted.text}”.`
                : wrongLabel
                  ? 'Decryption fails: the label hash inside the block does not match. Every kind of failure gives the same answer, so an attacker learns nothing from the way it fails.'
                  : 'Decryption fails: the changed ciphertext decodes to a block whose padding is wrong (every kind of failure gives the same answer).'}
            </p>
          )}
          {e && (
            <Readouts label="The blocks">
              <Readout label="Message" tex="M" value={`${msgBytes.length} bytes`} note={`at most ${max} for a ${k}-byte modulus`} />
              <Readout label="Zero padding" tex="PS" value={`${e.psLength} bytes`} />
              <Readout label="Label hash" tex="H(L)" wide value={trunc(hex(e.lHash), 40)} />
              <Readout label="Seed" wide value={trunc(hex(usedSeed), 40)} />
              <Readout label="Masked seed" wide value={trunc(hex(e.maskedSeed), 40)} />
              <Readout label="Masked data block" wide value={trunc(hex(e.maskedDb), 40)} />
            </Readouts>
          )}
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
          <div className={styles.warning} role="note">
            <strong>Compare with textbook RSA (no padding)</strong>
            <p>
              The same message as a bare number gives {textbook !== null ? <span className={styles.mono}>{trunc(textbook.toString(16), 48)}</span> : 'a value you can compute for yourself'} {textbookAgain !== null ? 'every single time' : ''}: no seed, no mask, nothing to hide
              that equal messages are equal, and E(a)·E(b) = E(ab) lets anyone forge related ciphertexts. OAEP fixes both: the random seed and the two masks make the block depend on every byte of both halves.
            </p>
          </div>
        </>
      }
      controls={
        <>
          <ControlGroup title="Message and label">
            <TextField label="Message" name="message" rows={3} value={message} onChange={setMessage} error={tooLong ? `${msgBytes.length} bytes: at most ${max} fit in a ${k}-byte block.` : null} />
            <TextField label="Label L (optional)" name="label" value={label} onChange={setLabel} hint="Bound into the block; decryption must use the same label." />
          </ControlGroup>
          <ControlGroup title="Seed">
            <TextField label="Seed (32 bytes, hex)" name="seed" rows={2} value={seedText} onChange={(v) => { setSeedText(v); const b = hexToBytes(v); if (b && b.length === 32) setSeed(b); }} error={seedError} hint="Random in real use; fixed here so that you can compare with the C code." />
            <ButtonRow>
              <Button size="sm" onClick={reseed}>
                New random seed
              </Button>
            </ButtonRow>
          </ControlGroup>
          <ControlGroup title="Attack the ciphertext">
            <Button size="sm" pressed={wrongLabel} onClick={() => setWrongLabel(!wrongLabel)}>
              {wrongLabel ? 'Decrypting with the wrong label' : 'Decrypt with the wrong label'}
            </Button>
            <Button size="sm" pressed={flipBit} onClick={() => setFlipBit(!flipBit)}>
              {flipBit ? 'One ciphertext bit is flipped' : 'Flip one ciphertext bit'}
            </Button>
          </ControlGroup>
        </>
      }
      footer={
        <p>
          The ciphertext for the seed 00 01 … 1f, the label &ldquo;lbl&rdquo; and the message &ldquo;hello world&rdquo; is checked byte for byte against the C implementation in the tests. Decryption in the library checks the padding without branching on secret bytes, and reports every kind of failure
          alike (Manger&rsquo;s attack).
        </p>
      }
    />
  );
}
