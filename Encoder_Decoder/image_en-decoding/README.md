# JPEG Encoder and Decoder

A JPEG codec written from scratch in C++17, with no dependencies:

- **`bin/decoder`** reads Huffman-coded JPEG files with 8-bit samples (baseline `SOF0`,
  extended sequential `SOF1` and progressive `SOF2`), greyscale or colour, with any chroma
  subsampling and with or without restart markers. It writes an uncompressed 24-bit BMP.
- **`bin/encoder`** reads an uncompressed 24-bit BMP and writes a baseline JFIF file. You choose
  the quality (1-100) and the chroma subsampling.

The code follows the standard (ITU-T T.81) stage by stage. Each formula appears as a comment
next to the code that computes it, so the source can be read alongside this page.

## Build

```sh
make                 # bin/decoder and bin/encoder; g++ 13 or clang++ 18, C++17, no libraries
make CXX=clang++     # any C++17 compiler works
make sanitize        # bin/asan/{decoder,encoder,fuzz_codec}, built with ASan + UBSan
make clean
```

The build has no warnings under `-Wall -Wextra -Wpedantic -Wshadow` with both compilers.

## Usage

```sh
bin/decoder photo.jpg                        # writes photo.bmp
bin/decoder photo.jpg decoded.bmp
bin/encoder picture.bmp                      # writes picture.jpg (quality 90, 4:2:0)
bin/encoder picture.bmp out.jpg --quality 75 --444
bin/encoder picture.bmp out.jpg -q 50 --sampling 4:2:2
make demo                                    # round trip of a generated test pattern, in bin/demo/
```

When you leave out the output name, the input's extension is replaced (`.jpg` becomes `.bmp`
and the reverse). On success each program prints one line, for example:

```text
photo.jpg: 93x67 progressive 4:2:0, 10 scans, restart interval 2 -> photo.bmp
picture.bmp: 320x240 -> out.jpg (quality 75, 4:4:4, 10505 bytes)
```

| Encoder option           | Meaning                                                                             | Default |
|--------------------------|-------------------------------------------------------------------------------------|---------|
| `-q N`, `--quality N`    | 1-100. Scales the Annex K quantisation tables the way libjpeg does (see below)      | 90      |
| `--444`                  | Keep chroma at full resolution (same as `--sampling 4:4:4`)                         | off     |
| `--sampling S`           | Chroma subsampling: `4:2:0`, `4:2:2`, `4:4:4`, `4:1:1` or `4:4:0`                   | `4:2:0` |

Options can also be written `--quality=75` and `--sampling=4:4:4`.

**Exit status** (both programs): `0` success; `1` the input could not be read, is malformed or
truncated, or uses an unsupported feature, or the output could not be written (a one-line
reason goes to stderr and no output file is created); `2` bad command line.

**What is accepted:**

- *Decoder:* Huffman coding with 8-bit precision and 1 or 3 components; sampling factors 1-4;
  8- and 16-bit quantisation tables; up to four Huffman tables per class; restart intervals;
  any number of APPn/COM segments. Three-component files are YCbCr unless an Adobe APP14
  marker says otherwise (transform 0 means RGB). The decoder refuses, with an explanatory
  message, 12-bit samples, lossless (`SOF3`), hierarchical (`SOF5-7`), arithmetic-coded
  (`SOF9-15`), 4-component CMYK/YCCK, height deferred to a `DNL` marker, and images over 2^27
  pixels (about 134 megapixels; adjustable through `DecodeOptions::max_pixels`).
- *Encoder:* 24-bit uncompressed (`BI_RGB`) BMPs with any common header: the 12-byte OS/2 core
  header, the 40-byte `BITMAPINFOHEADER` written by Pillow, GIMP and Paint, the V4/V5 headers
  (108/124 bytes) that ImageMagick writes, and the 52/56/64-byte variants. Rows may be stored
  bottom-up (positive height) or top-down (negative height). Paletted, 16/32-bit and
  RLE-compressed BMPs are refused with a message. The output is always 3-component baseline
  JFIF.

## The mathematics

### 1. Colour space (JFIF)

The eye resolves fine detail in brightness much better than in colour, so the encoder separates
the two. It uses the BT.601 luma and colour-difference signals over the full 0-255 range:

$$
\begin{aligned}
Y   &= 0.299\,R + 0.587\,G + 0.114\,B\\
C_b &= -0.168736\,R - 0.331264\,G + 0.5\,B + 128\\
C_r &= 0.5\,R - 0.418688\,G - 0.081312\,B + 128
\end{aligned}
\qquad
\begin{aligned}
R &= Y + 1.402\,(C_r-128)\\
G &= Y - 0.344136\,(C_b-128) - 0.714136\,(C_r-128)\\
B &= Y + 1.772\,(C_b-128)
\end{aligned}
$$

### 2. Sampling factors, MCUs and chroma resampling

Each component $i$ has sampling factors $H_i, V_i \in \{1,\dots,4\}$. For an $X \times Y$ image
it holds $\lceil X H_i / H_{\max} \rceil \times \lceil Y V_i / V_{\max} \rceil$ samples. In an
interleaved scan the *minimum coded unit* (MCU) holds $H_i \times V_i$ blocks of 8×8 from every
component and covers $8H_{\max} \times 8V_{\max}$ pixels.

| Name  | Luma $H\times V$ | One chroma sample covers |
|-------|------------------|--------------------------|
| 4:4:4 | 1×1              | 1×1 pixels               |
| 4:2:2 | 2×1              | 2×1                      |
| 4:2:0 | 2×2              | 2×2                      |
| 4:1:1 | 4×1              | 4×1                      |
| 4:4:0 | 1×2              | 1×2                      |

- **Encoder.** The image is first padded to whole MCUs by repeating its last column and last
  row. Padding with black instead would create a hard edge, which costs bits and rings back
  into the visible pixels. Each chroma sample is then the mean of its $H \times V$ box, which
  places it at the centre of the box, where JFIF says it belongs.
- **Decoder.** Output pixel $i$ (centre $i+\tfrac12$) lies at chroma coordinate
  $p = (i+\tfrac12)\,H_c/H_{\max} - \tfrac12$. For ratios of 1 or 2 per axis (4:2:0, 4:2:2,
  4:4:0) the decoder interpolates linearly between the two nearest chroma samples. For 2:1 this
  gives the weights $\tfrac34, \tfrac14$ (the "triangle" filter). For larger ratios (4:1:1) it
  replicates samples. This follows libjpeg, whose output every viewer shows; the standard
  itself leaves upsampling open.

### 3. Level shift and the 8×8 DCT

Samples are shifted to $[-128, 127]$, and each 8×8 block $f(y,x)$ is transformed with the 2-D
DCT-II of T.81 A.3.3:

$$
F(v,u) = \tfrac14\,C(u)\,C(v)\sum_{y=0}^{7}\sum_{x=0}^{7} f(y,x)
\cos\frac{(2x+1)u\pi}{16}\cos\frac{(2y+1)v\pi}{16},\qquad
C(0)=\tfrac{1}{\sqrt2},\; C(k>0)=1 .
$$

With the matrix $B_{kn} = \tfrac{C(k)}{2}\cos\frac{(2n+1)k\pi}{16}$, which is orthonormal
($B^{-1}=B^{\mathsf T}$), this factorises as $F = B f B^{\mathsf T}$, and the inverse is
$f = B^{\mathsf T} F B$. `src/dct.cpp` applies the 1-D transform to rows and then to columns:
$2\cdot 8\cdot 64$ multiply-adds per block. $F(0,0)$ is 8 times the block mean, so a block whose
AC coefficients are all zero decodes to the constant $F(0,0)/8$.

### 4. Quantisation and the quality setting

$F_q(v,u) = \operatorname{round}\!\big(F(v,u)/Q(v,u)\big)$ is the only lossy step. Decoding
multiplies back: $F' = F_q\,Q$. The encoder scales the example tables of T.81 Annex K (K.1 for
luma, K.2 for chroma) with the convention of the Independent JPEG Group's libjpeg, which Pillow,
GIMP and most other tools share:

$$
s = \begin{cases} 5000/q & q < 50\\ 200 - 2q & q \ge 50 \end{cases},\qquad
Q' = \operatorname{clamp}\!\left(\left\lfloor \frac{Q\,s + 50}{100} \right\rfloor,\ 1,\ 255\right).
$$

Quality 50 gives the Annex K tables exactly, and quality 100 gives all ones.

### 5. Entropy coding

Coefficients are read in **zig-zag** order, which runs along the 15 anti-diagonals
$x + y = d$ and alternates direction, so low frequencies come first and the zeros cluster at
the end.

