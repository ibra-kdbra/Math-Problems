Cryptography in C
=================

A small C11 library of classic cryptographic algorithms, written to be read: AES (FIPS-197) with CBC
mode and PKCS#7 padding, AES-CMAC, SHA-256, HMAC-SHA-256, arbitrary-precision integers and RSA with
key generation, RSASSA-PKCS1-v1_5 signatures, RSAES-OAEP encryption and (for teaching) textbook RSA on
decimal strings, plus two demo programs. Every algorithm is checked against the published test vectors,
against Python (hashlib, hmac, integers and, when installed, the `cryptography` package) and against the
`openssl` command-line tool. It is teaching code, not a replacement for an audited library; see
"Security notes" below.

| File | Contents | Standard |
| --- | --- | --- |
| `src/aes.c` | AES block cipher, 128/192/256-bit keys, bitsliced (four blocks per pass), S-box computed in a tower field, no tables | FIPS-197 |
| `src/cbc.c` | CBC mode with PKCS#7 padding | NIST SP 800-38A, RFC 5652 |
| `src/cmac.c` | AES-CMAC, streaming and one-shot, constant-time verification | RFC 4493, SP 800-38B |
| `src/sha256.c` | SHA-256, streaming and one-shot | FIPS 180-4 |
| `src/hmac.c` | HMAC-SHA-256 | RFC 2104, RFC 4231 |
| `src/bigint.c` | unsigned big integers: add, subtract, multiply, Knuth division, gcd, inverse, Montgomery exponentiation (square-and-multiply and constant-time fixed window), Miller-Rabin; also reachable as `bignum.h` | Knuth TAOCP 4.3.1 |
| `src/rsa.c` | key generation (e = 65537), raw RSA with CRT, blinding and a fault check, `rsa_mod_exp`, PKCS#1 v1.5 signatures with SHA-256, PEM export | RFC 8017, FIPS 186-5 |
| `src/sign.c` | `sign()` and `verify()`, the SHA-256 PKCS#1 v1.5 signature functions under short names | RFC 8017, 8.2 |
| `src/oaep.c` | RSAES-OAEP with SHA-256 and MGF1-SHA-256, with a label | RFC 8017, 7.1 |
| `src/textbook.c` | `rsa_encrypt` / `rsa_decrypt`: textbook (unpadded) RSA on decimal strings, with input validation | RSA 1978 |
| `src/util.c`, `src/random.c` | wiping secrets (`secure_wipe`, also as `secure_zero`), constant-time comparison and masks, `/dev/urandom` | |
| `src/aes_cbc.h`, `src/aes_cmac.h`, `src/bignum.h`, `src/secure_zero.h` | the same modules under the names of their algorithms | |
| `demos/` | `aes_client`, `signature_client` | |
| `tests/` | known-answer tests, `crypto_tool`, Python and OpenSSL cross-checks, `bench` | |

The mathematics
---------------

**AES.** Bytes are elements of the field $\mathrm{GF}(2^8) = \mathrm{GF}(2)[x]/(x^8 + x^4 + x^3 + x + 1)$:
addition is XOR and multiplication by $x$ is a shift followed by XOR with `0x1b` when a bit falls out.
The 16-byte state goes through $N_r = 10, 12, 14$ rounds (for 128-, 192-, 256-bit keys) of

* SubBytes: $S(b) = M\,b^{-1} \oplus \texttt{63}$, the multiplicative inverse ($b^{-1} = b^{254}$,
  because the nonzero elements form a group of order 255; $0 \mapsto 0$) followed by an affine map
  $M$ over $\mathrm{GF}(2)$, written as $v \oplus (v \lll 1) \oplus (v \lll 2) \oplus (v \lll 3) \oplus (v \lll 4)$;
* ShiftRows: row $r$ rotated left by $r$ bytes;
* MixColumns: each column, read as a polynomial with coefficients in $\mathrm{GF}(2^8)$, is multiplied by
  $3x^3 + x^2 + x + 2$ modulo $x^4 + 1$ (omitted in the last round);
