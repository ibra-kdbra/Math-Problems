/**
 * Cryptography explorer: the algorithms of the project's C library, one tab each. AES shows the 4x4
 * state through every round with the key schedule and an avalanche experiment; the RSA tabs show a
 * textbook key from small primes with square-and-multiply, a PKCS#1 v1.5 signature and RSA-OAEP under
 * the project's 2048-bit test key. Every value is checked against the standards and the C code.
 */
import { useState } from 'react';
import type { ExplorerMeta, ExplorerProps } from '../../kit';
import shared from '../_shared/shared.module.css';
import { AES_META, AesMode } from './AesMode';
import { OAEP_META, OaepMode } from './OaepMode';
import { SIGN_META, SignMode } from './SignMode';
import { TEXTBOOK_META, TextbookMode } from './TextbookMode';
import styles from './crypto.module.css';

export const meta: ExplorerMeta = {
  title: 'Cryptography explorer',
  summary:
    'AES round by round with the key schedule and an avalanche experiment, checked against FIPS-197, and RSA: a textbook key from small primes, a PKCS#1 v1.5 signature and RSA-OAEP encryption, with the textbook-RSA warning explained.',
  aspect: '3 / 2',
};

type Mode = 'aes' | 'textbook' | 'sign' | 'oaep';

const TABS: [Mode, string][] = [
  ['aes', 'AES rounds'],
  ['textbook', 'Textbook RSA'],
  ['sign', 'Signature'],
  ['oaep', 'OAEP encryption'],
];

export default function CryptoExplorer(_props: ExplorerProps) {
  const [mode, setMode] = useState<Mode>('aes');
  const tabs = (
    <div className={shared.tabs} role="group" aria-label="Algorithm">
      {TABS.map(([id, label]) => (
        <button key={id} type="button" className={shared.tab} aria-pressed={mode === id} onClick={() => setMode(id)}>
          {label}
        </button>
      ))}
    </div>
  );
  switch (mode) {
    case 'aes':
      return <AesMode tabs={tabs} />;
    case 'textbook':
      return <TextbookMode tabs={tabs} />;
    case 'sign':
      return <SignMode tabs={tabs} />;
    case 'oaep':
      return <OaepMode tabs={tabs} />;
  }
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
