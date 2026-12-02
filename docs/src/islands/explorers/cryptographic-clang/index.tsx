/**
 * Cryptography explorer: the algorithms of the project's C library, one mode each. AES shows the 4x4
 * state through every round with the key schedule and an avalanche experiment; the RSA modes show a
 * textbook key from small primes with square-and-multiply, a PKCS#1 v1.5 signature and RSA-OAEP under
 * the project's 2048-bit test key. Every value is checked against the standards and the C code.
 *
 * One frame serves every mode (so full screen survives a change of algorithm); each mode is a hook that
 * returns the parts of the frame, and only the active one computes anything.
 */
import { Fragment, useState } from 'react';
import { ExplorerFrame, type ExplorerMeta, type ExplorerProps } from '../../kit';
import { ViewSwitch } from '../_shared/StageView';
import { AES_META, useAesMode } from './AesMode';
import { OAEP_META, useOaepMode } from './OaepMode';
import { SIGN_META, useSignMode } from './SignMode';
import { TEXTBOOK_META, useTextbookMode } from './TextbookMode';
import styles from './crypto.module.css';

export const meta: ExplorerMeta = {
  title: 'Cryptography explorer',
  summary: 'AES round by round, and RSA: a textbook key, a PKCS#1 v1.5 signature and OAEP encryption, each checked against the standards and the C code.',
  aspect: '4 / 3',
};

type Mode = 'aes' | 'textbook' | 'sign' | 'oaep';

const MODES = [
  { id: 'aes', label: 'AES' },
  { id: 'textbook', label: 'Textbook RSA' },
  { id: 'sign', label: 'Signature' },
  { id: 'oaep', label: 'OAEP' },
] as const;

export default function CryptoExplorer(_props: ExplorerProps) {
  const [mode, setMode] = useState<Mode>('aes');
  const aes = useAesMode(mode === 'aes');
  const textbook = useTextbookMode(mode === 'textbook');
  const sign = useSignMode(mode === 'sign');
  const oaep = useOaepMode(mode === 'oaep');
  const { views, ...frame } = { aes, textbook, sign, oaep }[mode];
  return (
    <ExplorerFrame
      title={meta.title}
      actions={
        <>
          <ViewSwitch label="Algorithm" tone="panel" items={MODES} value={mode} onChange={setMode} />
          {views}
        </>
      }
      {...frame}
      controls={<Fragment key={mode}>{frame.controls}</Fragment>}
    />
  );
}

export { AES_META, OAEP_META, SIGN_META, TEXTBOOK_META };

// ---- Static picture shown before the explorer loads (rendered on the server) ----------------------

/** A 4x4 AES state as the explorer draws it, with the plaintext of FIPS-197 appendix C. */
export function Fallback() {
  const state = [0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff];
  return (
    <svg className={styles.fallbackSvg} viewBox="0 0 120 120" preserveAspectRatio="xMidYMid meet" role="img" aria-label="A 4 by 4 AES state: the bytes 00 11 22 33 and so on up to ff, in columns">
      {state.map((b, i) => (
        <g key={i} className={styles.cell} transform={`translate(${12 + Math.floor(i / 4) * 24} ${12 + (i % 4) * 24})`}>
          <rect width={22} height={22} />
          <text x={11} y={11.5} textAnchor="middle" dominantBaseline="central">
            {b.toString(16).padStart(2, '0')}
          </text>
        </g>
      ))}
    </svg>
  );
}
