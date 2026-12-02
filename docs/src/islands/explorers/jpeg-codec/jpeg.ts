/**
 * The encoder of Encoder_Decoder/image_en-decoding (src/jpeg_encode.cpp, dct.cpp, jpeg_tables.cpp) in
 * TypeScript: colour conversion, chroma subsampling, the 8x8 DCT, quantisation with the Annex K tables
 * scaled by a quality setting (libjpeg's convention), zig-zag order, run-length and Huffman coding with
 * the Annex K "typical" tables, and the baseline JFIF file. It writes real bytes, so the size is the
 * size the C++ program would produce, and the file opens in any viewer.
 */

// ---- tables -----------------------------------------------------------------------------------

/** T.81 Table K.1, luminance, row-major. */
export const ANNEX_K_LUMA: readonly number[] = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64,
  78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];

/** T.81 Table K.2, chrominance, row-major. */
export const ANNEX_K_CHROMA: readonly number[] = [
  17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
];

/** ZIGZAG[k] is the row-major index of the k-th coefficient in zig-zag order (T.81 Figure A.6). */
export const ZIGZAG: readonly number[] = (() => {
  const order: number[] = [];
  for (let d = 0; d < 15; d++) {
    const firstRow = d < 8 ? 0 : d - 7;
    const lastRow = d < 8 ? d : 7;
    for (let i = 0; i <= lastRow - firstRow; i++) {
      const row = d % 2 === 1 ? firstRow + i : lastRow - i;
      order.push(row * 8 + (d - row));
    }
  }
  return order;
})();

/** Quantisation table for a quality 1..100: s = 5000/q below 50, 200 - 2q above; Q' = (Q s + 50) / 100 clamped to 1..255. */
export function scaleQuantTable(base: readonly number[], quality: number): number[] {
  if (!(quality >= 1 && quality <= 100)) throw new Error('quality must be between 1 and 100');
  const scale = quality < 50 ? Math.trunc(5000 / quality) : 200 - 2 * quality;
  return base.map((q) => Math.min(255, Math.max(1, Math.trunc((q * scale + 50) / 100))));
}

export interface HuffmanSpec {
  counts: number[];
  symbols: number[];
}

export const DC_LUMA: HuffmanSpec = { counts: [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], symbols: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };
export const DC_CHROMA: HuffmanSpec = { counts: [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], symbols: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };
export const AC_LUMA: HuffmanSpec = {
  counts: [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d],
  symbols: [
    0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0, 0x24,
    0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53,
    0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x92, 0x93,
    0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9,
    0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa,
  ],
};
export const AC_CHROMA: HuffmanSpec = {
  counts: [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77],
  symbols: [
    0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71, 0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0, 0x15,
    0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a,
    0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a,
    0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7,
    0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa,
  ],
};

export interface HuffmanCodes {
  code: number[];
  length: number[];
}

/** Canonical Huffman codes from a DHT-style spec: counts per length, symbols in order of increasing code. */
export function makeCodes(spec: HuffmanSpec): HuffmanCodes {
  const code = new Array<number>(256).fill(0);
  const length = new Array<number>(256).fill(0);
  let c = 0;
  let k = 0;
  for (let len = 1; len <= 16; len++) {
    for (let i = 0; i < spec.counts[len - 1]!; i++) {
      const symbol = spec.symbols[k++]!;
      code[symbol] = c++;
      length[symbol] = len;
    }
    c <<= 1;
  }
  return { code, length };
}

const CODES = { dcLuma: makeCodes(DC_LUMA), acLuma: makeCodes(AC_LUMA), dcChroma: makeCodes(DC_CHROMA), acChroma: makeCodes(AC_CHROMA) };

// ---- DCT --------------------------------------------------------------------------------------

/** The orthonormal 1-D DCT-II basis (stored as 32-bit floats, as the C++ program does) B[k][n] = C(k)/2 cos((2n+1) k pi / 16); F = B f B^T, f = B^T F B. */
export const BASIS: Float64Array[] = (() => {
  const rows: Float64Array[] = [];
  for (let k = 0; k < 8; k++) {
    const row = new Float64Array(8);
    const scale = (k === 0 ? Math.SQRT1_2 : 1) / 2;
    for (let n = 0; n < 8; n++) row[n] = Math.fround(scale * Math.cos(((2 * n + 1) * k * Math.PI) / 16));
    rows.push(row);
  }
  return rows;
})();