- **DC** is coded as the difference from the previous block's DC value in the same component.
- A value $v$ is sent as a **magnitude category** $s = \lceil \log_2(|v|+1) \rceil$ followed
  by $s$ extra bits: $v$ itself if $v>0$, otherwise $v + 2^s - 1$. A leading 0 bit therefore
  marks a negative value.
- **AC** coefficients become symbols `RRRRSSSS`: a run of $R \le 15$ zeros, then a value of
  category $S$. `0xF0` (ZRL) stands for 16 zeros, and `0x00` (EOB) means the rest of the block
  is zero.
- **Huffman codes** are canonical (T.81 Annex C). A DHT segment stores only how many codes
  have each length 1-16. Codes are numbered consecutively within a length, and the number is
  doubled when moving to the next length. A code of length $L$ is valid if it is
  $\le$ `max_code[L]`. The decoder looks up the first 9 bits in a table (most codes are that
  short) and falls back to the per-length test for longer ones. Tables that assign more codes
  than fit, or that use the all-ones code, are rejected.
- **Byte stuffing.** A `0xFF` byte in the entropy-coded data is followed by `0x00`, so data
  can never look like a marker. Restart markers `RST0`-`RST7` start fresh byte-aligned
  intervals with the DC predictors reset.

The encoder uses the "typical" Huffman tables of Annex K.3. They are the same tables libjpeg
uses when not optimising.

### 6. Progressive JPEG

A progressive file sends the same quantised coefficients in several scans, so that a viewer
can show a coarse image early:

- **Spectral selection** puts the zig-zag band $S_s..S_e$ in one scan. DC ($S_s = S_e = 0$)
  may interleave components; AC bands carry one component each.
- **Successive approximation** first sends coefficients shifted right by $A_l$ bits. A
  *refinement* scan then adds one more bit plane ($A_h = A_l + 1$).
  - DC refinement: one raw bit per block.
  - AC first scans: they code `EOBn`, a run of $2^n + \text{(n extra bits)}$ blocks whose band
    is all zero, which is what makes high-frequency scans small.
  - AC refinement: each coefficient that is already non-zero gets a correction bit that adds
    $2^{A_l}$ to its magnitude. Symbols describe only the coefficients that become non-zero in
    this bit plane: skip $R$ still-zero coefficients, then place $\pm 2^{A_l}$.

The decoder keeps every coefficient of the image in memory and runs dequantisation, the IDCT,
upsampling and colour conversion once, at EOI. Sequential files use the same path.

### 7. Robustness

Every read is bounds-checked. Every count, index and length taken from the file is validated
before use. Every shift has an in-range exponent and a non-negative operand. Coefficient
arithmetic that a hostile file could push out of range is done in 32 bits and clamped to 16.
Floating-point values are clamped before conversion to integers. When the entropy-coded data
ends early (at a marker or at the end of the file), the bit reader supplies padding bits but
counts them. Using even one of them reports the file as truncated, so a cut file never decodes
to a silently grey image. A missing EOI is an error too. Every problem raises `CodecError`,
which the programs turn into exit status 1.

## Tests

```sh
python3 -m pip install -r requirements.txt   # Pillow 13.0.0, pytest 9.2.0 (Python 3.12/3.13)
make test
```

`make test` builds the release and the ASan + UBSan binaries and then runs `pytest tests`: 221
tests in about 15 s. With a virtual environment:
`python3 -m venv .venv && .venv/bin/pip install -r requirements.txt && make test PYTHON=.venv/bin/python`.
Pillow (libjpeg-turbo) is the reference codec throughout. All test images are generated with
fixed seeds.

