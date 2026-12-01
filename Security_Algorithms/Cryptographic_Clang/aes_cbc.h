#ifndef __AES_CBC_H__
#define __AES_CBC_H__

#include <stdint.h>
#include <string.h>
#include <stdlib.h>

/*
AES in CBC mode with PKCS#7 padding.

AES_CBC_encrypt
  input:  plaintext, `length` bytes (any length, including 0)
  output: buffer of at least AES_CBC_CIPHERTEXT_LEN(length) bytes
  key:    16, 24 or 32 bytes (keylen)
  iv:     16-byte initialisation vector; use a fresh random IV for every message
  returns the ciphertext length, AES_CBC_CIPHERTEXT_LEN(length), or 0 if keylen is not 16, 24 or 32

AES_CBC_decrypt
  input:  ciphertext, `length` bytes (a positive multiple of 16)
  output: buffer of at least `length` bytes; must not overlap input
  returns the plaintext length, or -1 if the key length, the input length or the padding is invalid

Educational code: CBC without a MAC is malleable, and reporting padding errors can act as a
padding oracle. Use an authenticated mode such as AES-GCM for real data.
*/
#define AES_CBC_CIPHERTEXT_LEN(length) ((((length) / 16) + 1) * 16)

unsigned long AES_CBC_encrypt(const uint8_t *input, uint8_t *output, unsigned long length, const uint8_t *key, size_t keylen, const uint8_t *iv);
long AES_CBC_decrypt(const uint8_t *input, uint8_t *output, unsigned long length, const uint8_t *key, size_t keylen, const uint8_t *iv);
#endif