/** Forward 8x8 DCT of level-shifted samples (row-major in, row-major out; index = 8 v + u), in 32-bit float arithmetic like the C++ code. */
export function forwardDct(samples: ArrayLike<number>, out: Float64Array = new Float64Array(64)): Float64Array {
  const f = Math.fround;
  const rows = new Float64Array(64);
  for (let y = 0; y < 8; y++)
    for (let u = 0; u < 8; u++) {
      let sum = 0;
      for (let x = 0; x < 8; x++) sum = f(sum + f(BASIS[u]![x]! * samples[y * 8 + x]!));
      rows[y * 8 + u] = sum;
    }
  for (let v = 0; v < 8; v++)
    for (let u = 0; u < 8; u++) {
      let sum = 0;
      for (let y = 0; y < 8; y++) sum = f(sum + f(BASIS[v]![y]! * rows[y * 8 + u]!));
      out[v * 8 + u] = sum;
    }
  return out;
}

export function inverseDct(coefficients: ArrayLike<number>, out: Float64Array = new Float64Array(64)): Float64Array {
  const f = Math.fround;
  const rows = new Float64Array(64);
  for (let v = 0; v < 8; v++)
    for (let x = 0; x < 8; x++) {
      let sum = 0;
      for (let u = 0; u < 8; u++) sum = f(sum + f(BASIS[u]![x]! * coefficients[v * 8 + u]!));
      rows[v * 8 + x] = sum;
    }
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      let sum = 0;
      for (let v = 0; v < 8; v++) sum = f(sum + f(BASIS[v]![y]! * rows[v * 8 + x]!));
      out[y * 8 + x] = sum;
    }
  return out;
}

// ---- entropy coding of one block ---------------------------------------------------------------

export const magnitudeCategory = (value: number): number => {
  let m = Math.abs(value);
  let bits = 0;
  while (m !== 0) {
    bits++;
    m >>= 1;
  }
  return bits;
};

const magnitudeBits = (value: number, category: number) => (value >= 0 ? value : value + (1 << category) - 1);

export interface Symbol_ {
  kind: 'DC' | 'AC' | 'ZRL' | 'EOB';
  /** Zig-zag index of the coefficient (DC 0), or of the first of the run for ZRL/EOB. */
  at: number;
  run: number;
  /** The coefficient value (DC: the difference to the previous block). */
  value: number;
  category: number;
  /** The Huffman symbol byte (category for DC, run<<4|category for AC). */
  symbol: number;
  codeBits: number;
  codeLength: number;
  extraBits: number;
  extraLength: number;
}

export interface Tables {
  dc: HuffmanCodes;
  ac: HuffmanCodes;
}

/** The symbols the encoder writes for a quantised block (zig-zag order) and the DC predictor before it. */
export function blockSymbols(zz: ArrayLike<number>, previousDc: number, tables: Tables): Symbol_[] {
  const out: Symbol_[] = [];
  const diff = zz[0]! - previousDc;
  const dcCat = magnitudeCategory(diff);
  out.push({
    kind: 'DC',
    at: 0,
    run: 0,
    value: diff,
    category: dcCat,
    symbol: dcCat,
    codeBits: tables.dc.code[dcCat]!,
    codeLength: tables.dc.length[dcCat]!,
    extraBits: dcCat > 0 ? magnitudeBits(diff, dcCat) : 0,
    extraLength: dcCat,
  });
  let run = 0;
  let runStart = 1;
  for (let k = 1; k < 64; k++) {
    const value = zz[k]!;
    if (value === 0) {
      if (run === 0) runStart = k;
      run++;
      continue;
    }
    while (run > 15) {
      out.push({ kind: 'ZRL', at: runStart, run: 16, value: 0, category: 0, symbol: 0xf0, codeBits: tables.ac.code[0xf0]!, codeLength: tables.ac.length[0xf0]!, extraBits: 0, extraLength: 0 });
      run -= 16;
      runStart += 16;
    }
    const cat = magnitudeCategory(value);
    const symbol = (run << 4) | cat;
    out.push({ kind: 'AC', at: k, run, value, category: cat, symbol, codeBits: tables.ac.code[symbol]!, codeLength: tables.ac.length[symbol]!, extraBits: magnitudeBits(value, cat), extraLength: cat });
    run = 0;
  }
  if (run > 0) out.push({ kind: 'EOB', at: 64 - run, run, value: 0, category: 0, symbol: 0, codeBits: tables.ac.code[0]!, codeLength: tables.ac.length[0]!, extraBits: 0, extraLength: 0 });
  return out;
}

