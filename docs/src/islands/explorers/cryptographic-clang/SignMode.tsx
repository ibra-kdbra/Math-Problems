import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { Button, Formula, Legend, PanelSection, Readout, Readouts, Stage, type ExplorerMeta } from '../../kit';
import { TextField } from '../_shared/TextField';
import { LongReadout, StagePane } from '../_shared/StageView';
import { bytesToHex } from './aes';
import { TEST_KEY, bigToBytes, bytesToBig, emsaPkcs1v15, privateCrt, rsaPublic } from './rsa';
import { utf8 } from './sha256';
import type { ModeFrame } from './mode';
import styles from './crypto.module.css';

export const SIGN_META: ExplorerMeta = {
  title: 'Cryptography explorer',
  summary: 'Sign a message with the project’s 2048-bit test key: SHA-256, PKCS#1 v1.5 padding, the private exponentiation and a verification that compares every byte.',
  aspect: '4 / 3',
};

interface Segment {
  label: string;
  bytes: number;
  color: string;
  text?: string;
}

/** The encoded message as a row of fields, as wide as the bytes they hold (with a floor so short fields stay readable). */
function EmBar({ segments, title }: { segments: Segment[]; title: string }) {
  return (
    <figure className={styles.em}>
      <figcaption className={styles.chartTitle}>{title}</figcaption>
      <div className={styles.emBar}>
        {segments.map((s, i) => (
          <div key={i} className={styles.emSeg} style={{ flexGrow: Math.max(s.bytes, 9), ['--seg' as string]: s.color }}>
            <span className={styles.emLabel}>{s.text ?? s.label}</span>
            <span className={styles.emBytes}>{s.bytes} B</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

export function useSignMode(active: boolean): ModeFrame {
  const [message, setMessage] = useState('hello world');
  const [tamper, setTamper] = useState(false);
  const [flipSignature, setFlipSignature] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const deferred = useDeferredValue(message);
  const k = 256;

  const signed = useMemo(() => {
    if (!active) return null;
    const encoding = emsaPkcs1v15(utf8(deferred), k);
    const signature = bigToBytes(privateCrt(bytesToBig(encoding.em), TEST_KEY), k);
    return { encoding, signature };
  }, [active, deferred]);

  const received = tamper ? `${deferred}!` : deferred;
  const check = useMemo(() => {
    if (!signed) return null;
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

  const encoding = signed?.encoding;
  const segments: Segment[] = encoding
    ? [
        { label: '00', bytes: 1, color: 'var(--domain-8)' },
        { label: '01', bytes: 1, color: 'var(--domain-8)' },
        { label: 'FF … FF', bytes: encoding.ffCount, color: 'var(--domain-4)', text: `FF … FF (×${encoding.ffCount})` },
        { label: '00', bytes: 1, color: 'var(--domain-8)' },
        { label: 'DigestInfo', bytes: 19, color: 'var(--domain-7)', text: 'DigestInfo' },
        { label: 'SHA-256', bytes: 32, color: 'var(--domain-3)', text: 'SHA-256(M)' },
      ]
    : [];

  return {
    summary: SIGN_META.summary,
    stage: (
      <Stage label="The PKCS#1 v1.5 encoded message, as signed and as recovered" containerRef={stageRef} aspect="4 / 3" narrowAspect="4 / 5" snapshot={false}>
        <StagePane label="The encoded message, as signed and as recovered" hud={2}>
          {check && encoding && (
            <>
              <p className={check.accepted ? styles.good : styles.bad} role="status">
                {check.accepted
                  ? 'Verification succeeds: s^e mod n reproduces the encoded message of the text received.'
                  : flipSignature
                    ? 'Verification fails: one flipped bit in the signature turns s^e mod n into an unrelated number.'
                    : 'Verification fails: the message changed after signing, so its hash and its encoded message are different.'}
              </p>
              <EmBar segments={segments} title={`EM built from the message “${deferred.slice(0, 40)}”, ${k} bytes`} />
              <p className={styles.note}>
                {'↓'} sign: s = EM^d mod n (private key) &nbsp; {'↑'} verify: s^e mod n (public key)
              </p>
              <EmBar segments={segments} title={check.accepted ? 'Recovered from the signature: identical to the expected EM' : `Recovered from the signature: differs from the expected EM at byte ${check.firstDifference}`} />
              <p className={check.accepted ? styles.verdictGood : styles.verdictBad}>{check.accepted ? 'Signature accepted' : 'Signature rejected'}</p>
            </>
          )}
        </StagePane>
      </Stage>
    ),
    hud: [
      { label: 'Verdict', value: check ? (check.accepted ? 'accepted' : 'rejected') : '–' },
      { label: 'Padding FF', value: encoding ? encoding.ffCount : '–', decimals: 0, unit: 'bytes' },
    ],
    formulas: <Formula tex={String.raw`s = \mathrm{EM}^{d} \bmod n,\qquad \text{verify: } s^{e} \bmod n \overset{?}{=} \mathrm{EM}(M')`} />,
    legend: (
      <Legend
        label="Parts of the encoded message"
        items={[
          { color: 'var(--domain-8)', label: 'Fixed 00, 01, 00', shape: 'square' },
          { color: 'var(--domain-4)', label: `Padding FF (${encoding?.ffCount ?? '–'} bytes)`, shape: 'square' },
          { color: 'var(--domain-7)', label: 'DigestInfo: “SHA-256” in ASN.1', shape: 'square' },
          { color: 'var(--domain-3)', label: 'Hash of the message', shape: 'square' },
        ]}
      />
    ),
    controls: (
      <>
        <PanelSection title="Message" summary={`${message.length} characters`}>
          <TextField label="Message to sign" name="message" rows={3} value={message} onChange={setMessage} />
        </PanelSection>
        <PanelSection title="Attack the signature" summary={tamper ? 'message changed' : flipSignature ? 'bit flipped' : 'none'}>
          <Button size="sm" pressed={tamper} onClick={() => setTamper(!tamper)}>
            {tamper ? 'The message was changed after signing' : 'Change the message after signing'}
          </Button>
          <Button size="sm" pressed={flipSignature} onClick={() => setFlipSignature(!flipSignature)}>
            {flipSignature ? 'One bit of the signature is flipped' : 'Flip one bit of the signature'}
          </Button>
        </PanelSection>
      </>
    ),
    readouts:
      encoding && signed ? (
        <Readouts label="Signature values">
          <LongReadout label="SHA-256 of the message" value={bytesToHex(encoding.hash)} />
          <LongReadout label="Signature s (first 24 bytes)" value={`${bytesToHex(signed.signature.slice(0, 24))}…`} note={`${k} bytes, the size of the modulus`} />
          <Readout label="Modulus" tex="n" value="2048 bits" note="the test key of tests/test_key.h" />
          <Readout label="Public exponent" tex="e" value="65537" />
        </Readouts>
      ) : undefined,
    model: <Formula display tex={String.raw`\mathrm{EM} = \mathtt{00}\,\|\,\mathtt{01}\,\|\,\mathtt{FF}\cdots\mathtt{FF}\,\|\,\mathtt{00}\,\|\,\mathrm{DigestInfo}\,\|\,\mathrm{SHA\text{-}256}(M)`} />,
    about: 'Verification compares all k bytes with a freshly built encoded message instead of parsing the recovered block, which stops the classic forgeries against lenient parsers. The private operation uses the Chinese remainder theorem and blinds its input; the signature bytes equal those of the C code.',
    keys: [{ keys: 'F', action: 'Full screen' }],
  };
}