* AddRoundKey: XOR with a round key from the key expansion (RotWord, SubWord and the round constants
  $x^{i-1}$).

**Bitsliced AES without tables.** The implementation never looks the S-box up. Up to four blocks (64 bytes)
are held as eight 64-bit words, word $k$ containing bit $k$ of every byte, so that one AND or XOR works on
that bit of 64 bytes at once. AddRoundKey is eight XORs, ShiftRows and MixColumns move bits between lanes
with masks and shifts (MixColumns is $2(a_r + a_{r+1}) + a_{r+1} + a_{r+2} + a_{r+3}$ on rotated copies;
InvMixColumns is a pre-multiplication by $5 + 4x^2$ followed by MixColumns, because
$[\texttt{0e}\ \texttt{0b}\ \texttt{0d}\ \texttt{09}] = [\texttt{02}\ \texttt{03}\ \texttt{01}\ \texttt{01}] \cdot [\texttt{05}\ \texttt{00}\ \texttt{04}\ \texttt{00}]$ as circulants), and
SubBytes is computed from its definition in a *tower field*. The field $\mathrm{GF}(2^8)$ is isomorphic to
$\mathrm{GF}(2^4)[Y]/(Y^2 + Y + 8)$ with $\mathrm{GF}(2^4) = \mathrm{GF}(2)[z]/(z^4 + z + 1)$; a byte becomes a pair
$hY + l$ of four-bit numbers by an $8 \times 8$ matrix $M$ over $\mathrm{GF}(2)$, and

$$
(hY + l)^{-1} = \frac{h}{N}\,Y + \frac{h + l}{N}, \qquad N = 8h^2 + hl + l^2 \in \mathrm{GF}(2^4), \qquad N^{-1} = N^{14},
$$

which costs five four-bit multiplications (16 ANDs each). The affine map and the change of basis back are
merged into one matrix. `tests/gen_sbox_tower.py` searches the constants, checks both S-boxes for all 256
inputs and prints the four matrices as C. Since only AND, XOR, shifts and masks on whole words are used, no
memory address and no branch depends on the key or the data; a single block uses a quarter of the lanes.

**CBC and PKCS#7.** $C_0 = IV$, $C_i = E_K(P_i \oplus C_{i-1})$ and $P_i = D_K(C_i) \oplus C_{i-1}$.
The message is padded with $p \in \{1, \dots, 16\}$ bytes of value $p$ to a multiple of 16 bytes,
so an $n$-byte message gives $16(\lfloor n/16 \rfloor + 1)$ bytes of ciphertext.

**CMAC.** With $L = E_K(0^{128})$, the subkeys are $K_1 = L \cdot x$ and $K_2 = L \cdot x^2$ in
$\mathrm{GF}(2^{128})$ modulo $x^{128} + x^7 + x^2 + x + 1$ (shift left, XOR `0x87` into the last byte
when the top bit was set). The last block is XORed with $K_1$ when it is complete, or padded with
`80 00 .. 00` and XORed with $K_2$ otherwise; the tag is the last block of the CBC chain with a zero IV.

**SHA-256.** The message is padded with a 1 bit, zeros and its 64-bit length to a multiple of 512 bits.
Each block is expanded to 64 words, $W_t = \sigma_1(W_{t-2}) + W_{t-7} + \sigma_0(W_{t-15}) + W_{t-16}$,
and mixed into eight 32-bit variables by 64 rounds of
$T_1 = h + \Sigma_1(e) + \mathrm{Ch}(e, f, g) + K_t + W_t$, $T_2 = \Sigma_0(a) + \mathrm{Maj}(a, b, c)$.
The constants $K_t$ are the first 32 bits of the fractional parts of the cube roots of the first 64
primes, the initial hash values those of the square roots of the first 8 primes.

