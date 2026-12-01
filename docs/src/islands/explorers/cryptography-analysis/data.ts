/**
 * The benchmark results of Security_Algorithms/Cryptography-Analysis (the CSV files in its results/
 * folder, committed with the project), read at build time, parsed and given the labels the charts need.
 */
import bike from '../../../../../Security_Algorithms/Cryptography-Analysis/results/BIKE.csv?raw';
import dilithium from '../../../../../Security_Algorithms/Cryptography-Analysis/results/CRYSTALS_Dilithium.csv?raw';
import ecc from '../../../../../Security_Algorithms/Cryptography-Analysis/results/ECC.csv?raw';
import falcon from '../../../../../Security_Algorithms/Cryptography-Analysis/results/Falcon.csv?raw';
import frodo from '../../../../../Security_Algorithms/Cryptography-Analysis/results/FrodoKEM.csv?raw';
import kyber from '../../../../../Security_Algorithms/Cryptography-Analysis/results/Kyber.csv?raw';
import ntru from '../../../../../Security_Algorithms/Cryptography-Analysis/results/NTRU_Prime.csv?raw';
import rsa from '../../../../../Security_Algorithms/Cryptography-Analysis/results/RSA.csv?raw';
import environment from '../../../../../Security_Algorithms/Cryptography-Analysis/results/environment.txt?raw';

export interface Row {
  family: string;
  algorithm: string;
  operation: string;
  messageBytes: number;
  iterations: number;
  median: number;
  p95: number;
  mean: number;
  min: number;
  publicKey: number;
  secretKey: number;
  output: number;
  library: string;
  /** Group used for filtering and colour: RSA-OAEP, ECDSA, ML-KEM, ... */
  group: Group;
  classical: boolean;
  /** NIST security category (1 to 5) where the project's README gives one. */
  category: number | null;
}

export const GROUPS = ['RSA-OAEP', 'ECDSA', 'ML-KEM', 'Kyber (round 3)', 'FrodoKEM', 'BIKE', 'sntrup761', 'Falcon', 'ML-DSA'] as const;
export type Group = (typeof GROUPS)[number];

export const GROUP_KIND: Record<Group, 'encryption' | 'kem' | 'signature'> = {
  'RSA-OAEP': 'encryption',
  ECDSA: 'signature',
  'ML-KEM': 'kem',
  'Kyber (round 3)': 'kem',
  FrodoKEM: 'kem',
  BIKE: 'kem',
  sntrup761: 'kem',
  Falcon: 'signature',
  'ML-DSA': 'signature',
};

export function groupOf(algorithm: string): Group {
  if (algorithm.startsWith('RSA')) return 'RSA-OAEP';
  if (algorithm.startsWith('ECDSA')) return 'ECDSA';
  if (algorithm.startsWith('ML-KEM')) return 'ML-KEM';
  if (algorithm.startsWith('Kyber')) return 'Kyber (round 3)';
  if (algorithm.startsWith('Frodo')) return 'FrodoKEM';
  if (algorithm.startsWith('BIKE')) return 'BIKE';
  if (algorithm.startsWith('sntrup')) return 'sntrup761';
  if (algorithm.startsWith('Falcon')) return 'Falcon';
  return 'ML-DSA';
}

/** NIST categories as stated in the project's README (the "~" ones are classical-strength equivalents). */
export function categoryOf(algorithm: string): number | null {
  const table: [RegExp, number | null][] = [
    [/^RSA-2048/, null],
    [/^RSA-3072/, 1],
    [/^RSA-4096/, null],
    [/^ECDSA-P-224/, null],
    [/^ECDSA-P-256/, 1],
    [/^ECDSA-P-384/, 3],
    [/^ECDSA-P-521/, 5],
    [/(ML-KEM-512|Kyber512)$/, 1],
    [/(ML-KEM-768|Kyber768)$/, 3],
    [/(ML-KEM-1024|Kyber1024)$/, 5],
    [/^sntrup761/, 2],
    [/^FrodoKEM-640/, 1],
    [/^FrodoKEM-976/, 3],
    [/^FrodoKEM-1344/, 5],
    [/^BIKE-L1/, 1],
    [/^BIKE-L3/, 3],
    [/^BIKE-L5/, 5],
    [/^Falcon-512/, 1],
    [/^Falcon-1024/, 5],
    [/^ML-DSA-44/, 2],
    [/^ML-DSA-65/, 3],
    [/^ML-DSA-87/, 5],
  ];
  for (const [re, c] of table) if (re.test(algorithm)) return c;
  return null;
}

