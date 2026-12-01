/**
 * RSA with BigInt: key generation from two primes (the project's rules: e coprime to lambda(n),
 * d = e^-1 mod lambda(n)), square-and-multiply exponentiation with its steps recorded, the extended
 * Euclidean algorithm with its steps, textbook RSA on integers, RSASSA-PKCS1-v1_5 with SHA-256 and
 * RSAES-OAEP with SHA-256 and MGF1 (RFC 8017), which are what src/rsa.c, src/sign.c and src/oaep.c do.
 */
import { sha256 } from './sha256';

export const bytesToBig = (b: ArrayLike<number>): bigint => {
  let v = 0n;
  for (let i = 0; i < b.length; i++) v = (v << 8n) | BigInt(b[i]!);
  return v;
};

export function bigToBytes(v: bigint, length: number): number[] {
  const out = new Array<number>(length).fill(0);
  for (let i = length - 1; i >= 0 && v > 0n; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  if (v > 0n) throw new Error('value does not fit');
  return out;
}

export function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n % mod;
  base %= mod;
  while (exp > 0n) {
    if (exp & 1n) result = (result * base) % mod;
    base = (base * base) % mod;
    exp >>= 1n;
  }
  return result;
}

export interface PowStep {
  /** Index of the exponent bit, from the top. */
  bit: number;
  value: 0 | 1;
  afterSquare: bigint;
  afterMultiply: bigint;
}

/** Left-to-right square and multiply: r <- r^2, and r <- r * b when the bit is 1; the steps are listed. */
export function modPowSteps(base: bigint, exp: bigint, mod: bigint): { result: bigint; steps: PowStep[] } {
  const bits = exp.toString(2);
  let r = 1n % mod;
  const steps: PowStep[] = [];
  for (let i = 0; i < bits.length; i++) {
    r = (r * r) % mod;
    const afterSquare = r;
    if (bits[i] === '1') r = (r * base) % mod;
    steps.push({ bit: i, value: bits[i] === '1' ? 1 : 0, afterSquare, afterMultiply: r });
  }
  return { result: r, steps };
}

export const gcd = (a: bigint, b: bigint): bigint => {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};

export const lcm = (a: bigint, b: bigint): bigint => (a / gcd(a, b)) * b;

export interface EuclidRow {
  a: bigint;
  b: bigint;
  quotient: bigint;
  remainder: bigint;
  /** Coefficients with remainder = s*e + t*lambda. */
  s: bigint;
  t: bigint;
}

/** Extended Euclid on (a, b): rows of a = q b + r with the Bezout coefficients of each remainder. */
export function extendedEuclid(a: bigint, b: bigint): { gcd: bigint; x: bigint; y: bigint; rows: EuclidRow[] } {
  const rows: EuclidRow[] = [];
  let [r0, r1] = [a, b];
  let [s0, s1] = [1n, 0n];
  let [t0, t1] = [0n, 1n];
  while (r1 !== 0n) {
    const q = r0 / r1;
    const r2 = r0 - q * r1;
    const s2 = s0 - q * s1;
    const t2 = t0 - q * t1;
    rows.push({ a: r0, b: r1, quotient: q, remainder: r2, s: s2, t: t2 });
    [r0, r1] = [r1, r2];
    [s0, s1] = [s1, s2];
    [t0, t1] = [t1, t2];
  }
  return { gcd: r0, x: s0, y: t0, rows };
}

export function modInverse(a: bigint, m: bigint): bigint | null {
  const { gcd: g, x } = extendedEuclid(((a % m) + m) % m, m);
  if (g !== 1n) return null;
  return ((x % m) + m) % m;
}

const SMALL_PRIMES = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n];