**HMAC.** $\mathrm{HMAC}(K, m) = H\big((K' \oplus \mathrm{opad}) \,\|\, H((K' \oplus \mathrm{ipad}) \,\|\, m)\big)$
with $K'$ the key zero-padded to 64 bytes (hashed first if longer), ipad = `36`, opad = `5c` repeated.

**Big integers.** A number is a vector of 32-bit limbs, $a = \sum_i a_i\, 2^{32 i}$. Division follows
Knuth's Algorithm D: after normalising the divisor so its top bit is set, the quotient digit estimated
from the top two limbs of the remainder is at most 2 too large and is corrected exactly.
Modular exponentiation uses Montgomery multiplication: with $R = 2^{32 n} > m$ ($m$ odd), numbers are
kept as $aR \bmod m$ and $\mathrm{REDC}(T) = T R^{-1} \bmod m$ is computed by adding the multiple of
$m$ that clears the lowest limb, one limb at a time, then dropping that limb. Two exponentiation
loops exist: square-and-multiply for public exponents, and a **fixed-window** method for secret ones.
The latter precomputes $b^0, b^1, \dots, b^{15}$ and then, for every 4-bit window $w$ of the exponent
from the top, computes

$$
r \leftarrow \left(r^{16}\right) \cdot b^{w},
$$

that is four squarings and one multiplication per window, for as many windows as the modulus has bits,
whatever the exponent is. The factor $b^w$ is fetched by reading all 16 table entries and keeping the
one whose index matches under a mask, so neither the operations nor the memory accesses depend on
the exponent. A bit costs $1.25$ multiplications; a Montgomery ladder, the other classic constant-time
method, $(r_0, r_1) \leftarrow (r_0^2, r_0 r_1)$ or $(r_0 r_1, r_1^2)$ with masked swaps, needs $2$.

**RSA.** Key generation picks two random primes $p, q$ of $k/2$ bits (top two bits set, so $n = pq$ has
exactly $k$ bits), checked by trial division and 40 rounds of Miller-Rabin (a composite passes one round
with probability at most $1/4$), with $\gcd(e, p-1) = \gcd(e, q-1) = 1$ for $e = 65537$ and
$|p - q| > 2^{k/2 - 100}$. Then

$$
d = e^{-1} \bmod \lambda(n), \qquad \lambda(n) = \operatorname{lcm}(p - 1, q - 1),
$$

