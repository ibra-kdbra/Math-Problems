/**
 * AES (FIPS-197) written for display: the S-box computed from its definition in GF(2^8) (the project
 * computes it in a tower field instead of tables; the values are the same), key expansion for 128-, 192-
 * and 256-bit keys, and an encryption that keeps the state after every step of every round. The state
 * is a 16-byte array in column-major order, as in the standard: byte i sits in row i mod 4, column
 * floor(i / 4).
 */

/** Multiplication in GF(2^8) modulo x^8 + x^4 + x^3 + x + 1. */
export function gmul(a: number, b: number): number {
  let product = 0;
  for (let i = 0; i < 8; i++) {
    if (b & 1) product ^= a;
    const carry = a & 0x80;
    a = (a << 1) & 0xff;
    if (carry) a ^= 0x1b;
    b >>= 1;
  }
  return product;
}

/** b^254 = b^-1 for b != 0 (the group of nonzero elements has order 255); 0 maps to 0. */
export function ginv(b: number): number {
  if (b === 0) return 0;
  let result = 1;
  let base = b;
  for (let e = 254; e > 0; e >>= 1) {
    if (e & 1) result = gmul(result, base);
    base = gmul(base, base);
  }
  return result;
}

const rotl8 = (v: number, n: number) => ((v << n) | (v >> (8 - n))) & 0xff;

/** S(b) = b^-1 xor (b^-1 <<< 1) xor (b^-1 <<< 2) xor (b^-1 <<< 3) xor (b^-1 <<< 4) xor 0x63. */
export const SBOX: readonly number[] = Array.from({ length: 256 }, (_, b) => {
  const v = ginv(b);
  return v ^ rotl8(v, 1) ^ rotl8(v, 2) ^ rotl8(v, 3) ^ rotl8(v, 4) ^ 0x63;
});

export const KEY_SIZES = [128, 192, 256] as const;
export type KeySize = (typeof KEY_SIZES)[number];

export const roundsFor = (keyBytes: number): number => keyBytes / 4 + 6;

export interface KeyWord {
  index: number;
  bytes: number[];
  /** How this word was made, for the key-schedule table. */
  how: 'key' | 'rot-sub-rcon' | 'sub' | 'xor';
  /** The intermediate values of the special steps. */
  rot?: number[];
  sub?: number[];
  rcon?: number;
}

/** The expanded key as words, each annotated with the step that produced it. */
export function expandKey(key: number[]): KeyWord[] {
  const nk = key.length / 4;
  const nr = nk + 6;
  const words: KeyWord[] = [];
  for (let i = 0; i < nk; i++) words.push({ index: i, bytes: key.slice(4 * i, 4 * i + 4), how: 'key' });
  let rcon = 1;
  for (let i = nk; i < 4 * (nr + 1); i++) {
    let temp = words[i - 1]!.bytes.slice();
    let how: KeyWord['how'] = 'xor';
    let rot: number[] | undefined;
    let sub: number[] | undefined;
    let usedRcon: number | undefined;
    if (i % nk === 0) {
      rot = [temp[1]!, temp[2]!, temp[3]!, temp[0]!];
      sub = rot.map((b) => SBOX[b]!);
      usedRcon = rcon;
      temp = sub.slice();
      temp[0]! ^= rcon;
      rcon = gmul(rcon, 2);
      how = 'rot-sub-rcon';
    } else if (nk > 6 && i % nk === 4) {
      sub = temp.map((b) => SBOX[b]!);
      temp = sub.slice();
      how = 'sub';
    }
    const prev = words[i - nk]!.bytes;
    words.push({ index: i, bytes: temp.map((b, k) => b ^ prev[k]!), how, rot, sub, rcon: usedRcon });
  }
  return words;
}

export type StepName = 'input' | 'SubBytes' | 'ShiftRows' | 'MixColumns' | 'AddRoundKey';

export interface Snapshot {
  round: number;
  step: StepName;
  state: number[];
}

export const subBytes = (s: number[]): number[] => s.map((b) => SBOX[b]!);

