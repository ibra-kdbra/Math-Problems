import { useMemo, useState, type ReactNode } from 'react';
import { Button, ButtonRow, ControlGroup, ExplorerFrame, Formula, Readout, Readouts, Slider, Stage, type ExplorerMeta } from '../../kit';
import { TextField } from '../_shared/TextField';
import shared from '../_shared/shared.module.css';
import { makeKey, modPow, modPowSteps, privateCrt, randomPrime, type RsaKey } from './rsa';
import styles from './crypto.module.css';

export const TEXTBOOK_META: ExplorerMeta = {
  title: 'Cryptography explorer: textbook RSA',
  summary:
    'Generate an RSA key from two small primes, encrypt, decrypt and sign with square-and-multiply shown step by step, and see why unpadded (textbook) RSA is only an illustration.',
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
  const size = 320;
  const cx = size / 2;
  const cy = size / 2;
  const R = 118;
  const N = Number(n);
  const ring = N <= 900;
  const point = (v: bigint, r = R) => {
    const angle = (Number(v) / N) * Math.PI * 2 - Math.PI / 2;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)] as const;
  };
  const [mx, my] = ring ? point(m) : [cx - 90, cy];
  const [px, py] = ring ? point(c) : [cx + 90, cy];
  const arc = (x1: number, y1: number, x2: number, y2: number, bend: number) => {
    const mxp = (x1 + x2) / 2;
    const myp = (y1 + y2) / 2;
    return `M${x1} ${y1} Q${cx + (mxp - cx) * bend} ${cy + (myp - cy) * bend} ${x2} ${y2}`;
  };
  return (
    <svg className={styles.svg} viewBox={`0 0 ${size} ${size}`} preserveAspectRatio="xMidYMid meet" data-stage-surface>
      <defs>
        <marker id="rsa-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 L8 4 L0 8 Z" className={styles.arrowHead} />
        </marker>
      </defs>
      {ring && (
        <g fill="var(--stage-ink-muted)" opacity={0.55}>
          {Array.from({ length: N }, (_, i) => {
            const [x, y] = point(BigInt(i));
            return <circle key={i} cx={x} cy={y} r={N > 300 ? 0.9 : 1.4} />;
          })}
        </g>
      )}
      {!ring && <circle cx={cx} cy={cy} r={R} fill="none" stroke="var(--stage-ink-muted)" strokeDasharray="3 4" opacity={0.5} />}
      <path d={arc(mx, my, px, py, 0.45)} className={styles.arrow} stroke="var(--domain-1)" strokeWidth={2} markerEnd="url(#rsa-arrow)" />
      <path d={arc(px, py, mx, my, 0.1)} className={styles.arrow} stroke="var(--domain-2)" strokeWidth={2} strokeDasharray="5 4" markerEnd="url(#rsa-arrow)" />
      <g fontFamily="var(--font-sans)" fontSize={10} fontWeight={650}>
        <circle cx={mx} cy={my} r={5.5} fill="var(--domain-1)" stroke="var(--stage-bg)" strokeWidth={1.5} />
        <circle cx={px} cy={py} r={5.5} fill="var(--domain-2)" stroke="var(--stage-bg)" strokeWidth={1.5} />
        <text x={mx + (mx < cx ? -9 : 9)} y={my - 9} textAnchor={mx < cx ? 'end' : 'start'} fill="var(--stage-ink)">
          m = {short(m).slice(0, 14)}
        </text>
        <text x={px + (px < cx ? -9 : 9)} y={py + 17} textAnchor={px < cx ? 'end' : 'start'} fill="var(--stage-ink)">
          c = {short(c).slice(0, 14)}
        </text>
        <text x={cx} y={cy - 4} textAnchor="middle" fill="var(--stage-ink-muted)">
          Z{'ₙ'} with n = {short(n).slice(0, 14)}
        </text>
        <text x={cx} y={cy + 12} textAnchor="middle" fill="var(--domain-1)">
          m{'ᵉ'} mod n
        </text>
        <text x={cx} y={cy + 26} textAnchor="middle" fill="var(--domain-2)">
          c{'ᵈ'} mod n
        </text>
      </g>
    </svg>
  );
}

const EXAMPLES = [
  { label: 'p = 61, q = 53 (the README)', p: '61', q: '53', e: '17', m: '65' },
  { label: 'Larger primes', p: '104729', q: '1299709', e: '65537', m: '123456789' },
  { label: 'Small message, big e', p: '10007', q: '10009', e: '3', m: '40' },
];

