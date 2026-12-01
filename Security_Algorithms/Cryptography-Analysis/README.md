# Cryptography Performance Analysis

Benchmarks that compare classical public-key cryptography (RSA and ECDSA from OpenSSL 3) with
post-quantum key encapsulation mechanisms (KEMs) and signature schemes from
[liboqs](https://github.com/open-quantum-safe/liboqs). Every program runs the same protocol, checks the
results of every operation, and writes median and 95th-percentile times plus key and ciphertext or
signature sizes to a CSV file.

## Algorithms

| Program | Family | Variants (NIST security category) | Library |
| --- | --- | --- | --- |
| `RSA_analysis` | RSA-OAEP encryption (SHA-256) | RSA-2048, RSA-3072 (~1), RSA-4096 | OpenSSL |
| `ECC_analysis` | ECDSA signatures | P-224 + SHA-224, P-256 + SHA-256 (~1), P-384 + SHA-384 (~3), P-521 + SHA-512 (~5) | OpenSSL |
| `Kyber_analysis` | KEM (module lattices) | ML-KEM-512 (1), ML-KEM-768 (3), ML-KEM-1024 (5) (FIPS 203); round-3 Kyber512/768/1024 | liboqs |
| `NTRU_Prime_analysis` | KEM (NTRU lattices) | sntrup761, Streamlined NTRU Prime (2) | liboqs |
| `FrodoKEM_analysis` | KEM (plain LWE) | FrodoKEM-640/976/1344 (1/3/5), AES and SHAKE variants | liboqs |
| `BIKE_analysis` | KEM (QC-MDPC codes) | BIKE-L1/L3/L5 (1/3/5) | liboqs |
| `Falcon_analysis` | signatures (NTRU lattices) | Falcon-512 (1), Falcon-1024 (5) | liboqs |
| `CRYSTALS_Dilithium_analysis` | signatures (module lattices) | ML-DSA-44 (2), ML-DSA-65 (3), ML-DSA-87 (5) (FIPS 204) | liboqs |

The "~" categories for RSA and ECDSA are the usual classical-strength equivalents (RSA-3072 and P-256 are
about as hard to break classically as AES-128); both are broken by a large quantum computer.
liboqs 0.16.0 no longer ships the round-3 Dilithium parameter sets, so `CRYSTALS_Dilithium_analysis`
measures their standardised successor ML-DSA (it adds Dilithium2/3/5 when built against an older liboqs
that still has them). Algorithms that the linked liboqs build does not enable are skipped with a note.

## Requirements

- a C11 compiler (gcc or clang) and CMake 3.16 or newer;
- OpenSSL 3.0 or newer with development headers (`sudo apt install libssl-dev`);
- for the post-quantum programs, liboqs; the results here were measured with **liboqs 0.16.0**.
  Without liboqs only `RSA_analysis` and `ECC_analysis` are built.

Building liboqs 0.16.0 (the default configuration enables every algorithm used here; BIKE needs a 64-bit
platform other than Windows):

```bash
git clone --branch 0.16.0 --depth 1 https://github.com/open-quantum-safe/liboqs.git
cmake -S liboqs -B liboqs/build -DCMAKE_BUILD_TYPE=Release -DOQS_BUILD_ONLY_LIB=ON \
      -DCMAKE_INSTALL_PREFIX="$HOME/.local/liboqs"
cmake --build liboqs/build -j && cmake --install liboqs/build
```

## Build

From this directory:

```bash
cmake -S . -B build -DCMAKE_PREFIX_PATH="$HOME/.local/liboqs"   # omit the prefix to skip liboqs
cmake --build build
```

## Run

Each program writes its CSV to the current directory unless `-o` says otherwise:

```bash
./build/Kyber_analysis                   # writes ./Kyber.csv
./build/RSA_analysis -n 20 -o /tmp/rsa.csv
```

| Option | Meaning |
| --- | --- |
| `-n N` | measured repetitions per algorithm (default 100) |
| `-w N` | unmeasured warm-up repetitions before them (default 5) |
| `-o FILE` | CSV output file (default `<Program>.csv`, e.g. `ECC.csv`, in the current directory) |
| `--inject-fault` | corrupt one checked value, so the run must fail; used by the tests |

The exit status is 0 when every check passed, 1 when a correctness check failed and 2 for a usage or
output error. A full run of all eight programs with the defaults takes a few minutes, most of it RSA key
generation.

## Output

One row per algorithm, operation and message size:

| Column | Meaning |
| --- | --- |
| `family`, `algorithm` | e.g. `KEM`, `ML-KEM-768` |
| `operation` | `keygen`; `encaps`, `decaps`, `dem_encrypt`, `dem_decrypt` (KEMs); `encrypt`, `decrypt` (RSA); `sign`, `verify` (signatures) |
| `message_bytes` | 32, 230 or 766 for operations on a message, 0 otherwise |
| `iterations` | number of measured repetitions |
| `median_us`, `p95_us`, `mean_us`, `min_us` | wall-clock time of one operation in microseconds |
| `public_key_bytes`, `secret_key_bytes` | raw key sizes for liboqs; DER sizes (SubjectPublicKeyInfo, traditional private key) for OpenSSL |
| `ciphertext_or_signature_bytes` | KEM or RSA ciphertext length, or the maximum signature length |
| `library` | implementation and version, e.g. `liboqs 0.16.0` or `OpenSSL 3.0.13 30 Jan 2024` |

## Methodology

- **Same protocol everywhere.** Each program runs 5 warm-up repetitions and then 100 measured ones of the
  whole sequence of operations for every variant (a fresh key pair each time). Every operation is timed on
  its own with `clock_gettime(CLOCK_MONOTONIC)`; the CSV reports median, nearest-rank 95th percentile, mean
  and minimum. The median is the number to compare; p95 shows the spread.
- **Messages.** Signatures and encryptions use three messages of 32, 230 and 766 bytes, processed in full.
  RSA-OAEP can only encrypt up to k - 66 bytes for a k-byte modulus, so longer messages are skipped for
  smaller keys (the program says so); this limit is the reason hybrid KEM + DEM encryption exists.
- **KEM + DEM.** After encapsulation and decapsulation, the shared secret goes through HKDF-SHA256 to an
  AES-256-GCM key; each message is encrypted under a random 96-bit nonce and the 128-bit tag is checked on
  decryption (`dem_encrypt`/`dem_decrypt`, timed separately from `encaps`/`decaps`).
- **Correctness checks on every repetition.** Shared secrets must agree, decryption must return the whole
  message, signatures must verify, and a ciphertext, message or signature with one modified byte must be
  rejected. A failed check stops that algorithm and makes the program exit with status 1.
- **Memory.** The programs report key, ciphertext and signature sizes, which are what an application
  stores and sends. They do not report process memory: the resident set size of the process only grows
  during a run and mostly measures the program and libraries, not the algorithm.
- **Caveats.** Times are for one core of one machine with whatever else was running; compare variants
  measured in the same run. liboqs selects optimised (e.g. AVX2) code at run time where the CPU supports it.

## Tests

```bash
ctest --test-dir build
```

For every program: a smoke run (two repetitions, from a directory other than the build directory, default
output path), a run with `-o`, and a run with `--inject-fault` that must fail, which shows the checks are
live.

## Results

`results/` holds the CSV files of the last full run and `results/environment.txt` the machine, compiler
and library versions it ran with. [`PerformanceAnalysis.md`](PerformanceAnalysis.md) summarises them in
tables and `Time_Metrics_Comparison_KEM_RSA.png` plots key generation and encryption or encapsulation
times of the KEMs against RSA. Both are generated from the CSV files:

```bash
python3 summarize_results.py    # needs matplotlib for the chart
```

## Licence

MIT, see [`LICENSE`](LICENSE).