export const symbolBits = (symbols: Symbol_[]) => symbols.reduce((sum, s) => sum + s.codeLength + s.extraLength, 0);

export const LUMA_TABLES: Tables = { dc: CODES.dcLuma, ac: CODES.acLuma };
export const CHROMA_TABLES: Tables = { dc: CODES.dcChroma, ac: CODES.acChroma };

/** Quantises a block of DCT coefficients (row-major) to integers in zig-zag order. */
export function quantise(coefficients: ArrayLike<number>, quant: readonly number[]): number[] {
  // std::lround: halves away from zero
  return ZIGZAG.map((n) => {
    const q = Math.fround(coefficients[n]! / quant[n]!);
    return (q < 0 ? -Math.round(-q) : Math.round(q)) || 0;
  });
}

/** Back from zig-zag integers to row-major coefficients. */
export function dequantise(zz: ArrayLike<number>, quant: readonly number[]): Float64Array {
  const out = new Float64Array(64);
  for (let k = 0; k < 64; k++) out[ZIGZAG[k]!] = zz[k]! * quant[ZIGZAG[k]!]!;
  return out;
}

// ---- the image encoder -------------------------------------------------------------------------

export type Sampling = '4:4:4' | '4:2:2' | '4:2:0' | '4:1:1' | '4:4:0';
export const SAMPLINGS: readonly Sampling[] = ['4:4:4', '4:2:2', '4:2:0', '4:1:1', '4:4:0'];

export function lumaFactors(s: Sampling): { h: number; v: number } {
  switch (s) {
    case '4:4:4': return { h: 1, v: 1 };
    case '4:2:2': return { h: 2, v: 1 };
    case '4:2:0': return { h: 2, v: 2 };
    case '4:1:1': return { h: 4, v: 1 };
    case '4:4:0': return { h: 1, v: 2 };
  }
}

export interface Plane {
  width: number;
  height: number;
  samples: Float32Array | Float64Array;
}

export interface RgbImage {
  width: number;
  height: number;
  /** r, g, b per pixel, 0..255. */
  pixels: Uint8ClampedArray | Uint8Array;
}

export interface EncodedComponent {
  /** Plane the blocks were taken from (after padding and subsampling). */
  plane: Plane;
  quant: number[];
  /** Quantised blocks in zig-zag order, row of blocks after row of blocks. */
  blocks: Int32Array[];
  blocksAcross: number;
  blocksDown: number;
  /** Block indices (row * blocksAcross + column) in the order the stream visits them. */
  order: number[];
}

export interface Encoded {
  width: number;
  height: number;
  sampling: Sampling;
  quality: number;
  paddedWidth: number;
  paddedHeight: number;
  components: [EncodedComponent, EncodedComponent, EncodedComponent];
  /** The complete JFIF file. */
  bytes: Uint8Array;
  headerBytes: number;
  entropyBits: number;
  entropyBytes: number;
}

class BitWriter {
  readonly bytes: number[] = [];
  private pending = 0;
  private count = 0;
  bits = 0;
  put(value: number, n: number) {
    this.bits += n;
    this.pending = (this.pending << n) | (value & ((1 << n) - 1));
    this.count += n;
    while (this.count >= 8) {
      this.count -= 8;
      const byte = (this.pending >>> this.count) & 0xff;
      this.bytes.push(byte);
      if (byte === 0xff) this.bytes.push(0);
    }
    this.pending &= (1 << this.count) - 1;
  }
  flush() {
    if (this.count > 0) this.put((1 << (8 - this.count)) - 1, 8 - this.count);
  }
}

function segment(marker: number, payload: number[]): number[] {
  const length = payload.length + 2;
  return [0xff, marker, (length >> 8) & 0xff, length & 0xff, ...payload];
}

function huffmanTable(klass: number, index: number, spec: HuffmanSpec): number[] {
  return [(klass << 4) | index, ...spec.counts, ...spec.symbols];
}

