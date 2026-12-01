Cryptography in C
=================

A small C11 library of classic cryptographic algorithms, written to be read: AES (FIPS-197) with CBC
mode and PKCS#7 padding, AES-CMAC, SHA-256, HMAC-SHA-256, arbitrary-precision integers and RSA with
key generation and RSASSA-PKCS1-v1_5 signatures, plus two demo programs. Every algorithm is checked
against the published test vectors, against Python (hashlib, hmac, integers and, when installed, the
`cryptography` package) and against the `openssl` command-line tool. It is teaching code, not a
replacement for an audited library; see "Security notes" below.

| File | Contents | Standard |
| --- | --- | --- |
| `src/aes.c` | AES block cipher, 128/192/256-bit keys, S-box computed in GF(2^8) | FIPS-197 |
| `src/cbc.c` | CBC mode with PKCS#7 padding | NIST SP 800-38A, RFC 5652 |
| `src/cmac.c` | AES-CMAC, streaming and one-shot, constant-time verification | RFC 4493, SP 800-38B |
| `src/sha256.c` | SHA-256, streaming and one-shot | FIPS 180-4 |
| `src/hmac.c` | HMAC-SHA-256 | RFC 2104, RFC 4231 |
| `src/bigint.c` | unsigned big integers: add, subtract, multiply, Knuth division, gcd, inverse, Montgomery exponentiation, Miller-Rabin | Knuth TAOCP 4.3.1 |
| `src/rsa.c` | key generation (e = 65537), raw RSA, PKCS#1 v1.5 signatures with SHA-256, PEM export | RFC 8017, FIPS 186-5 |
| `src/util.c`, `src/random.c` | wiping secrets, constant-time comparison, `/dev/urandom` | |
| `demos/` | `aes_client`, `signature_client` | |
| `tests/` | known-answer tests, `crypto_tool`, Python and OpenSSL cross-checks | |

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

This implementation computes $b^{254}$ with a fixed chain of 11 field multiplications instead of
looking the S-box up in a table, so no memory address depends on the key or the data.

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
loops exist: square-and-multiply for public exponents, and the **Montgomery ladder** for secret ones,
which keeps $r_1 = r_0 \cdot b$ and for every bit does exactly one multiplication and one squaring,

$$
(r_0, r_1) \leftarrow \begin{cases} (r_0^2,\ r_0 r_1) & \text{bit} = 0 \\ (r_0 r_1,\ r_1^2) & \text{bit} = 1 \end{cases}
$$

with the two cases turned into one by a masked conditional swap.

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

Build and run
-------------

Needs a C11 compiler (gcc or clang) and make on Linux, macOS or a BSD (randomness comes from
`/dev/urandom`).

    make                          # builds ./aes_client and ./signature_client
    ./aes_client                  # AES blocks, AES-128-CBC of a paragraph, CMAC over the ciphertext
    ./aes_client -m "some text"   # the same for your own message
    ./signature_client            # SHA-256, HMAC, a fresh 2048-bit RSA key (a second or two), a signature
    ./signature_client -b 3072 -m "hello" -o keys
    openssl dgst -sha256 -verify keys/public.pem -signature keys/message.sig keys/message.txt

`signature_client` options: `-b BITS` (even, 512 to 8192; default 2048), `-m MESSAGE`, `-o DIRECTORY`
(writes `public.pem`, `private.pem` (mode 0600), `message.txt` and `message.sig`). The private key is
never printed. `aes_client` uses fixed demonstration keys and a fresh random IV on every run.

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

Each header documents its functions; all return 0 (or a length) on success and -1 on bad input.

Tests
-----

    make test               # everything under AddressSanitizer and UndefinedBehaviorSanitizer
    make test SANITIZE=0    # the same without sanitizers