| Property | Required | Measured |
|---|---|---|
| **Decoder vs Pillow's decoding of the same file**: baseline at q 10-100 for 4:4:4, 4:2:2 and 4:2:0; progressive; restart intervals in MCUs and in rows; optimised Huffman tables; greyscale; random noise; sizes 1×1, 2×3, 3×3, 4×4, 5×2, 8×8, 16×16, 17×9, 33×65; 16-bit DQT/SOF1; Adobe RGB; 4:1:1 and 4:4:0 (written by our encoder) | PSNR ≥ 40 dB | 53.6-70.1 dB, median 57.4 dB |
| **Encoder, quality vs source**: 160×120 synthetic image decoded by Pillow; q90 4:2:0 / q90 4:4:4 / q50 4:2:0 / q50 4:4:4 | ≥ 27.5 / 35.0 / 24.2 / 28.4 dB | 27.91 / 35.38 / 24.64 / 28.84 dB |
| **Encoder vs Pillow's encoder** at the same quality and subsampling | ≥ Pillow − 0.25 dB, size within ±5 % | within ±0.06 dB, size 0.99-1.03× |
| Quantisation tables at q = 1, 10, 25, 50, 75, 90, 100 | identical to libjpeg's | identical |
| Huffman tables | identical to Annex K / libjpeg | identical |
| BMP headers 12/40/108/124 bytes, bottom-up and top-down, and ImageMagick output | byte-identical JPEG | identical |
| Flat colour, odd sizes, q50: partial MCUs padded by edge replication | max error ≤ 3 levels | passes |
| Malformed BMPs (paletted, 32-bit, RLE, truncated, bad header) | exit 1 with message | passes |
| 40 kinds of structural corruption (bad table indices, over-full Huffman tables, missing tables, wrong RST markers, bad successive approximation, markers inside a scan...) | exit 1, specific message, no sanitizer report | passes |
| Truncation: cut before every marker and at ~25 offsets per file (CLI), and **every** prefix of every seed (in-process) | rejected | all rejected |
| Mutation fuzzing (ASan + UBSan, in-process): 20 000 mutated JPEGs and 5 000 mutated BMPs | no sanitizer report, only `CodecError` | clean |
| Sanitizer build vs optimised build | byte-identical output | identical |

The 4:2:2 files are the lowest at about 54 dB. libjpeg rounds the halfway cases of its 2:1
interpolation alternately down and up; this decoder always rounds them up. The rest of the gap
to bit-exactness is rounding in libjpeg's integer IDCT.

To fuzz for longer, generate some seeds and run the harness directly:
`bin/asan/fuzz_codec --iterations 1000000 --seed 7 seeds/*.jpg`. The mutation sequence depends
only on `--seed`, and `--save-case FILE` keeps the case currently being decoded.

## Source layout

| File | Contents |
|---|---|
| `src/jpeg_decode.{hpp,cpp}` | Marker parser, Huffman decoder, sequential and progressive coefficient decoding, reconstruction |
| `src/jpeg_encode.{hpp,cpp}` | Baseline encoder |
| `src/dct.{hpp,cpp}` | Forward and inverse 8×8 DCT |
| `src/jpeg_tables.{hpp,cpp}` | Zig-zag order, Annex K quantisation and Huffman tables, quality scaling |
| `src/bmp.{hpp,cpp}` | 24-bit BMP reader and writer |
| `src/main_decoder.cpp`, `src/main_encoder.cpp` | Command-line programs |
| `tests/` | pytest suite (`test_decoder.py`, `test_encoder.py`, `test_robustness.py`) and the fuzz harness `fuzz_codec.cpp` |

## References

- ITU-T Recommendation T.81 / ISO/IEC 10918-1 (1992), *Digital compression and coding of
  continuous-tone still images - Requirements and guidelines*. Annex A (DCT, zig-zag), B (syntax),
  C (Huffman tables), F (sequential coding), G (progressive coding), K (example tables).
- ITU-T Recommendation T.871 / ISO/IEC 10918-5 (2011), *JPEG File Interchange Format (JFIF)*;
  E. Hamilton, *JPEG File Interchange Format, Version 1.02*, C-Cube Microsystems, 1992.
- Adobe Technical Note #5116, *Supporting the DCT Filters in PostScript Level 2* (1992), which
  defines the APP14 "Adobe" marker.
- W. B. Pennebaker and J. L. Mitchell, *JPEG Still Image Data Compression Standard*,
  Van Nostrand Reinhold, 1993.
- G. K. Wallace, "The JPEG still picture compression standard", *Communications of the ACM*
  34(4), 30-44, 1991.
- N. Ahmed, T. Natarajan and K. R. Rao, "Discrete Cosine Transform", *IEEE Transactions on
  Computers* C-23(1), 90-93, 1974.
- Microsoft, *BITMAPINFOHEADER*, *BITMAPV4HEADER* and *BITMAPV5HEADER* structures (Win32 GDI
  documentation).
- The video series [*Everything You Need to Know About JPEG*](https://www.youtube.com/playlist?list=PLpsTn9TA_Q8VMDyOPrDKmSJYt1DLgDZU4)
  is a good companion to this page.

## History

Earlier versions of this folder held code adapted from <https://github.com/dannye/jed>, which
has no licence. This implementation was written from scratch (see
[issue #12](https://github.com/ibra-kdbra/Math-Problems/issues/12)). It is released under the
repository's MIT licence.