/** RGB to the three padded full-resolution planes (JFIF, BT.601 full range), repeating edge pixels. */
export function colourPlanes(image: RgbImage, paddedWidth: number, paddedHeight: number): [Plane, Plane, Plane] {
  const make = () => ({ width: paddedWidth, height: paddedHeight, samples: new Float32Array(paddedWidth * paddedHeight) });
  const f = Math.fround;
  const y = make();
  const cb = make();
  const cr = make();
  for (let py = 0; py < paddedHeight; py++) {
    const sy = Math.min(py, image.height - 1);
    for (let px = 0; px < paddedWidth; px++) {
      const s = (sy * image.width + Math.min(px, image.width - 1)) * 3;
      const r = image.pixels[s]!;
      const g = image.pixels[s + 1]!;
      const b = image.pixels[s + 2]!;
      const i = py * paddedWidth + px;
      // 32-bit float arithmetic in the same order as the C++ expressions
      y.samples[i] = f(f(f(f(0.299) * r) + f(f(0.587) * g)) + f(f(0.114) * b));
      cb.samples[i] = f(f(f(f(-0.168736) * r) - f(f(0.331264) * g)) + f(0.5 * b)) + 128;
      cr.samples[i] = f(f(f(0.5 * r) - f(f(0.418688) * g)) - f(f(0.081312) * b)) + 128;
    }
  }
  return [y, cb, cr];
}

/** Each chroma sample is the mean of an H x V box. */
export function downsample(full: Plane, h: number, v: number): Plane {
  const width = full.width / h;
  const height = full.height / v;
  const samples = new Float32Array(width * height);
  const scale = Math.fround(1 / (h * v));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let dy = 0; dy < v; dy++) for (let dx = 0; dx < h; dx++) sum = Math.fround(sum + full.samples[(y * v + dy) * full.width + x * h + dx]!);
      samples[y * width + x] = sum * scale;
    }
  return { width, height, samples };
}

/** The 8x8 samples of a plane, level-shifted by -128. */
export function blockSamples(plane: Plane, x0: number, y0: number): Float64Array {
  const out = new Float64Array(64);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) out[y * 8 + x] = Math.fround(plane.samples[(y0 + y) * plane.width + x0 + x]! - 128);
  return out;
}

export function encodeJpeg(image: RgbImage, quality: number, sampling: Sampling): Encoded {
  const { h, v } = lumaFactors(sampling);
  const mcuW = 8 * h;
  const mcuH = 8 * v;
  const across = Math.ceil(image.width / mcuW);
  const down = Math.ceil(image.height / mcuH);
  const paddedWidth = across * mcuW;
  const paddedHeight = down * mcuH;
  const [yFull, cbFull, crFull] = colourPlanes(image, paddedWidth, paddedHeight);
  const planes = [yFull, downsample(cbFull, h, v), downsample(crFull, h, v)] as const;
  const lumaQuant = scaleQuantTable(ANNEX_K_LUMA, quality);
  const chromaQuant = scaleQuantTable(ANNEX_K_CHROMA, quality);
  const quants = [lumaQuant, chromaQuant, chromaQuant] as const;
  const tables = [LUMA_TABLES, CHROMA_TABLES, CHROMA_TABLES] as const;

  const components = planes.map((plane, c) => ({ plane, quant: quants[c]!, blocks: [] as Int32Array[], order: [] as number[], blocksAcross: plane.width / 8, blocksDown: plane.height / 8 })) as unknown as Encoded['components'];
  // Blocks are stored by position; the stream visits them MCU by MCU.
  for (const comp of components) comp.blocks = new Array<Int32Array>(comp.blocksAcross * comp.blocksDown);

  const header: number[] = [0xff, 0xd8];
  header.push(...segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]));
  const dqt: number[] = [];
  quants.slice(0, 2).forEach((table, index) => {
    dqt.push(index);
    for (let k = 0; k < 64; k++) dqt.push(table[ZIGZAG[k]!]!);
  });
  header.push(...segment(0xdb, dqt));
  header.push(
    ...segment(0xc0, [8, image.height >> 8, image.height & 0xff, image.width >> 8, image.width & 0xff, 3, 1, (h << 4) | v, 0, 2, 0x11, 1, 3, 0x11, 1]),
  );
  header.push(...segment(0xc4, [...huffmanTable(0, 0, DC_LUMA), ...huffmanTable(1, 0, AC_LUMA), ...huffmanTable(0, 1, DC_CHROMA), ...huffmanTable(1, 1, AC_CHROMA)]));
  header.push(...segment(0xda, [3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]));

  const writer = new BitWriter();
  const previous = [0, 0, 0];
  const encodeBlock = (c: number, bx: number, by: number) => {
    const comp = components[c]!;
    const coefficients = forwardDct(blockSamples(comp.plane, bx * 8, by * 8));
    const zz = Int32Array.from(quantise(coefficients, comp.quant));
    comp.blocks[by * comp.blocksAcross + bx] = zz;
    comp.order.push(by * comp.blocksAcross + bx);
    for (const s of blockSymbols(zz, previous[c]!, tables[c]!)) {
      writer.put(s.codeBits, s.codeLength);
      if (s.extraLength > 0) writer.put(s.extraBits, s.extraLength);
    }
    previous[c] = zz[0]!;
  };
  for (let my = 0; my < down; my++)
    for (let mx = 0; mx < across; mx++) {
      for (let by = 0; by < v; by++) for (let bx = 0; bx < h; bx++) encodeBlock(0, mx * h + bx, my * v + by);
      encodeBlock(1, mx, my);
      encodeBlock(2, mx, my);
    }
  const entropyBits = writer.bits;
  writer.flush();
  const bytes = new Uint8Array(header.length + writer.bytes.length + 2);
  bytes.set(header, 0);
  bytes.set(writer.bytes, header.length);
  bytes[bytes.length - 2] = 0xff;
  bytes[bytes.length - 1] = 0xd9;
  return { width: image.width, height: image.height, sampling, quality, paddedWidth, paddedHeight, components, bytes, headerBytes: header.length, entropyBits, entropyBytes: writer.bytes.length };
}

