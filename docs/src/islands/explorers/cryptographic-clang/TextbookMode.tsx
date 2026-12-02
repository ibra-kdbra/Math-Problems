import { useMemo, useRef, useState } from 'react';
import { Button, ButtonRow, Formula, PanelSection, Presets, Readout, Readouts, Slider, Stage, type ExplorerMeta } from '../../kit';
import { TextField } from '../_shared/TextField';
import { LongReadout, StagePane, ViewSwitch } from '../_shared/StageView';
import { makeKey, modPow, modPowSteps, privateCrt, randomPrime, type RsaKey } from './rsa';
import { brief, type ModeFrame } from './mode';
import styles from './crypto.module.css';

export const TEXTBOOK_META: ExplorerMeta = {
  title: 'Cryptography explorer',
  summary: 'Make an RSA key from two small primes, encrypt, decrypt and sign with square-and-multiply shown step by step, and see why unpadded RSA is only an illustration.',
  aspect: '4 / 3',
};

function parseBig(text: string): bigint | null {
  const t = text.trim();
  return /^\d{1,60}$/.test(t) ? BigInt(t) : null;
}

const short = (v: bigint): string => {
  const s = v.toString();
  return s.length > 34 ? `${s.slice(0, 15)}…${s.slice(-15)} (${s.length} digits)` : s;
};

/** All residues mod n on a circle; the message, the ciphertext and the two exponentiations drawn as arcs between them. */
function Ring({ n, m, c }: { n: bigint; m: bigint; c: bigint }) {
  const size = 360;
  const cx = size / 2;
  const cy = size / 2;
  const R = 132;
  const N = Number(n);
  const ring = N <= 900;
  const point = (v: bigint, r = R) => {
    const angle = (Number(v) / N) * Math.PI * 2 - Math.PI / 2;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)] as const;
  };
  const [mx, my] = ring ? point(m) : [cx - 100, cy + 60];
  const [px, py] = ring ? point(c) : [cx + 100, cy + 60];
  const arc = (x1: number, y1: number, x2: number, y2: number, bend: number) => {
    const mxp = (x1 + x2) / 2;
    const myp = (y1 + y2) / 2;
    return `M${x1} ${y1} Q${cx + (mxp - cx) * bend} ${cy + (myp - cy) * bend} ${x2} ${y2}`;
  };
  return (
    <svg className={styles.svg} width={size} height={size} viewBox={`0 0 ${size} ${size}`} data-stage-surface role="img" aria-label="The message and the ciphertext among the residues modulo n">
      <defs>
        <marker id="rsa-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 L8 4 L0 8 Z" className={styles.arrowHead} />
        </marker>
      </defs>
      {ring && (
        <g fill="var(--stage-ink-muted)" opacity={0.55}>
          {Array.from({ length: N }, (_, i) => {
            const [x, y] = point(BigInt(i));
            return <circle key={i} cx={x} cy={y} r={N > 300 ? 1 : 1.6} />;
          })}
        </g>
      )}
      {!ring && <circle cx={cx} cy={cy} r={R} fill="none" stroke="var(--stage-ink-muted)" strokeDasharray="3 4" opacity={0.5} />}
      <path d={arc(mx, my, px, py, 0.45)} className={styles.arrow} stroke="var(--domain-1)" strokeWidth={2} markerEnd="url(#rsa-arrow)" />
      <path d={arc(px, py, mx, my, 0.1)} className={styles.arrow} stroke="var(--domain-2)" strokeWidth={2} strokeDasharray="5 4" markerEnd="url(#rsa-arrow)" />
      <g fontFamily="var(--font-sans)" fontSize={12} fontWeight={650}>
        <circle cx={mx} cy={my} r={6} fill="var(--domain-1)" stroke="var(--stage-bg)" strokeWidth={1.5} />
        <circle cx={px} cy={py} r={6} fill="var(--domain-2)" stroke="var(--stage-bg)" strokeWidth={1.5} />
        <text x={mx + (mx < cx ? -10 : 10)} y={my - 10} textAnchor={mx < cx ? 'end' : 'start'} fill="var(--stage-ink)">
          m = {brief(m)}
        </text>
        <text x={px + (px < cx ? -10 : 10)} y={py + 20} textAnchor={px < cx ? 'end' : 'start'} fill="var(--stage-ink)">
          c = {brief(c)}
        </text>
        <text x={cx} y={cy - 8} textAnchor="middle" fill="var(--stage-ink-muted)">
          residues mod n = {brief(n)}
        </text>
        <text x={cx} y={cy + 10} textAnchor="middle" fill="var(--domain-1)">
          m{'ᵉ'} mod n
        </text>
        <text x={cx} y={cy + 28} textAnchor="middle" fill="var(--domain-2)">
          c{'ᵈ'} mod n
        </text>
      </g>
    </svg>
  );
}

