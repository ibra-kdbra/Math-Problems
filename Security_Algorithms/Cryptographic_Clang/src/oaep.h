/* SPDX-License-Identifier: MIT
 * RSAES-OAEP (RFC 8017, section 7.1) with SHA-256 as both the label hash and the hash of the mask
 * generation function MGF1: the safe way to encrypt a short message (a session key, say) with RSA.
 *
 * Encoding a message M of at most k - 66 bytes (k is the length of the modulus in bytes):
 *
 *   DB = SHA-256(label) || 00 .. 00 || 01 || M            (k - 33 bytes)
 *   maskedDB   = DB   XOR MGF1(seed, k - 33)               seed: 32 fresh random bytes
 *   maskedSeed = seed XOR MGF1(maskedDB, 32)
 *   EM = 00 || maskedSeed || maskedDB                      (k bytes), then c = EM^e mod n
 *
 * The random seed makes every encryption different, and the two masks mean that a ciphertext can
 * only be turned into a valid ciphertext of a related message by someone who knows the plaintext
 * (chosen-ciphertext security in the random-oracle model). The label is optional extra data that the
 * decryptor must present again; it is not secret.
 *
 * Decryption reports every kind of failure in the same way, returns -1 and nothing else: a wrong
 * label, a wrong ciphertext length, a value above n and malformed padding must not be told apart
 * (Manger's attack turns such differences into a decryption oracle). The padding checks are made
 * without branching on secret bytes and without leaving early. */
#ifndef CC_OAEP_H
#define CC_OAEP_H

#include <stddef.h>
#include <stdint.h>

#include "rsa.h"
#include "sha256.h"

#define RSA_OAEP_OVERHEAD (2 * SHA256_DIGEST_SIZE + 2)

/* The longest message the key can encrypt: k - 66 bytes, and 0 for a key with k < 66 (a modulus
 * below 528 bits, such as the 512-bit keys rsa_generate accepts), which cannot hold the padding at
 * all: encryption and decryption refuse those keys. */
size_t rsa_oaep_max_message(const rsa_public_key *key);

/* Encrypts msg (len bytes) under the public key into rsa_modulus_bytes(n) bytes at out. Returns that
 * length, or -1 if the message is too long, out_size is too small, the label is NULL with a nonzero
 * length, or the system random source fails. */
int rsa_oaep_encrypt(const rsa_public_key *key, const uint8_t *msg, size_t len, const uint8_t *label,
                     size_t label_len, uint8_t *out, size_t out_size);

/* The same with the 32-byte seed given by the caller instead of drawn at random. For known-answer
 * tests only: reusing a seed destroys the security of the scheme. */
int rsa_oaep_encrypt_with_seed(const rsa_public_key *key, const uint8_t *msg, size_t len, const uint8_t *label,
                               size_t label_len, const uint8_t seed[SHA256_DIGEST_SIZE], uint8_t *out,
                               size_t out_size);

/* Decrypts a ciphertext of exactly rsa_modulus_bytes(n) bytes. Returns the message length (at most
 * out_size, and never more than rsa_oaep_max_message), or -1 for any failure. The length of the
 * message is the one thing the running time reveals. */
int rsa_oaep_decrypt(const rsa_private_key *key, const uint8_t *ciphertext, size_t len, const uint8_t *label,
                     size_t label_len, uint8_t *out, size_t out_size);

/* MGF1 (RFC 8017, B.2.1) with SHA-256: writes `len` bytes derived from seed, namely
 * SHA-256(seed || 00000000) || SHA-256(seed || 00000001) || ..., cut to length. Exposed for tests. */
void rsa_mgf1_sha256(const uint8_t *seed, size_t seed_len, uint8_t *out, size_t len);

#endif
