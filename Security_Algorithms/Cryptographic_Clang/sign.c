#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "sha256.h"
#include "rsa.h"
#include "sign.h"
#include "secure_zero.h"

/* DER encoding of the DigestInfo prefix for SHA-256 (RFC 8017, section 9.2, note 1) */
static const uint8_t SHA256_DIGEST_INFO[19] = {
    0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01,
    0x65, 0x03, 0x04, 0x02, 0x01, 0x05, 0x00, 0x04, 0x20
};

#define DIGEST_INFO_LEN (sizeof SHA256_DIGEST_INFO + SHA256_HASH_LEN)

/* EMSA-PKCS1-v1_5 encoding (RFC 8017, section 9.2) of the SHA-256 hash of the message:
   EM = 0x00 || 0x01 || 0xff ... 0xff (at least 8 bytes) || 0x00 || DigestInfo || hash.
   Returns 0, or -1 if em_len is too short. */
static int emsa_pkcs1_v15_sha256(const void *message, size_t len, uint8_t *em, size_t em_len)
{
    uint8_t hash[SHA256_HASH_LEN];
    sha256_ctx_t ctx;

    if (em_len < DIGEST_INFO_LEN + 11)
        return -1;

    sha256_init(&ctx);
    sha256_update(&ctx, message, len);
    sha256_finish(&ctx, hash);

    em[0] = 0x00;
    em[1] = 0x01;
    memset(em + 2, 0xff, em_len - DIGEST_INFO_LEN - 3);
    em[em_len - DIGEST_INFO_LEN - 1] = 0x00;
    memcpy(em + em_len - DIGEST_INFO_LEN, SHA256_DIGEST_INFO, sizeof SHA256_DIGEST_INFO);
    memcpy(em + em_len - SHA256_HASH_LEN, hash, SHA256_HASH_LEN);
    return 0;
}

/* Loads the modulus and an exponent; returns the modulus length in bytes, or 0 if either string is
   not a decimal number or the modulus is zero. */
static size_t load_key(bignum *n, bignum *exponent, const char *n_str, const char *exponent_str)
{
    if (bignum_fromstring(n, n_str) != 0 || bignum_fromstring(exponent, exponent_str) != 0 || bignum_iszero(n))
        return 0;
    return (size_t)(bignum_bits(n) + 7) / 8;
}

int sign(const void *message, size_t len, const char *n_str, const char *d_str, uint8_t *signature, size_t capacity)
{
    bignum *n = bignum_alloc(), *d = bignum_alloc(), *m = bignum_alloc(), *s = bignum_alloc();
    const size_t k = load_key(n, d, n_str, d_str);
    uint8_t *em = NULL;
    int result = -1;

    if (k > 0 && k <= capacity && (em = malloc(k)) != NULL &&
        emsa_pkcs1_v15_sha256(message, len, em, k) == 0)
    {
        bignum_from_bytes(m, em, k);           /* m = OS2IP(EM), below n since EM starts with 0x00 01 */
        rsa_mod_exp(s, m, d, n);               /* s = m^d mod n (RSASP1) */
        if (bignum_to_bytes(s, signature, k) == 0)   /* I2OSP(s, k) */
            result = (int)k;
    }

    free(em);
    bignum_free(n); bignum_free(d); bignum_free(m); bignum_free(s);
    return result;
}

int verify(const void *message, size_t len, const char *n_str, const char *e_str, const uint8_t *signature, size_t sig_len)
{
    bignum *n = bignum_alloc(), *e = bignum_alloc(), *m = bignum_alloc(), *s = bignum_alloc();
    const size_t k = load_key(n, e, n_str, e_str);
    uint8_t *em = NULL, *expected = NULL;
    int valid = 0;

    /* RFC 8017, 8.2.2: the signature must be exactly k bytes and, as a number, below n */
    if (k > 0 && sig_len == k && (em = malloc(k)) != NULL && (expected = malloc(k)) != NULL)
    {
        bignum_from_bytes(s, signature, k);
        if (bignum_isless(s, n))
        {
            rsa_mod_exp(m, s, e, n);           /* m = s^e mod n (RSAVP1) */
            /* compare with the encoding of the message's own hash instead of parsing EM */
            if (bignum_to_bytes(m, em, k) == 0 && emsa_pkcs1_v15_sha256(message, len, expected, k) == 0)
            {
                uint8_t diff = 0;
                size_t i;
                for (i = 0; i < k; i++)
                    diff |= em[i] ^ expected[i];
                valid = diff == 0;
            }
        }
    }

    free(em);
    free(expected);
    bignum_free(n); bignum_free(e); bignum_free(m); bignum_free(s);
    return valid;
}
