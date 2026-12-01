import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { Button, ControlGroup, ExplorerFrame, Formula, Legend, Readout, Readouts, Stage, type ExplorerMeta } from '../../kit';
import { TextField } from '../_shared/TextField';
import shared from '../_shared/shared.module.css';
import { bytesToHex } from './aes';
import { TEST_KEY, bigToBytes, bytesToBig, emsaPkcs1v15, privateCrt, rsaPublic } from './rsa';
import { utf8 } from './sha256';
import styles from './crypto.module.css';

export const SIGN_META: ExplorerMeta = {
  title: 'Cryptography explorer: RSA signature',
  summary:
    'Sign a message with the project’s 2048-bit test key: SHA-256, the PKCS#1 v1.5 padding 00 01 FF..FF 00 DigestInfo hash, the private-key exponentiation by the Chinese remainder theorem, and a verification that compares every byte.',
  aspect: '3 / 2',
};

interface Segment {
  label: string;
  bytes: number;
  color: string;
  text?: string;
}

function EmBar({ segments, y, title, total }: { segments: Segment[]; y: number; title: string; total: number }) {
  const W = 600;
  const minPx = 26;
  // proportional widths, with a floor so that the short fields stay visible
  const raw = segments.map((s) => Math.max(minPx, (s.bytes / total) * W));
  const scale = W / raw.reduce((a, b) => a + b, 0);
  let x = 20;
  return (
    <g>
      <text x={20} y={y - 8} fill="var(--stage-ink)" fontFamily="var(--font-sans)" fontSize={11} fontWeight={650}>
        {title}
      </text>
      {segments.map((s, i) => {
        const w = raw[i]! * scale;
        const x0 = x;
        x += w;
        return (
          <g key={i}>
            <rect x={x0} y={y} width={w - 2} height={36} rx={4} fill={`color-mix(in srgb, ${s.color} 34%, var(--color-surface))`} stroke={s.color} />
            <text x={x0 + (w - 2) / 2} y={y + 15} textAnchor="middle" fill="var(--color-fg)" fontFamily="var(--font-mono)" fontSize={10}>
              {s.text ?? s.label}
            </text>
            <text x={x0 + (w - 2) / 2} y={y + 28} textAnchor="middle" fill="var(--stage-ink-muted)" fontFamily="var(--font-sans)" fontSize={8.5}>
              {s.bytes} B
            </text>
          </g>
        );
      })}
    </g>
  );
}

