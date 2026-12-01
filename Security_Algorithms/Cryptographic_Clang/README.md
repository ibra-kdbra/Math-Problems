Cryptography Clang
---------------------------------------
Implementing AES, CMAC, SHA256, HMAC, RSA in C language.

The code is for demonstration and teaching rather than production use: it is small and readable,
it is checked against the published test vectors, and it is not hardened or audited (see
"Security limitations" below).

What is implemented
---------------------------------------

| File | What | Reference |
| --- | --- | --- |
| `aes.c`, `aes.h` | AES-128/192/256 block cipher (key expansion, encrypt and decrypt one block) | FIPS-197 |
| `aes_cbc.c`, `aes_cbc.h` | AES in CBC mode with PKCS#7 padding | NIST SP 800-38A |
| `aes_cmac.c`, `aes_cmac.h` | AES-CMAC with a 128-bit key | RFC 4493, NIST SP 800-38B |
| `sha256.c`, `sha256.h` | SHA-256 | FIPS 180-4 |
| `hmac.c`, `hmac.h` | HMAC-SHA256 | RFC 2104, RFC 4231 |
| `bignum.c`, `bignum.h` | unsigned big integers: add, subtract, multiply, Knuth division, decimal and big-endian byte conversion | Knuth TAOCP vol. 2, 4.3.1 |
| `rsa.c`, `rsa.h` | RSA key generation (two random primes from `/dev/urandom`, Miller-Rabin, e = 65537), modular exponentiation (Montgomery ladder), textbook (unpadded) RSA | RFC 8017 |
| `sign.c`, `sign.h` | RSA signatures: RSASSA-PKCS1-v1_5 with SHA-256 | RFC 8017, section 8.2 |
| `secure_zero.h` | wiping key material before it is freed | |

Demo programs: `aes_client.c` (AES-128 and AES-256 on one block, AES-128-CBC and AES-CMAC on a
paragraph of text) and `signature_client.c` (SHA-256, HMAC-SHA256, generate a 2048-bit RSA key,
sign and verify).

RSA operations
---------------------------------------

* `sign()` / `verify()` produce and check standard RSASSA-PKCS1-v1_5 signatures with SHA-256. They
  interoperate with OpenSSL: the tests check that `sign()` reproduces signatures made by
  `openssl dgst -sha256 -sign` byte for byte and accepts them, and a signature printed by
  `signature_client` verifies with `openssl dgst -sha256 -verify` once the printed `n` and `e` are put
  into a public-key PEM file.
* `rsa_encrypt()` / `rsa_decrypt()` are **textbook RSA without padding** (`m^e mod n` on decimal
  strings), kept to show the bare arithmetic. They are deterministic and malleable and must not be
  used to protect data; real RSA encryption needs OAEP (RFC 8017, section 7.1), which is not
  implemented here.

Build and run
---------------------------------------

Needs a C11 compiler (gcc or clang) and make; key generation reads `/dev/urandom` (Linux, macOS, BSD).

    make                    # builds aes_client and signature_client
    ./aes_client            # instant
    ./signature_client      # about 15-30 s: most of it is finding two 1024-bit primes

`make clean` removes every build output. Editing a header rebuilds what includes it.

Tests
---------------------------------------

    make test               # builds and runs all tests under AddressSanitizer and UBSan
    make test SANITIZE=0    # the same without sanitizers

| Test | Checks |
| --- | --- |
| `test_aes` | FIPS-197 C.1-C.3 (AES-128/192/256), SP 800-38A F.1.1-F.1.6 (ECB), invalid key lengths |
| `test_aes_cbc` | SP 800-38A F.2.1-F.2.6 (CBC, all key sizes), PKCS#7 round trips for every length 0-100, invalid input |
| `test_mac` | RFC 4493 examples 1-4 (AES-CMAC), RFC 4231 test cases 1-7 (HMAC-SHA256) |
| `test_sha256` | FIPS 180-4 examples: empty, "abc", 448- and 896-bit messages, one million 'a' (also fed in pieces) |
| `test_bignum`, `bignum_test` | carries, all-ones limbs and division against Python's integers, 20000 random identities, rejected input |
| `test_rsa` | PKCS#1 v1.5 signatures equal to OpenSSL's for a fixed 2048-bit key, verification failures, textbook RSA against Python's `pow()`, byte conversion, a freshly generated 512-bit key |

Every test prints `ok`/`FAIL` per check and exits non-zero on a failure.

Security limitations
---------------------------------------

The code avoids the most obvious leaks, but it is still teaching code:

* **Big-integer arithmetic is not constant time.** The Montgomery ladder in `rsa_mod_exp` performs the
  same multiply and square for every exponent bit and always walks as many bits as the modulus has, but
  the multiplication and division underneath depend on operand lengths and values, so RSA private-key
  operations can still leak through timing. There is no blinding and no CRT.
* **Key generation** uses Miller-Rabin with an early exit on composites; its timing depends on the
  candidates. It does not check `|p - q|` or other FIPS 186-5 conditions.
* **AES** reads the whole S-box for every lookup (`ct_lookup`), so table accesses do not depend on secret
  bytes, and MixColumns and the CMAC subkey doubling are branch-free. This is slow, and it has not been
  verified at the machine-code level; compilers may still introduce secret-dependent behaviour.
* **AES-CBC** without a MAC is malleable, and its padding check reports errors, which can act as a padding
  oracle. The demo uses a fixed IV for reproducible output; real use needs a fresh random IV per message
  and an authenticated mode such as AES-GCM or CBC plus HMAC (encrypt-then-MAC).
* **Textbook RSA** (`rsa_encrypt`/`rsa_decrypt`) has no padding, see above.
* **Key material** (AES round keys, CMAC subkeys, HMAC pads, bignum limbs, decimal strings of private
  values) is overwritten with `secure_zero` before it is freed, but copies can remain in registers, on the
  stack of callees, and in the strings and buffers callers own. `signature_client` prints the private key
  so that the demo is self-explanatory.

Origin and licence
---------------------------------------
This code comes from [louk78/crypto_project](https://github.com/louk78/crypto_project), released under the
MIT licence (Copyright (c) 2016 jimzhong), included in [`LICENSE`](LICENSE). The bignum core follows the
widely shared `multiple.c` RSA bignum code.
