/** One 8x8 block through the encoder and the decoder, keeping every intermediate result. */
import { ZIGZAG, blockSymbols, dequantise, forwardDct, inverseDct, quantise, symbolBits, type Symbol_, type Tables } from './jpeg';

export interface BlockLab {
  /** The samples as given (0..255). */
  samples: number[];
  /** Level-shifted by -128. */
  shifted: number[];
  /** DCT coefficients F[v][u], row-major (v = vertical frequency). */
  coefficients: number[];
  /** Quantised values, row-major. */
  quantisedGrid: number[];
  /** Quantised values in zig-zag order. */
  zigzag: number[];
  /** The DCT coefficients rebuilt from the quantised ones. */
  dequantised: number[];
  /** Decoded samples, rounded and clamped to 0..255. */
  reconstructed: number[];
  /** reconstructed - samples. */
  error: number[];
  symbols: Symbol_[];
  bits: number;
  nonZero: number;
  maxError: number;
  mse: number;
  psnr: number;
}

export function analyseBlock(samples: ArrayLike<number>, quant: readonly number[], previousDc: number, tables: Tables): BlockLab {
  const shifted = Array.from({ length: 64 }, (_, i) => samples[i]! - 128);
  const coefficients = Array.from(forwardDct(shifted));
  const zigzag = quantise(coefficients, quant);
  const quantisedGrid = new Array<number>(64).fill(0);
  zigzag.forEach((value, k) => {
    quantisedGrid[ZIGZAG[k]!] = value;
  });
  const dequantised = Array.from(dequantise(zigzag, quant));
  const spatial = inverseDct(dequantised);
  const reconstructed = Array.from(spatial, (v) => Math.min(255, Math.max(0, Math.round(v + 128))));
  const error = reconstructed.map((v, i) => v - samples[i]!);
  const symbols = blockSymbols(zigzag, previousDc, tables);
  let sum = 0;
  let maxError = 0;
  for (const e of error) {
    sum += e * e;
    maxError = Math.max(maxError, Math.abs(e));
  }
  const mse = sum / 64;
  return {
    samples: Array.from(samples as ArrayLike<number>),
    shifted,
    coefficients,
    quantisedGrid,
    zigzag,
    dequantised,
    reconstructed,
    error,
    symbols,
    bits: symbolBits(symbols),
    nonZero: zigzag.filter((v, k) => k > 0 && v !== 0).length,
    maxError,
    mse,
    psnr: mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse),
  };
}

/** Starting points for the block editor. */
export const BLOCK_PRESETS: { id: string; label: string; make: () => number[] }[] = [
  { id: 'flat', label: 'Flat', make: () => new Array<number>(64).fill(150) },
  { id: 'ramp-x', label: 'Horizontal ramp', make: () => Array.from({ length: 64 }, (_, i) => 30 + (i % 8) * 28) },
  { id: 'ramp-y', label: 'Vertical ramp', make: () => Array.from({ length: 64 }, (_, i) => 30 + Math.floor(i / 8) * 28) },
  { id: 'edge', label: 'Edge', make: () => Array.from({ length: 64 }, (_, i) => ((i % 8) < 3 ? 40 : 215)) },
  { id: 'checker', label: 'Checkerboard', make: () => Array.from({ length: 64 }, (_, i) => ((i % 8) + Math.floor(i / 8)) % 2 === 0 ? 220 : 35) },
  { id: 'cosine', label: 'One cosine, (u, v) = (2, 1)', make: () => Array.from({ length: 64 }, (_, i) => 128 + 90 * Math.cos(((2 * (i % 8) + 1) * 2 * Math.PI) / 16) * Math.cos(((2 * Math.floor(i / 8) + 1) * 1 * Math.PI) / 16)) },
  { id: 'dot', label: 'Single bright pixel', make: () => Array.from({ length: 64 }, (_, i) => (i === 27 ? 255 : 90)) },
];