export function parseCsv(text: string): Row[] {
  const lines = text.trim().split(/\r?\n/);
  const header = lines[0]!.split(',');
  const col = (name: string) => header.indexOf(name);
  const idx = {
    family: col('family'),
    algorithm: col('algorithm'),
    operation: col('operation'),
    messageBytes: col('message_bytes'),
    iterations: col('iterations'),
    median: col('median_us'),
    p95: col('p95_us'),
    mean: col('mean_us'),
    min: col('min_us'),
    publicKey: col('public_key_bytes'),
    secretKey: col('secret_key_bytes'),
    output: col('ciphertext_or_signature_bytes'),
    library: col('library'),
  };
  return lines.slice(1).map((line) => {
    const f = line.split(',');
    const algorithm = f[idx.algorithm]!;
    const group = groupOf(algorithm);
    return {
      family: f[idx.family]!,
      algorithm,
      operation: f[idx.operation]!,
      messageBytes: Number(f[idx.messageBytes]),
      iterations: Number(f[idx.iterations]),
      median: Number(f[idx.median]),
      p95: Number(f[idx.p95]),
      mean: Number(f[idx.mean]),
      min: Number(f[idx.min]),
      publicKey: Number(f[idx.publicKey]),
      secretKey: Number(f[idx.secretKey]),
      output: Number(f[idx.output]),
      library: f.slice(idx.library).join(','),
      group,
      classical: group === 'RSA-OAEP' || group === 'ECDSA',
      category: categoryOf(algorithm),
    };
  });
}

export const ROWS: Row[] = [rsa, ecc, kyber, ntru, frodo, bike, falcon, dilithium].flatMap(parseCsv);
export const ENVIRONMENT: string = environment;

/** Roles the operations share across families: what the bar charts compare. */
export const ROLES = [
  { id: 'keygen', label: 'Key generation', members: ['keygen'] },
  { id: 'forward', label: 'Encrypt, encapsulate or sign', members: ['encrypt', 'encaps', 'sign'] },
  { id: 'inverse', label: 'Decrypt, decapsulate or verify', members: ['decrypt', 'decaps', 'verify'] },
  { id: 'dem_encrypt', label: 'Symmetric encryption (HKDF + AES-GCM)', members: ['dem_encrypt'] },
  { id: 'dem_decrypt', label: 'Symmetric decryption (HKDF + AES-GCM)', members: ['dem_decrypt'] },
] as const;
export type RoleId = (typeof ROLES)[number]['id'];

export const MESSAGE_SIZES = [32, 230, 766] as const;

/** The row of one algorithm for a role (and message size for operations on a message), if it was measured. */
export function rowFor(algorithm: string, role: RoleId, size: number): Row | undefined {
  const members: readonly string[] = ROLES.find((r) => r.id === role)!.members;
  const candidates = ROWS.filter((r) => r.algorithm === algorithm && members.includes(r.operation));
  const usesMessage = candidates.some((r) => r.messageBytes > 0);
  return candidates.find((r) => (usesMessage ? r.messageBytes === size : true));
}

export const ALGORITHMS: string[] = [...new Set(ROWS.map((r) => r.algorithm))];

export function algorithmInfo(algorithm: string): Row {
  return ROWS.find((r) => r.algorithm === algorithm)!;
}

/** Microseconds as µs, ms or s. */
export function formatTime(us: number): string {
  if (us >= 1e6) return `${(us / 1e6).toFixed(us >= 1e7 ? 1 : 2)} s`;
  if (us >= 1e3) return `${(us / 1e3).toFixed(us >= 1e4 ? 1 : 2)} ms`;
  if (us >= 100) return `${us.toFixed(0)} µs`;
  return `${us.toFixed(us >= 10 ? 1 : 2)} µs`;
}

/** Tick labels for decades of bytes: 100 B, 1 kB, 10 kB, 100 kB. */
export function tickBytes(b: number): string {
  return b >= 1e6 ? `${b / 1e6} MB` : b >= 1000 ? `${b / 1000} kB` : `${b} B`;
}

export function formatBytes(b: number): string {
  return b >= 10000 ? `${(b / 1000).toFixed(1)} kB` : `${b} B`;
}