const EXAMPLES = [
  { id: 'readme', label: 'p = 61, q = 53', hint: 'The README example.', p: '61', q: '53', e: '17', m: '65' },
  { id: 'large', label: 'Larger primes', hint: 'e = 65537, as in practice.', p: '104729', q: '1299709', e: '65537', m: '123456789' },
  { id: 'small', label: 'Small message', hint: 'm^e is below n: no key needed to break it.', p: '10007', q: '10009', e: '3', m: '40' },
];

type View = 'ring' | 'steps' | 'pitfalls';
const VIEWS = [
  { id: 'ring', label: 'Ring' },
  { id: 'steps', label: 'Steps' },
  { id: 'pitfalls', label: 'Pitfalls' },
] as const;

export function useTextbookMode(active: boolean): ModeFrame {
  const [p, setP] = useState('61');
  const [q, setQ] = useState('53');
  const [e, setE] = useState('17');
  const [mText, setM] = useState('65');
  const [bits, setBits] = useState(12);
  const [example, setExample] = useState<string | null>('readme');
  const [view, setView] = useState<View>('ring');
  const stageRef = useRef<HTMLDivElement | null>(null);

  const pBig = parseBig(p);
  const qBig = parseBig(q);
  const eBig = parseBig(e);
  const mBig = parseBig(mText);
  const key: RsaKey | string = useMemo(() => {
    if (pBig === null || qBig === null || eBig === null) return 'Write p, q and e as whole numbers (up to 60 digits).';
    return makeKey(pBig, qBig, eBig);
  }, [pBig, qBig, eBig]);
  const ok = typeof key !== 'string';
  const messageProblem = !ok ? null : mBig === null ? 'The message is a whole number.' : mBig >= key.n ? `The message must be smaller than the modulus n = ${key.n}.` : null;
  const ready = active && ok && mBig !== null && !messageProblem;

  const enc = useMemo(() => (ready ? modPowSteps(mBig!, key.e, key.n) : null), [ready, mBig, key]);
  const dec = useMemo(() => (ready && enc ? modPowSteps(enc.result, key.d, key.n) : null), [ready, enc, key]);
  const crt = ready && enc ? privateCrt(enc.result, key) : null;
  const signature = ready ? modPow(mBig!, key.d, key.n) : null;
  const verified = ready && signature !== null ? modPow(signature, key.e, key.n) : null;
  const two = ready && key.n > 2n ? 2n : null;
  const malleable =
    ready && two ? { e1: enc!.result, e2: modPow(two, key.e, key.n), product: (enc!.result * modPow(two, key.e, key.n)) % key.n, direct: modPow((mBig! * two) % key.n, key.e, key.n) } : null;
  const noWrap = ready ? mBig! ** key.e < key.n : false;

  const randomPrimes = () => {
    const a = randomPrime(bits, Math.random);
    let b = randomPrime(bits, Math.random);
    while (b === a) b = randomPrime(bits, Math.random);
    setP(a.toString());
    setQ(b.toString());
    setE('65537');
    setM('65');
    setExample(null);
  };
  const edit = (set: (v: string) => void) => (v: string) => {
    set(v);
    setExample(null);
  };

  const status = (
    <>
      {!ok && (
        <p className={styles.bad} role="alert">
          {key as string}
        </p>
      )}
      {messageProblem && (
        <p className={styles.bad} role="alert">
          {messageProblem}
        </p>
      )}
      {ready && enc && dec && (
        <p className={styles.good} role="status">
          Encrypt: c = {short(mBig!)}^{short(key.e)} mod n = <strong>{short(enc.result)}</strong>. Decrypt: c^d mod n = <strong>{short(dec.result)}</strong>
          {dec.result === mBig ? ', the message again' : ' (does not match: this should not happen)'}. With the Chinese remainder theorem: {short(crt!)}.
        </p>
      )}
    </>
  );

  return {
    summary: TEXTBOOK_META.summary,
    stage: (
      <Stage label="The message and the ciphertext among the residues modulo n" containerRef={stageRef} aspect="4 / 3" narrowAspect="4 / 5" snapshotName="textbook-rsa" snapshot={view === 'ring'}>
        {view === 'ring' && (
          <StagePane label="The residues modulo n" hud={2} center dock={false}>
            {ready && enc ? <Ring n={key.n} m={mBig!} c={enc.result} /> : null}
          </StagePane>
        )}
        {view === 'steps' && (
          <StagePane label="Square and multiply, and the extended Euclidean algorithm" hud={2} dock={false}>
            {ready && enc && (
              <div className={styles.stack}>
                <p className={styles.chartTitle}>Square and multiply: the bits of e = {key.e.toString(2)}</p>
                <table className={styles.table} aria-label="Square and multiply steps">
                  <thead>
                    <tr>
                      <th scope="col">Bit</th>
                      <th scope="col">r · r mod n</th>
                      <th scope="col">then × m when the bit is 1</th>
                    </tr>
                  </thead>
                  <tbody>
                    {enc.steps.slice(0, 80).map((s) => (
                      <tr key={s.bit}>
                        <td className={styles.mono}>{s.value}</td>
                        <td className={styles.mono}>{short(s.afterSquare)}</td>
                        <td className={styles.mono}>{s.value ? short(s.afterMultiply) : '–'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {ok && (
              <div className={styles.stack}>
                <p className={styles.chartTitle}>Extended Euclidean algorithm for d = e⁻¹ mod λ(n)</p>
                <table className={styles.table} aria-label="Extended Euclidean algorithm">
                  <thead>
                    <tr>
                      <th scope="col">a</th>
                      <th scope="col">b</th>
                      <th scope="col">quotient</th>
                      <th scope="col">remainder</th>
                      <th scope="col">s</th>
                    </tr>
                  </thead>
                  <tbody>
                    {key.euclid.slice(0, 40).map((row, i) => (
                      <tr key={i}>
                        <td className={styles.mono}>{short(row.a)}</td>
                        <td className={styles.mono}>{short(row.b)}</td>
                        <td className={styles.mono}>{short(row.quotient)}</td>
                        <td className={styles.mono}>{short(row.remainder)}</td>
                        <td className={styles.mono}>{short(row.s)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </StagePane>
        )}
        {view === 'pitfalls' && (
          <StagePane label="Why unpadded RSA is not encryption you can use" hud={2} dock={false}>
            {ready && enc && (
              <div className={styles.stack}>
                <p className={styles.chartTitle}>Three weaknesses of RSA without padding</p>
                <table className={styles.table} aria-label="Weaknesses of unpadded RSA">
                  <thead>
                    <tr>
                      <th scope="col">Weakness</th>
                      <th scope="col">With this key</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Deterministic</td>
                      <td className={styles.mono}>E(m) = {short(modPow(mBig!, key.e, key.n))} every time</td>
                    </tr>
                    {malleable && two && (
                      <tr>
                        <td>Malleable</td>
                        <td className={styles.mono}>
                          E(m)·E(2) = {short(malleable.e1)}·{short(malleable.e2)} = {short(malleable.product)} = E(2m) = {short(malleable.direct)}
                        </td>
                      </tr>
                    )}
                    <tr>
                      <td>Small messages</td>
                      <td className={styles.mono}>{noWrap ? `m^e = ${short(mBig! ** key.e)} < n: the e-th root of c is m` : 'm^e ≥ n: the power wraps around'}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </StagePane>
        )}
      </Stage>
    ),
    views: <ViewSwitch label="View" tone="panel" size="sm" items={VIEWS} value={view} onChange={setView} />,
    hud: [
      { label: 'Modulus n', value: ok ? brief(key.n) : '–' },
      { label: 'Private d', value: ok ? brief(key.d) : '–' },
    ],
    formulas: <Formula tex={String.raw`c = m^{e} \bmod n,\qquad m = c^{d} \bmod n\quad(ed \equiv 1 \bmod \lambda(n))`} />,
    controls: (
      <>
        <Presets
          items={EXAMPLES.map(({ id, label, hint }) => ({ id, label, hint }))}
          value={example}
          onChange={(id) => {
            const ex = EXAMPLES.find((x) => x.id === id)!;
            setP(ex.p);
            setQ(ex.q);
            setE(ex.e);
            setM(ex.m);
            setExample(id);
          }}
          label="Examples"
        />
        <PanelSection title="Key" summary={ok ? `n = ${brief(key.n)}` : 'invalid'}>
          <TextField label="Prime p" name="p" value={p} onChange={edit(setP)} />
          <TextField label="Prime q" name="q" value={q} onChange={edit(setQ)} />
          <TextField label="Public exponent e" name="e" value={e} onChange={edit(setE)} />
        </PanelSection>
        <PanelSection title="Message" summary={mText}>
          <TextField label="Message m (a number below n)" name="m" value={mText} onChange={edit(setM)} error={messageProblem} />
        </PanelSection>
        <PanelSection title="Random primes" defaultOpen={false} summary={`${bits} bits`}>
          <Slider label="Random primes of" value={bits} onChange={(v) => setBits(Math.round(v))} min={6} max={48} step={1} decimals={0} unit="bits" />
          <ButtonRow>
            <Button size="sm" onClick={randomPrimes}>
              Pick random primes
            </Button>
          </ButtonRow>
        </PanelSection>
      </>
    ),
    readouts: ok ? (
      <>
        {status}
        <Readouts label="The key">
          <LongReadout label="Modulus n = pq" value={short(key.n)} />
          <LongReadout label="Totient φ(n)" value={short(key.phi)} />
          <LongReadout label="Carmichael function λ(n)" value={short(key.lambda)} />
          <LongReadout label="Private exponent d" value={short(key.d)} note="e d = 1 modulo λ(n)" />
          <LongReadout label="CRT exponents dp, dq" value={`${short(key.dp)}, ${short(key.dq)}`} />
          <LongReadout label="CRT coefficient" value={short(key.qinv)} />
        </Readouts>
        {ready && signature !== null && verified !== null && (
          <Readouts label="Signing with the private exponent">
            <LongReadout label="Signature s = m^d mod n" value={short(signature)} />
            <Readout label="Verification" tex="s^e \bmod n" value={short(verified)} note={verified === mBig ? 'equals m: the signature is accepted' : 'differs from m'} />
          </Readouts>
        )}
      </>
    ) : (
      status
    ),
    model: (
      <>
        <Formula display tex={String.raw`n = pq,\qquad \lambda(n) = \operatorname{lcm}(p-1,\,q-1)`} />
        <Formula display tex={String.raw`d = e^{-1} \bmod \lambda(n)`} />
        {ready && enc && <Formula display tex={String.raw`${mBig}^{${key.e}} \bmod ${key.n} = ${enc.result}`} />}
      </>
    ),
    about: 'Without padding RSA is deterministic, malleable and breaks for small messages; real systems add random padding, OAEP for encryption and PKCS#1 v1.5 or PSS for signatures. The primes are tested with Miller-Rabin and the private exponent comes from the extended Euclidean algorithm modulo λ(n), as in the project’s key generation. The project also demands e = 65537, 40 Miller-Rabin rounds and a large gap between p and q. The next algorithms use its 2048-bit test key.',
    keys: [{ keys: 'F', action: 'Full screen' }],
  };
}