export function TextbookMode({ tabs }: { tabs: ReactNode }) {
  const [p, setP] = useState('61');
  const [q, setQ] = useState('53');
  const [e, setE] = useState('17');
  const [mText, setM] = useState('65');
  const [bits, setBits] = useState(12);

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
  const ready = ok && mBig !== null && !messageProblem;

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
  };

  return (
    <ExplorerFrame
      title={TEXTBOOK_META.title}
      summary={TEXTBOOK_META.summary}
      actions={tabs}
      formulas={
        <div className={styles.formulaStack} tabIndex={0} role="group" aria-label="Governing formulas">
          <Formula display tex={String.raw`n = pq,\qquad \lambda(n) = \operatorname{lcm}(p-1,\,q-1),\qquad d = e^{-1} \bmod \lambda(n)`} />
          <Formula display tex={String.raw`c = m^{e} \bmod n,\qquad m = c^{d} \bmod n\quad(\text{since } ed \equiv 1 \bmod \lambda(n))`} />
          {ok && mBig !== null && enc && <Formula display tex={String.raw`${mBig}^{${key.e}} \bmod ${key.n} = ${enc.result}`} />}
        </div>
      }
      stage={
        <Stage label="The message and the ciphertext among the residues modulo n" aspect="1 / 1" narrowAspect="1 / 1" maxHeight="34rem" snapshotName="textbook-rsa">
          {ready && enc ? <Ring n={key.n} m={mBig!} c={enc.result} /> : <p className={shared.textHint} style={{ padding: 'var(--space-4)' }}>Choose valid primes and a message to see them.</p>}
        </Stage>
      }
      readouts={
        <>
          {!ok && (
            <p className={styles.bad} role="alert">
              {key as string}
            </p>
          )}
          {ok && (
            <>
              <Readouts label="The key">
                <Readout label="Modulus" tex="n = pq" wide value={short(key.n)} />
                <Readout label="Totient" tex="\varphi(n)" value={short(key.phi)} />
                <Readout label="Carmichael function" tex="\lambda(n)" value={short(key.lambda)} />
                <Readout label="Private exponent" tex="d" wide value={short(key.d)} note="e d = 1 modulo λ(n)" />
                <Readout label="CRT exponents" tex="d_p,\ d_q" value={`${short(key.dp)}, ${short(key.dq)}`} />
                <Readout label="CRT coefficient" tex="q^{-1}\bmod p" value={short(key.qinv)} />
              </Readouts>
              <div className={styles.stack}>
                <p className={styles.chartTitle}>d = e⁻¹ mod λ(n): the extended Euclidean algorithm on (e, λ(n))</p>
                <div className={styles.scroll} tabIndex={0} role="group" aria-label="Extended Euclidean algorithm">
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th scope="col">a</th>
                        <th scope="col">b</th>
                        <th scope="col">quotient</th>
                        <th scope="col">remainder</th>
                        <th scope="col">s (coefficient of e)</th>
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
              </div>
            </>
          )}
          {messageProblem && (
            <p className={styles.bad} role="alert">
              {messageProblem}
            </p>
          )}
          {ready && enc && dec && (
            <>
              <p className={styles.good} role="status">
                Encrypt: c = {short(mBig!)}^{short(key.e)} mod n = <strong>{short(enc.result)}</strong>. Decrypt: c^d mod n = <strong>{short(dec.result)}</strong>
                {dec.result === mBig ? ', the message again' : ' (does not match: this should not happen)'}; with the Chinese remainder theorem (two half-size exponentiations): {short(crt!)}.
              </p>
              <div className={styles.stack}>
                <p className={styles.chartTitle}>Square and multiply for m^e mod n: the bits of e = {key.e.toString(2)} from the top</p>
                <div className={styles.scroll} tabIndex={0} role="group" aria-label="Square and multiply steps">
                  <table className={styles.table}>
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
              </div>
              <Readouts label="Signing with the private exponent">
                <Readout label="Signature" tex="s = m^d \bmod n" wide value={short(signature!)} />
                <Readout label="Verification" tex="s^e \bmod n" value={short(verified!)} note={verified === mBig ? 'equals m: the signature is accepted' : 'differs from m'} />
              </Readouts>
              <div className={styles.warning} role="note">
                <strong>Why this is not encryption you can use</strong>
                <p>
                  <b>Deterministic.</b> The same message always gives the ciphertext {short(modPow(mBig!, key.e, key.n))}; an eavesdropper can test guesses.
                </p>
                {malleable && two && (
                  <p>
                    <b>Malleable.</b> E(m)·E(2) = {short(malleable.e1)}·{short(malleable.e2)} = {short(malleable.product)} (mod n) is exactly E(2m) = {short(malleable.direct)}: anyone can turn the encryption of m into the encryption of 2m.
                  </p>
                )}
                <p>
                  <b>Small messages.</b> {noWrap ? `m^e = ${short(mBig! ** key.e)} is smaller than n, so c is an ordinary power and its e-th root, found without any key, is m.` : 'When m^e is smaller than n, the ciphertext is an ordinary power and the e-th root of c reveals m without the key.'}
                </p>
                <p>Real systems add random padding first: OAEP for encryption, PKCS#1 v1.5 or PSS for signatures (see the other tabs).</p>
              </div>
            </>
          )}
        </>
      }
      controls={
        <>
          <ControlGroup title="Examples">
            <div className={shared.chips} role="group" aria-label="Examples">
              {EXAMPLES.map((ex) => (
                <button key={ex.label} type="button" className={shared.chip} onClick={() => { setP(ex.p); setQ(ex.q); setE(ex.e); setM(ex.m); }}>
                  {ex.label}
                </button>
              ))}
            </div>
          </ControlGroup>
          <ControlGroup title="Key generation">
            <TextField label="Prime p" name="p" value={p} onChange={setP} />
            <TextField label="Prime q" name="q" value={q} onChange={setQ} />
            <TextField label="Public exponent e" name="e" value={e} onChange={setE} hint="Must share no factor with λ(n). 65537 is the usual choice." />
            <Slider label="Random primes of" value={bits} onChange={(v) => setBits(Math.round(v))} min={6} max={48} step={1} decimals={0} unit="bits" />
            <ButtonRow>
              <Button size="sm" onClick={randomPrimes}>
                Pick random primes
              </Button>
            </ButtonRow>
          </ControlGroup>
          <ControlGroup title="Message">
            <TextField label="Message m (a number below n)" name="m" value={mText} onChange={setM} error={messageProblem} hint="For example 65, the ASCII code of the letter A." />
          </ControlGroup>
        </>
      }
      footer={
        <p>
          The primes are tested with Miller-Rabin; the private exponent comes from the extended Euclidean algorithm modulo λ(n) = lcm(p − 1, q − 1), as in the project&rsquo;s key generation (which also demands e = 65537, 40 Miller-Rabin rounds and
          a large gap between p and q). The 2048-bit key of the next tabs is the project&rsquo;s own test key.
        </p>
      }
    />
  );
}