/** Miller-Rabin with the first twelve primes as bases: deterministic below 3.3 * 10^24, very strong above. */
export function isProbablePrime(n: bigint): boolean {
  if (n < 2n) return false;
  for (const p of SMALL_PRIMES) {
    if (n === p) return true;
    if (n % p === 0n) return false;
  }
  let d = n - 1n;
  let s = 0;
  while ((d & 1n) === 0n) {
    d >>= 1n;
    s++;
  }
  outer: for (const a of SMALL_PRIMES) {
    let x = modPow(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    for (let i = 1; i < s; i++) {
      x = (x * x) % n;
      if (x === n - 1n) continue outer;
    }
    return false;
  }
  return true;
}

/** A random prime of exactly `bits` bits (top two bits set, odd), from the given source of random numbers in [0, 1). */
export function randomPrime(bits: number, random: () => number = Math.random): bigint {
  for (;;) {
    let v = 0n;
    for (let i = 0; i < bits; i++) v = (v << 1n) | (random() < 0.5 ? 0n : 1n);
    v |= (1n << BigInt(bits - 1)) | (1n << BigInt(bits - 2)) | 1n;
    if (isProbablePrime(v)) return v;
  }
}

export interface RsaKey {
  p: bigint;
  q: bigint;
  n: bigint;
  e: bigint;
  phi: bigint;
  /** lambda(n) = lcm(p - 1, q - 1) */
  lambda: bigint;
  d: bigint;
  dp: bigint;
  dq: bigint;
  qinv: bigint;
  euclid: EuclidRow[];
}

/** Builds the key pair from two primes and e; returns an error message in words when the choice does not work. */
export function makeKey(p: bigint, q: bigint, e: bigint): RsaKey | string {
  if (p < 3n || !isProbablePrime(p)) return `p = ${p} is not a prime (it must be an odd prime).`;
  if (q < 3n || !isProbablePrime(q)) return `q = ${q} is not a prime (it must be an odd prime).`;
  if (p === q) return 'p and q must be different primes: with p = q the modulus is a square and is easy to factor.';
  const lambda = lcm(p - 1n, q - 1n);
  if (e < 3n || e >= lambda) return `e must satisfy 3 ≤ e < λ(n) = ${lambda}.`;
  const g = gcd(e, lambda);
  if (g !== 1n) return `e = ${e} shares the factor ${g} with λ(n) = ${lambda}, so it has no inverse: choose another e.`;
  const { x, rows } = extendedEuclid(e, lambda);
  const d = ((x % lambda) + lambda) % lambda;
  const qinv = modInverse(q, p) ?? 0n;
  return { p, q, n: p * q, e, phi: (p - 1n) * (q - 1n), lambda, d, dp: d % (p - 1n), dq: d % (q - 1n), qinv, euclid: rows };
}

/** m^d mod n by the Chinese remainder theorem (Garner): m1 = c^dp mod p, m2 = c^dq mod q, h = qinv (m1 - m2) mod p, m = m2 + h q. */
export function privateCrt(c: bigint, key: RsaKey): bigint {
  const m1 = modPow(c % key.p, key.dp, key.p);
  const m2 = modPow(c % key.q, key.dq, key.q);
  const h = (((key.qinv * (m1 - m2)) % key.p) + key.p) % key.p;
  return m2 + h * key.q;
}

// ---- RFC 8017: PKCS#1 v1.5 signatures and OAEP --------------------------------------------------

const DIGEST_INFO_SHA256 = [0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01, 0x05, 0x00, 0x04, 0x20];

export interface Pkcs1Encoding {
  em: number[];
  hash: number[];
  ffCount: number;
}

/** EM = 00 01 FF..FF 00 DigestInfo || SHA-256(M), k bytes. */
export function emsaPkcs1v15(message: number[], k: number): Pkcs1Encoding {
  const hash = sha256(message);
  const t = [...DIGEST_INFO_SHA256, ...hash];
  const ffCount = k - t.length - 3;
  if (ffCount < 8) throw new Error('the modulus is too short for this signature');
  return { em: [0x00, 0x01, ...new Array<number>(ffCount).fill(0xff), 0x00, ...t], hash, ffCount };
}

export function mgf1(seed: number[], length: number): number[] {
  const out: number[] = [];
  for (let counter = 0; out.length < length; counter++) out.push(...sha256([...seed, (counter >>> 24) & 0xff, (counter >>> 16) & 0xff, (counter >>> 8) & 0xff, counter & 0xff]));
  return out.slice(0, length);
}

export const OAEP_OVERHEAD = 66;

export interface OaepEncoding {
  lHash: number[];
  psLength: number;
  db: number[];
  dbMask: number[];
  maskedDb: number[];
  seedMask: number[];
  maskedSeed: number[];
  em: number[];
}

/** RSAES-OAEP encoding with SHA-256: DB = H(L) || 0..0 || 01 || M, then the two MGF1 masks. */
export function oaepEncode(message: number[], label: number[], seed: number[], k: number): OaepEncoding {
  if (seed.length !== 32) throw new Error('the seed must be 32 bytes');
  if (message.length > k - OAEP_OVERHEAD) throw new Error(`the message may have at most ${k - OAEP_OVERHEAD} bytes for this key`);
  const lHash = sha256(label);
  const psLength = k - message.length - OAEP_OVERHEAD;
  const db = [...lHash, ...new Array<number>(psLength).fill(0), 0x01, ...message];
  const dbMask = mgf1(seed, k - 33);
  const maskedDb = db.map((b, i) => b ^ dbMask[i]!);
  const seedMask = mgf1(maskedDb, 32);
  const maskedSeed = seed.map((b, i) => b ^ seedMask[i]!);
  return { lHash, psLength, db, dbMask, maskedDb, seedMask, maskedSeed, em: [0x00, ...maskedSeed, ...maskedDb] };
}

/** Decodes an OAEP block; null for any kind of failure (the same answer for every failure, as the library does). */
export function oaepDecode(em: number[], label: number[]): number[] | null {
  const k = em.length;
  if (k < OAEP_OVERHEAD) return null;
  const maskedSeed = em.slice(1, 33);
  const maskedDb = em.slice(33);
  const seedMask = mgf1(maskedDb, 32);
  const seed = maskedSeed.map((b, i) => b ^ seedMask[i]!);
  const dbMask = mgf1(seed, k - 33);
  const db = maskedDb.map((b, i) => b ^ dbMask[i]!);
  const lHash = sha256(label);
  let good = em[0] === 0 && lHash.every((b, i) => db[i] === b);
  let index = -1;
  for (let i = 32; i < db.length; i++) {
    if (db[i] !== 0) {
      if (db[i] === 1) index = i;
      else good = false;
      break;
    }
  }
  if (index < 0) good = false;
  return good ? db.slice(index + 1) : null;
}

export const rsaPublic = (m: bigint, key: { n: bigint; e: bigint }): bigint => modPow(m, key.e, key.n);

// ---- the test key of the project (tests/test_key.h) -------------------------------------------

const hex = (s: string) => BigInt(`0x${s}`);

/** The 2048-bit key that the project's RSA tests share; made with OpenSSL and published as a test vector, never for real use. */
export const TEST_KEY: RsaKey = (() => {
  const p = hex(
    'd4e9cb08b9e83b84a5feecc25db310b770d3e4c359881e7b2eb04947e482dd4b7f1fa9279a54546134683bcab7fd636ae8d7b947a5b9474186aa5ae4f0319e5b9e725861fdb412197d88a9405b19e2358ba1071415a03bde021a6c32bacd4226e3af1b9b6f640c7c17e309733f9fc99e0f9755bfadfd4d90f76b183f98b13683',
  );
  const q = hex(
    'c8b86956866c8b08777c3c488d6b50472efe787ccd779a46dfa89ab042fea7c5f9552962edb15296cfd70f9ede20996eedb0a649f4d52af8d06ab5b0890e9f6fe7547d036338398bc8a08a566edf50f846e929fa32c2a471b82c915fe72ed0dff4826c65246c152215d6311c2b5d9be7b5da976e8eebafa5bf0ed474c4b60309',
  );
  const d = hex(
    '2a617955e5432641d7615e51040b42ce568187deb86f64b0ead0c3fb2b576a794b370336a6b2e9db70b66910172abdb9449c132a5c2a0921cfa136f971ee9737d0a7421b4e4447eb41591d6ba012c3b2efa840db513ee58a2b68b919ea47c52b79d2e802951218663112fb8b9110ecb631b14c2672d74d564c1a099d24c0657e55620817e6a34c4cf11feaf1eccfc6c3166fbf616deae5e38eda63bcc3f3ad41cb98178d961386c7ad335d8e9ed3555f0b5e6583e011d4af3aee6c26a02d3ba83730bcb56841e85ef981ba90f13a1b5da9da38ac6e536e0cd5fabd9d98f7de5e571df72c4a91f39c1d0fd1ecca359cf2e053f074385058c6af49f80f08aa9be1',
  );
  return { p, q, n: p * q, e: 65537n, phi: (p - 1n) * (q - 1n), lambda: lcm(p - 1n, q - 1n), d, dp: d % (p - 1n), dq: d % (q - 1n), qinv: modInverse(q, p)!, euclid: [] };
})();