// ---- decoding the coefficients back to pixels --------------------------------------------------

export function reconstructPlane(comp: EncodedComponent): Plane {
  const plane: Plane = { width: comp.plane.width, height: comp.plane.height, samples: new Float64Array(comp.plane.width * comp.plane.height) };
  const out = new Float64Array(64);
  for (let by = 0; by < comp.blocksDown; by++)
    for (let bx = 0; bx < comp.blocksAcross; bx++) {
      inverseDct(dequantise(comp.blocks[by * comp.blocksAcross + bx]!, comp.quant), out);
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) plane.samples[(by * 8 + y) * plane.width + bx * 8 + x] = Math.min(255, Math.max(0, Math.round(out[y * 8 + x]! + 128)));
    }
  return plane;
}

/** The decoded image as RGB (chroma samples replicated over their box), cropped to the image size. */
export function decodeToRgb(enc: Encoded): Uint8ClampedArray {
  const [y, cb, cr] = enc.components.map(reconstructPlane) as [Plane, Plane, Plane];
  const { h, v } = lumaFactors(enc.sampling);
  const out = new Uint8ClampedArray(enc.width * enc.height * 4);
  for (let py = 0; py < enc.height; py++)
    for (let px = 0; px < enc.width; px++) {
      const Y = y.samples[py * y.width + px]!;
      const ci = Math.floor(py / v) * cb.width + Math.floor(px / h);
      const Cb = cb.samples[ci]! - 128;
      const Cr = cr.samples[ci]! - 128;
      const o = (py * enc.width + px) * 4;
      out[o] = Math.round(Y + 1.402 * Cr);
      out[o + 1] = Math.round(Y - 0.344136 * Cb - 0.714136 * Cr);
      out[o + 2] = Math.round(Y + 1.772 * Cb);
      out[o + 3] = 255;
    }
  return out;
}

/** Peak signal-to-noise ratio between two RGB(A) buffers of the same size, over the colour channels. */
export function psnr(a: ArrayLike<number>, strideA: number, b: ArrayLike<number>, strideB: number, pixels: number): number {
  let sum = 0;
  for (let i = 0; i < pixels; i++)
    for (let c = 0; c < 3; c++) {
      const d = a[i * strideA + c]! - b[i * strideB + c]!;
      sum += d * d;
    }
  const mse = sum / (pixels * 3);
  return mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse);
}

/** The size of the uncompressed 24-bit BMP of the same picture (header, rows padded to 4 bytes). */
export const bmpSize = (width: number, height: number) => 54 + ((width * 3 + 3) & ~3) * height;