computed with the extended Euclidean algorithm, and $d > 2^{k/2}$ is required (FIPS 186-5). Since
$ed \equiv 1 \pmod{\lambda(n)}$, $(m^e)^d \equiv m \pmod{n}$ for every $m$ (check it modulo $p$ and
modulo $q$ with Fermat's little theorem, then combine with the Chinese remainder theorem).
A PKCS#1 v1.5 signature of a message $M$ with a $k$-byte modulus is $s = \mathrm{EM}^d \bmod n$ where

```
EM = 00 01 FF FF ... FF 00 || DigestInfo(SHA-256) || SHA-256(M)        (k bytes, at least 8 FF)
```

and verification recomputes $s^e \bmod n$ and compares all $k$ bytes with the expected EM instead of
parsing it, which avoids the classic forgeries against lenient parsers.

**CRT, blinding and the fault check.** With the factors known, $c^d \bmod n$ is computed from two
half-size exponentiations (Garner's formula, RFC 8017 5.1.2):

$$
\begin{aligned}
m_1 &= c^{d_p} \bmod p, & m_2 &= c^{d_q} \bmod q, \\
h &= q^{-1}(m_1 - m_2) \bmod p, & m &= m_2 + h\,q,
\end{aligned}
$$

with $d_p = d \bmod (p-1)$ and $d_q = d \bmod (q-1)$, about three times faster than one exponentiation
modulo $n$. The input is first multiplied by $r^e$ for a fresh random $r$ and the result by $r^{-1}$
(**blinding**), so that the secret exponentiation never sees a value an attacker chose. Before a result is
released it is raised to the public exponent and compared with the input: a fault in the CRT computation
would otherwise produce a value $s$ with $s^e \equiv c$ modulo one prime only, and
$\gcd(s^e - c, n)$ is then a prime factor of $n$ (Boneh, DeMillo, Lipton). A failed check returns -1.

**RSAES-OAEP** (RFC 8017, 7.1) encrypts a message $M$ of at most $k - 66$ bytes for a $k$-byte modulus.
With $H$ = SHA-256 (32 bytes), a label $L$ (empty by default) and a fresh random 32-byte seed,

$$
\begin{aligned}
DB &= H(L) \,\|\, 0^{\,k - |M| - 66} \,\|\, \texttt{01} \,\|\, M, \\
\mathit{maskedDB} &= DB \oplus \mathrm{MGF1}(\mathit{seed},\ k - 33), \\
\mathit{maskedSeed} &= \mathit{seed} \oplus \mathrm{MGF1}(\mathit{maskedDB},\ 32), \\
EM &= \texttt{00} \,\|\, \mathit{maskedSeed} \,\|\, \mathit{maskedDB}, \qquad c = EM^e \bmod n,
\end{aligned}
$$

where $\mathrm{MGF1}(s, \ell)$ is the first $\ell$ bytes of $H(s \| \texttt{00000000}) \| H(s \| \texttt{00000001}) \| \dots$.
The random seed makes every encryption different, and since both masks depend on all of the other half
a ciphertext cannot be changed into the encryption of a related message. Decryption inverts these steps
and reports every kind of failure (wrong label, wrong length, value above $n$, bad padding) with the same
result, after checking the padding without branching on secret bytes: differences between failures would
let an attacker decrypt by trial (Manger's attack).

**Textbook RSA** is the bare arithmetic $c = m^e \bmod n$ and $m = c^d \bmod n$ on decimal strings,
`rsa_encrypt` and `rsa_decrypt`. For $p = 61$, $q = 53$, $n = 3233$, $e = 17$, $d = 2753$: $65^{17} \bmod 3233 = 2790$
and $2790^{2753} \bmod 3233 = 65$. It has no padding, so it is deterministic ($E(m)$ is always the same),
malleable ($E(m_1)\,E(m_2) \equiv E(m_1 m_2)$) and, for small $m$ and $e$, reveals $m$ as an ordinary
root: it shows how RSA works and must never protect data. The functions check their input: only decimal
digits (1 to 2500), an odd modulus of at least 3, an exponent of at least 1, and a message below the modulus.

Build and run
-------------

Needs a C11 compiler (gcc or clang) and make on Linux, macOS or a BSD (randomness comes from
`/dev/urandom`).

    make                          # builds ./aes_client and ./signature_client
    ./aes_client                  # AES blocks, AES-128-CBC of a paragraph, CMAC over the ciphertext
    ./aes_client -m "some text" -i 000102030405060708090a0b0c0d0e0f
    ./signature_client            # hashes, a fresh 2048-bit RSA key, signature, OAEP, textbook RSA
    ./signature_client -b 3072 -m "hello" -o keys
    openssl dgst -sha256 -verify keys/public.pem -signature keys/message.sig keys/message.txt
    make bench                    # timings of the primitives, modular exponentiation and RSA

`aes_client` options: `-m MESSAGE`, `-i IVHEX` (a given 16-byte IV for reproducible output; by default
a fresh random one), `-h`. It uses fixed demonstration keys.

`signature_client` options: `-b BITS` (even, 512 to 8192; default 2048), `-m MESSAGE`, `-o DIRECTORY`
(writes `public.pem`, `private.pem` (mode 0600), `message.txt` and `message.sig`), `-p` (also print the
private key: n, d, p, q and the PEM, for the demonstration only; without it the private key is never
printed), `-h`. The steps are: 1 SHA-256 and HMAC, 2 key generation, 3 signature and verification (with
a changed message), 4 RSA-OAEP encryption, decryption, a second run showing a different ciphertext and a
tampered one being rejected, 5 textbook RSA with the key $p = 61$, $q = 53$ (and why it is not
encryption), 6 the private key with `-p`, 7 the files with `-o`.

`make test_mac`, `make test_aes_cbc` and `make test_bignum` (also `bignum_test`) run single test groups.

Using the library
-----------------

```c
#include "src/cmac.h"
#include "src/rsa.h"

uint8_t tag[AES_CMAC_SIZE];
aes_cmac(mac_key, 16, message, length, tag);           /* 0, or -1 for a bad key length */

rsa_private_key key;
rsa_public_key pub;
rsa_private_init(&key);
rsa_public_init(&pub);
rsa_generate(&key, 2048);                              /* e = 65537 */
rsa_public_from_private(&pub, &key);
uint8_t sig[RSA_MAX_BYTES];
int sig_len = rsa_sign_sha256(&key, message, length, sig, sizeof sig);   /* 256 */
int valid = rsa_verify_sha256(&pub, message, length, sig, (size_t)sig_len);  /* 1 */
char *pem = rsa_public_key_pem(&pub);                  /* "-----BEGIN PUBLIC KEY-----\n..." */
free(pem);
rsa_private_free(&key);                                /* wipes d, p, q, ... */
rsa_public_free(&pub);
```

```c
#include "src/oaep.h"
#include "src/sign.h"

/* encryption: RSA-OAEP with SHA-256, up to 190 bytes for a 2048-bit key */
uint8_t cipher[RSA_MAX_BYTES], plain[RSA_MAX_BYTES];
int cipher_len = rsa_oaep_encrypt(&pub, secret, secret_len, label, label_len, cipher, sizeof cipher);
int plain_len = rsa_oaep_decrypt(&key, cipher, (size_t)cipher_len, label, label_len, plain, sizeof plain);
/* plain_len is the message length, or -1 for any kind of failure */

/* the signature functions under their short names */
int n = sign(&key, message, length, sig, sizeof sig);
int ok = verify(&pub, message, length, sig, (size_t)n);

/* textbook RSA on decimal strings: for teaching, see rsa.h */
char *c = NULL, *m = NULL;
if (rsa_encrypt("65", "3233", "17", &c) == 0)           /* c = "2790" */
    rsa_decrypt(c, "3233", "2753", &m);                 /* m = "65" */
free(c);
free(m);
```

Each header documents its functions; all return 0 (or a length) on success and -1 on bad input
(`rsa_encrypt` and `rsa_decrypt` return a negative `RSA_TEXTBOOK_*` code that
`rsa_textbook_error()` turns into a sentence). `rsa_mod_exp(r, base, exp, m)` is the constant-time
modular exponentiation for secret exponents; `aes_encrypt_blocks` and `aes_decrypt_blocks` (aes.h) process any number of independent blocks, four per pass, for modes such as CBC decryption or a counter-mode keystream; `secure_zero()` is `secure_wipe()`; the headers
`aes_cbc.h`, `aes_cmac.h` and `bignum.h` include `cbc.h`, `cmac.h` and `bigint.h`.

Performance
-----------

`make bench` measures CPU time (so other programs on the machine disturb it less). On one core of a
shared build machine, a Montgomery ladder without the CRT against the 4-bit window and the CRT:

| Operation | ladder, no CRT | window, CRT |
| --- | --- | --- |
| `bi_modexp_secret`, 1024-bit modulus and exponent | 3.3 ms | 2.4 ms |
| `bi_modexp_secret`, 2048 bits | 26 ms | 17 ms |
| `bi_modexp_secret`, 3072 bits | 85-89 ms | 63-67 ms |
| `rsa_sign_sha256`, 2048-bit key (blinded, CRT, checked) | 27 ms | 7.5 ms |
| `rsa_verify_sha256` (e = 65537) | 0.15 ms | 0.15 ms |

AES (megabytes per second of 64 KiB messages, one core of the same shared machine; "one block" is the path
of CBC encryption and CMAC, where each block needs the previous one, "four blocks" the batch path of CBC
decryption and of any mode whose blocks are independent):

| Operation | byte-wise S-box (before) | bitsliced (after) |
| --- | --- | --- |
| AES-128 / AES-256 encryption, one block per call | 0.9 / 0.6 | 6.4-6.8 / 4.8-4.9 |
| AES-128 / AES-256 decryption, one block per call | 0.7 / 0.5 | 6.1-6.2 / 4.4-4.5 |
| AES-128 / AES-256 encryption, four blocks per pass | 0.9 / 0.7 | 26-27 / 19 |
| AES-128 / AES-256 decryption, four blocks per pass | 0.8 / 0.5 | 24-25 / 18 |
| AES-128 / AES-256 CBC encryption | 1.0 / 0.7 | 6.6-6.7 / 4.6-5.0 |
| AES-128 / AES-256 CBC decryption | 0.7 / 0.5 | 24 / 16-18 |
| AES-128 / AES-256 CMAC | 1.0 / 0.6 | 6.4-6.7 / 4.7-4.9 |

The byte-wise implementation is kept in `tests/aes_reference.h` and compared with the fast one on random
keys and blocks.

Tests
-----

    make test               # everything under AddressSanitizer and UndefinedBehaviorSanitizer
    make test SANITIZE=0    # the same without sanitizers
    make test CC=clang      # with clang; the sources compile without warnings under gcc and clang

| Test | Checks |
| --- | --- |
| `test_aes` | FIPS-197 C.1-C.3, last round keys of appendix A, SP 800-38A F.1 (ECB, all key sizes), in-place use, invalid key lengths; 450 random keys and thousands of random blocks, batches of 0 to 9 blocks and all 256 byte values in every position against the byte-wise reference in both directions |
| `test_cbc` | SP 800-38A F.2 (CBC, all key sizes), messages of 0 to 336 bytes against CBC over the reference cipher (also in place), round trips for every length 0-100 in exactly sized heap buffers, valid and invalid padding, bad lengths |
| `test_cmac` | RFC 4493 examples 1-4, SP 800-38B AES-192/256 examples, streaming in every split, truncated and tampered tags |
| `test_sha256` | FIPS 180-4 examples (empty, "abc", 448 and 896 bits, one million 'a'), lengths around the padding boundary, uneven streaming |
| `test_hmac` | RFC 4231 test cases 1-7, streaming, truncated and tampered tags |
| `test_bigint` | known values, 20000 random identities with limbs biased to 0, 1, 2^31, 2^32-1, Montgomery exponentiation against plain square-and-multiply, Fermat for 2^521-1, inverses, primes and Carmichael numbers, conversions |
| `test_rsa` | signatures byte-identical to `openssl dgst -sha256 -sign` for a fixed 2048-bit key (with and without the CRT parameters), `sign()` and `verify()`, verification failures, raw RSA against Python's `pow()`, fixed points 0, 1 and n-1, a corrupted CRT parameter refused, PEM export identical to OpenSSL's, generated 512- and 1024-bit keys |
| `test_oaep` | MGF1-SHA-256, ciphertexts made by OpenSSL decrypt here (empty message, short, with a label), encryption with a given seed equals a Python implementation of RFC 8017, round trips for every length 0-190, wrong label or length, every kind of damaged padding, one flipped bit never decrypts, keys too small for OAEP |
| `test_textbook` | 65^17 mod 3233 = 2790 and back, every 7th message below 3233, all validation errors (non-digits, signs, spaces, even or tiny modulus, zero exponent, message not below the modulus, NULL arguments, length limit), 2048-bit numbers against `rsa_public_raw` |
| `aes_client` | the demo's own checks |
| `tests/crosscheck.py` | 27000 big-integer results against Python integers, SHA-256/HMAC against hashlib/hmac, keys, signatures (also through the CRT path), OAEP encryption and decryption and textbook RSA against an RFC 8017 implementation in Python, and (with `pip install -r tests/requirements.txt`) AES-CBC, CMAC, RSA signatures and OAEP in both directions against the `cryptography` package; skipped without python3 |
| `tests/openssl_interop.sh` | SHA-256, HMAC, CMAC and AES-CBC against `openssl` on files of 0-65537 bytes; a key from `signature_client` passes `openssl rsa -check`, its signature verifies, OpenSSL signing with the exported key gives the same bytes, and RSA-OAEP ciphertexts are decrypted in both directions with `openssl pkeyutl` (SHA-256, with and without a label); skipped without openssl |
| `tests/bench.c` | `make bench`, not part of `make test` |
| `tests/aes_reference.h`, `tests/gen_sbox_tower.py` | the byte-wise AES used as the test reference; the script that derives and checks the tower-field S-box |

Security notes
--------------

What is done with side channels in mind:

* **AES** has no table lookups and no data-dependent branches: the state is bitsliced and SubBytes
  is computed in a tower field with ANDs and XORs on whole words, so neither memory addresses nor branches
  depend on the key or the data (the key schedule uses the same S-box code). The CMAC subkey doubling and
  the PKCS#7 check are branch-free too. It has not been verified at the machine-code level: a compiler
  may still introduce secret-dependent behaviour.
* **RSA private-key exponentiation** (`bi_modexp_secret`, also `rsa_mod_exp`): the number of windows
  depends only on the size of the modulus, every window does four squarings and one multiplication with
  fixed loop counts, the table entry is selected by reading all sixteen under masks, and the final
  subtraction of each Montgomery product is selected with a mask. The private operation is **blinded**
  with a fresh random factor, uses the **CRT** when p and q are present, and **checks its result** with
  the public exponent before releasing it (a fault cannot leak a factor of n).
* **OAEP decryption** checks the leading byte, the label hash and the zero run with the `ct_mask_*`
  helpers, scans the whole block without leaving early, and returns the same -1 for every failure.
  Only the length of a valid message shows in the running time.
* **Comparisons** of MACs and decoded signatures use `ct_equal`, which looks at every byte.
* **Secrets are wiped** (`secure_wipe`) before memory is released: round keys, CMAC subkeys, HMAC pads,
  hash states, big-integer limbs (also when a number grows into a new buffer), OAEP blocks and seeds,
  and private-key PEM text.

What is not:

* **Key generation** is not constant time: trial division and Miller-Rabin stop early on composites, and
  the gcd, inverse and division on $p$, $q$ and $\lambda(n)$ take time that depends on their values.
* The rest of the big-integer arithmetic (division for the reductions, the inverse in the blinding step)
  takes time that depends on its operands. Blinding keeps the secret-dependent operations away from
  attacker-chosen values, but this is not a constant-time implementation of RSA.
* **CBC without a MAC** is malleable, and a decryption failure tells the caller that the padding was
  invalid; revealing that for unauthenticated ciphertext creates a padding oracle. Use encrypt-then-MAC
  (as `aes_client` does) or an authenticated mode such as AES-GCM, and a fresh random IV per message.
* **Raw RSA** (`rsa_public_raw`, `rsa_private_raw`) and **textbook RSA** (`rsa_encrypt`, `rsa_decrypt`)
  are the bare permutation $m \mapsto m^e \bmod n$: deterministic and malleable. Encrypt data with
  `rsa_oaep_encrypt`, and note that a 512-bit key (64 bytes) is too small for OAEP with SHA-256 (it needs
  at least 66).
* Copies of secrets can remain in registers, on the stack of callees and in buffers the caller owns.
  Running out of memory aborts the program.