/** Row r is rotated left by r positions: new[row r, col c] = old[row r, col (c + r) mod 4]. */
export function shiftRows(s: number[]): number[] {
  const out = new Array<number>(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = s[((c + r) % 4) * 4 + r]!;
  return out;
}

/** Each column times the polynomial 3x^3 + x^2 + x + 2 modulo x^4 + 1. */
export function mixColumns(s: number[]): number[] {
  const out = new Array<number>(16);
  for (let c = 0; c < 4; c++) {
    const a = s.slice(c * 4, c * 4 + 4);
    out[c * 4] = gmul(a[0]!, 2) ^ gmul(a[1]!, 3) ^ a[2]! ^ a[3]!;
    out[c * 4 + 1] = a[0]! ^ gmul(a[1]!, 2) ^ gmul(a[2]!, 3) ^ a[3]!;
    out[c * 4 + 2] = a[0]! ^ a[1]! ^ gmul(a[2]!, 2) ^ gmul(a[3]!, 3);
    out[c * 4 + 3] = gmul(a[0]!, 3) ^ a[1]! ^ a[2]! ^ gmul(a[3]!, 2);
  }
  return out;
}

export const roundKey = (words: KeyWord[], round: number): number[] => words.slice(4 * round, 4 * round + 4).flatMap((w) => w.bytes);

export const addRoundKey = (s: number[], key: number[]): number[] => s.map((b, i) => b ^ key[i]!);

export interface Trace {
  snapshots: Snapshot[];
  rounds: number;
  words: KeyWord[];
  output: number[];
}

/** Encrypts one block, recording the state after each step: input, then AddRoundKey, then per round SubBytes, ShiftRows, MixColumns (not in the last round) and AddRoundKey. */
export function encryptTrace(block: number[], key: number[]): Trace {
  const words = expandKey(key);
  const rounds = roundsFor(key.length);
  const snapshots: Snapshot[] = [{ round: 0, step: 'input', state: block.slice() }];
  let state = addRoundKey(block, roundKey(words, 0));
  snapshots.push({ round: 0, step: 'AddRoundKey', state });
  for (let round = 1; round <= rounds; round++) {
    state = subBytes(state);
    snapshots.push({ round, step: 'SubBytes', state });
    state = shiftRows(state);
    snapshots.push({ round, step: 'ShiftRows', state });
    if (round < rounds) {
      state = mixColumns(state);
      snapshots.push({ round, step: 'MixColumns', state });
    }
    state = addRoundKey(state, roundKey(words, round));
    snapshots.push({ round, step: 'AddRoundKey', state });
  }
  return { snapshots, rounds, words, output: state };
}

export const encryptBlock = (block: number[], key: number[]): number[] => encryptTrace(block, key).output;

export const popcount = (v: number): number => {
  let n = 0;
  for (; v; v &= v - 1) n++;
  return n;
};

/** Number of bits in which two states differ. */
export const hamming = (a: number[], b: number[]): number => a.reduce((n, v, i) => n + popcount(v ^ b[i]!), 0);

export function hexToBytes(text: string): number[] | null {
  const clean = text.replace(/[\s:,]|0x/gi, '');
  if (!/^[0-9a-fA-F]*$/.test(clean) || clean.length % 2 !== 0) return null;
  return Array.from({ length: clean.length / 2 }, (_, i) => parseInt(clean.slice(i * 2, i * 2 + 2), 16));
}

export const bytesToHex = (b: ArrayLike<number>): string => Array.from(b as ArrayLike<number>, (v) => v.toString(16).padStart(2, '0')).join('');

/** Published test vectors: FIPS-197 appendix B and C. */
export const FIPS_VECTORS: { id: string; label: string; key: string; plaintext: string; ciphertext: string }[] = [
  { id: 'b', label: 'FIPS-197 appendix B', key: '2b7e151628aed2a6abf7158809cf4f3c', plaintext: '3243f6a8885a308d313198a2e0370734', ciphertext: '3925841d02dc09fbdc118597196a0b32' },
  { id: 'c1', label: 'C.1 AES-128', key: '000102030405060708090a0b0c0d0e0f', plaintext: '00112233445566778899aabbccddeeff', ciphertext: '69c4e0d86a7b0430d8cdb78070b4c55a' },
  { id: 'c2', label: 'C.2 AES-192', key: '000102030405060708090a0b0c0d0e0f1011121314151617', plaintext: '00112233445566778899aabbccddeeff', ciphertext: 'dda97ca4864cdfe06eaf70a0ec0d7191' },
  { id: 'c3', label: 'C.3 AES-256', key: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f', plaintext: '00112233445566778899aabbccddeeff', ciphertext: '8ea2b7ca516745bfeafc49904b496089' },
];