| Test | Checks |
| --- | --- |
| `test_aes` | FIPS-197 C.1-C.3, last round keys of appendix A, SP 800-38A F.1 (ECB, all key sizes), in-place use, invalid key lengths |
| `test_cbc` | SP 800-38A F.2 (CBC, all key sizes), round trips for every length 0-100 in exactly sized heap buffers, valid and invalid padding, bad lengths |
| `test_cmac` | RFC 4493 examples 1-4, SP 800-38B AES-192/256 examples, streaming in every split, truncated and tampered tags |
| `test_sha256` | FIPS 180-4 examples (empty, "abc", 448 and 896 bits, one million 'a'), lengths around the padding boundary, uneven streaming |
| `test_hmac` | RFC 4231 test cases 1-7, streaming, truncated and tampered tags |
| `test_bigint` | known values, 20000 random identities with limbs biased to 0, 1, 2^31, 2^32-1, Montgomery exponentiation against plain square-and-multiply, Fermat for 2^521-1, inverses, primes and Carmichael numbers, conversions |
| `test_rsa` | signatures byte-identical to `openssl dgst -sha256 -sign` for a fixed 2048-bit key, verification failures, raw RSA against Python's `pow()`, PEM export identical to OpenSSL's, generated 512- and 1024-bit keys |
| `aes_client` | the demo's own checks |
| `tests/crosscheck.py` | 27000 big-integer results against Python integers, SHA-256/HMAC against hashlib/hmac, keys and signatures against an RFC 8017 implementation in Python, and (with `pip install -r tests/requirements.txt`) AES-CBC, CMAC and RSA against the `cryptography` package; skipped without python3 |
| `tests/openssl_interop.sh` | SHA-256, HMAC, CMAC and AES-CBC against `openssl` on files of 0-65537 bytes; a key from `signature_client` passes `openssl rsa -check`, its signature verifies, and OpenSSL signing with the exported key gives the same bytes; skipped without openssl |

Security notes
--------------

What is done with side channels in mind:

* **AES** has no table lookups: SubBytes is computed arithmetically (inversion by a fixed chain of
  multiplications, branch-free `xtime`), so neither memory addresses nor branches depend on the key or
  the data. The CMAC subkey doubling and the PKCS#7 check are branch-free too. This is slow, and it has
  not been verified at the machine-code level: a compiler may still introduce secret-dependent behaviour.
* **RSA signing** uses the Montgomery ladder (`bi_modexp_secret`): the number of iterations depends only
  on the size of the modulus, every iteration does one Montgomery multiplication and one squaring with
  fixed loop counts, operands are swapped with masks, and the final subtraction of each Montgomery
  product is selected with a mask.
* **Comparisons** of MACs and decoded signatures use `ct_equal`, which looks at every byte.
* **Secrets are wiped** (`secure_wipe`) before memory is released: round keys, CMAC subkeys, HMAC pads,
  hash states, big-integer limbs (also when a number grows into a new buffer) and private-key PEM text.

What is not:

* **Key generation** is not constant time: trial division and Miller-Rabin stop early on composites, and
  the gcd, inverse and division on $p$, $q$ and $\lambda(n)$ take time that depends on their values.
* There is **no blinding** and no CRT in RSA signing. Reducing the input modulo $n$ and computing
  $R^2 \bmod n$ for the Montgomery form use ordinary (variable-time) division, but only on public values.
* **CBC without a MAC** is malleable, and a decryption failure tells the caller that the padding was
  invalid; revealing that for unauthenticated ciphertext creates a padding oracle. Use encrypt-then-MAC
  (as `aes_client` does) or an authenticated mode such as AES-GCM, and a fresh random IV per message.
* **Raw RSA** (`rsa_public_raw`, `rsa_private_raw`) is the bare permutation $m \mapsto m^e \bmod n$:
  deterministic and malleable. Encryption needs OAEP (RFC 8017, 7.1), which is not implemented.
* Copies of secrets can remain in registers, on the stack of callees and in buffers the caller owns.
  Running out of memory aborts the program.