export function SignMode({ tabs }: { tabs: ReactNode }) {
  const [message, setMessage] = useState('hello world');
  const [tamper, setTamper] = useState(false);
  const [flipSignature, setFlipSignature] = useState(false);
  const deferred = useDeferredValue(message);
  const k = 256;

  const signed = useMemo(() => {
    const encoding = emsaPkcs1v15(utf8(deferred), k);
    const signature = bigToBytes(privateCrt(bytesToBig(encoding.em), TEST_KEY), k);
    return { encoding, signature };
  }, [deferred]);

  const received = tamper ? `${deferred}!` : deferred;
  const check = useMemo(() => {
    const signature = signed.signature.slice();
    if (flipSignature) signature[200]! ^= 1;
    const recovered = bigToBytes(rsaPublic(bytesToBig(signature), TEST_KEY), k);
    const expected = emsaPkcs1v15(utf8(received), k).em;
    let firstDifference = -1;
    for (let i = 0; i < k; i++) {
      if (recovered[i] !== expected[i]) {
        firstDifference = i;
        break;
      }
    }
    return { recovered, expected, accepted: firstDifference < 0, firstDifference };
  }, [signed, flipSignature, received]);

  const { encoding } = signed;
  const segments: Segment[] = [
    { label: '00', bytes: 1, color: 'var(--domain-8)' },
    { label: '01', bytes: 1, color: 'var(--domain-8)' },
    { label: 'FF … FF', bytes: encoding.ffCount, color: 'var(--domain-4)', text: `FF … FF (×${encoding.ffCount})` },
    { label: '00', bytes: 1, color: 'var(--domain-8)' },
    { label: 'DigestInfo', bytes: 19, color: 'var(--domain-7)', text: 'DigestInfo' },
    { label: 'SHA-256', bytes: 32, color: 'var(--domain-3)', text: 'SHA-256(M)' },
  ];
  const recoveredSegments: Segment[] = segments;

  return (
    <ExplorerFrame
      title={SIGN_META.title}
      summary={SIGN_META.summary}
      actions={tabs}
      formulas={
        <div className={styles.formulaStack} tabIndex={0} role="group" aria-label="Governing formulas">
          <Formula display tex={String.raw`\mathrm{EM} = \mathtt{00}\,\|\,\mathtt{01}\,\|\,\mathtt{FF}\cdots\mathtt{FF}\,\|\,\mathtt{00}\,\|\,\mathrm{DigestInfo}\,\|\,\mathrm{SHA\text{-}256}(M)\ \ (k\text{ bytes}),\qquad s = \mathrm{EM}^{d} \bmod n`} />
          <Formula display tex={String.raw`\text{verify: } s^{e} \bmod n \overset{?}{=} \mathrm{EM}(M')\quad(\text{all } k \text{ bytes compared, nothing parsed})`} />
        </div>
      }
      stage={
        <Stage label="The PKCS#1 v1.5 encoded message, as signed and as recovered" aspect="16 / 7" narrowAspect="4 / 3" snapshotName="rsa-signature">
          <svg className={styles.svg} viewBox="0 0 640 210" preserveAspectRatio="xMidYMid meet" data-stage-surface>
            <EmBar segments={segments} y={30} title={`EM built from the message “${deferred.slice(0, 40)}”, ${k} bytes`} total={k} />
            <text x={320} y={92} textAnchor="middle" fill="var(--stage-ink-muted)" fontFamily="var(--font-sans)" fontSize={10}>
              {'↓'} sign: s = EM^d mod n (private key) {'↑'} verify: s^e mod n (public key)
            </text>
            <EmBar segments={recoveredSegments} y={118} title={check.accepted ? 'Recovered from the signature: identical to the expected EM' : `Recovered from the signature: differs from the expected EM at byte ${check.firstDifference}`} total={k} />
            <text x={20} y={180} fill={check.accepted ? 'var(--color-success)' : 'var(--color-danger)'} fontFamily="var(--font-sans)" fontSize={13} fontWeight={700}>
              {check.accepted ? 'Signature accepted' : 'Signature rejected'}
            </text>
          </svg>
        </Stage>
      }
      legend={
        <Legend
          label="Parts of the encoded message"
          items={[
            { color: 'var(--domain-8)', label: 'Fixed bytes 00, 01 and 00', shape: 'square' },
            { color: 'var(--domain-4)', label: `Padding FF, at least 8 bytes (here ${encoding.ffCount})`, shape: 'square' },
            { color: 'var(--domain-7)', label: 'DigestInfo: says "SHA-256" in ASN.1', shape: 'square' },
            { color: 'var(--domain-3)', label: 'The hash of the message', shape: 'square' },
          ]}
        />
      }
      readouts={
        <>
          <p className={check.accepted ? styles.good : styles.bad} role="status">
            {check.accepted
              ? 'Verification succeeds: s^e mod n reproduces the encoded message of the text received.'
              : flipSignature
                ? 'Verification fails: one flipped bit in the signature turns s^e mod n into an unrelated number.'
                : 'Verification fails: the message changed after signing, so its hash and its encoded message are different.'}
          </p>
          <Readouts label="Signature values">
            <Readout label="SHA-256 of the message" wide value={bytesToHex(encoding.hash)} />
            <Readout label="Signature s (first 24 bytes)" wide value={`${bytesToHex(signed.signature.slice(0, 24))}…`} note={`${k} bytes, the size of the modulus`} />
            <Readout label="Modulus" tex="n" value="2048 bits" note="the test key of tests/test_key.h" />
            <Readout label="Public exponent" tex="e" value="65537" />
          </Readouts>
          <p className={styles.note}>
            Comparing all {k} bytes with a freshly built EM, instead of parsing the recovered block, is what stops the classic forgeries against lenient parsers that ignore trailing bytes or short padding.
          </p>
        </>
      }
      controls={
        <>
          <ControlGroup title="Message">
            <TextField label="Message to sign" name="message" rows={3} value={message} onChange={setMessage} />
          </ControlGroup>
          <ControlGroup title="Attack the signature">
            <Button size="sm" pressed={tamper} onClick={() => setTamper(!tamper)}>
              {tamper ? 'The message was changed after signing' : 'Change the message after signing'}
            </Button>
            <Button size="sm" pressed={flipSignature} onClick={() => setFlipSignature(!flipSignature)}>
              {flipSignature ? 'One bit of the signature is flipped' : 'Flip one bit of the signature'}
            </Button>
          </ControlGroup>
        </>
      }
      footer={
        <p>
          The private operation uses the Chinese remainder theorem (two exponentiations of half the size, about three times faster); the project also blinds the input with r<sup>e</sup>, and checks the result with the public exponent before releasing it, so a fault cannot leak a prime factor. The signature bytes above are
          identical to those of the C code for the same key and message (checked in the tests).
        </p>
      }
    />
  );
}
