/* SPDX-License-Identifier: MIT */
#include "rsa.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "random.h"
#include "sha256.h"
#include "util.h"

#define MILLER_RABIN_ROUNDS 40

/* ---------------------------------------------------------------------------------------------
 * Key objects */

void rsa_public_init(rsa_public_key *key)
{
    bi_init(&key->n);
    bi_init(&key->e);
}

void rsa_public_free(rsa_public_key *key)
{
    bi_free(&key->n);
    bi_free(&key->e);
}

void rsa_private_init(rsa_private_key *key)
{
    bigint *parts[] = {&key->n, &key->e, &key->d, &key->p, &key->q, &key->dp, &key->dq, &key->qinv};
    for (size_t i = 0; i < sizeof parts / sizeof parts[0]; i++)
        bi_init(parts[i]);
}

void rsa_private_free(rsa_private_key *key)
{
    bigint *parts[] = {&key->n, &key->e, &key->d, &key->p, &key->q, &key->dp, &key->dq, &key->qinv};
    for (size_t i = 0; i < sizeof parts / sizeof parts[0]; i++)
        bi_free(parts[i]);
}

void rsa_public_from_private(rsa_public_key *pub, const rsa_private_key *key)
{
    bi_copy(&pub->n, &key->n);
    bi_copy(&pub->e, &key->e);
}

size_t rsa_modulus_bytes(const bigint *n)
{
    return (bi_bits(n) + 7) / 8;
}

/* ---------------------------------------------------------------------------------------------
 * Key generation */

/* A random odd number of exactly `bits` bits with the top two bits set, so that the product of two
 * such numbers has exactly 2 * bits bits: (2^(b-1) + 2^(b-2))^2 = 2.25 * 2^(2b-2) >= 2^(2b-1). */
static int random_candidate(bigint *c, size_t bits)
{
    const size_t len = (bits + 7) / 8;
    uint8_t buf[RSA_MAX_BYTES];
    if (random_bytes(buf, len) != 0)
        return -1;
    const unsigned excess = (unsigned)(8 * len - bits); /* unused high bits of buf[0] */
    buf[0] &= (uint8_t)(0xFF >> excess);
    /* bits b-1 and b-2 counted from the least significant bit of the whole number */
    for (size_t bit = bits - 2; bit < bits; bit++)
        buf[len - 1 - bit / 8] |= (uint8_t)(1u << (bit % 8));
    buf[len - 1] |= 1;
    bi_from_bytes(c, buf, len);
    secure_wipe(buf, sizeof buf);
    return 0;
}

/* A probable prime p of `bits` bits with p - 1 not divisible by e (e is prime, so gcd(e, p-1) = 1). */
static int random_prime(bigint *p, size_t bits)
{
    for (;;) {
        if (random_candidate(p, bits) != 0)
            return -1;
        if (bi_mod_u32(p, RSA_PUBLIC_EXPONENT) == 1)
            continue;
        const int verdict = bi_is_probable_prime(p, MILLER_RABIN_ROUNDS);
        if (verdict < 0)
            return -1;
        if (verdict == 1)
            return 0;
    }
}

int rsa_generate(rsa_private_key *key, unsigned bits)
{
    if (bits < RSA_MIN_BITS || bits > RSA_MAX_BITS || bits % 2 != 0)
        return -1;
    const size_t half = bits / 2;
    int status = -1;
    bigint p1, q1, g, lambda, diff, one;
    bi_init(&p1);
    bi_init(&q1);
    bi_init(&g);
    bi_init(&lambda);
    bi_init(&diff);
    bi_init(&one);
    bi_set_u32(&one, 1);
    bi_set_u32(&key->e, RSA_PUBLIC_EXPONENT);

    for (;;) {
        if (random_prime(&key->p, half) != 0 || random_prime(&key->q, half) != 0)
            goto done;
        /* p and q must not be close, or n is factored by Fermat's method from sqrt(n) */
        if (bi_sub(&diff, &key->p, &key->q) != 0)
            bi_sub(&diff, &key->q, &key->p);
        if (bi_bits(&diff) <= half - 100)
            continue;
        if (bi_cmp(&key->p, &key->q) < 0) /* the usual convention: p > q */
            bi_swap(&key->p, &key->q);

        bi_mul(&key->n, &key->p, &key->q);
        bi_sub(&p1, &key->p, &one);
        bi_sub(&q1, &key->q, &one);
        bi_gcd(&g, &p1, &q1); /* lambda(n) = (p-1)(q-1) / gcd(p-1, q-1) */
        bi_mul(&lambda, &p1, &q1);
        bi_divmod(&lambda, NULL, &lambda, &g);
        if (bi_modinv(&key->d, &key->e, &lambda) != 0)
            continue; /* cannot happen after the checks above */
        if (bi_bits(&key->d) <= half)
            continue; /* a small private exponent would be open to lattice attacks */

        bi_mod(&key->dp, &key->d, &p1);
        bi_mod(&key->dq, &key->d, &q1);
        bi_modinv(&key->qinv, &key->q, &key->p);
        status = 0;
        break;
    }
done:
    bi_free(&p1);
    bi_free(&q1);
    bi_free(&g);
    bi_free(&lambda);
    bi_free(&diff);
    bi_free(&one);
    return status;
}

/* ---------------------------------------------------------------------------------------------
 * Raw RSA */

int rsa_public_raw(const rsa_public_key *key, bigint *out, const bigint *in)
{
    if (bi_cmp(in, &key->n) >= 0 || bi_is_zero(&key->e))
        return -1;
    return bi_modexp(out, in, &key->e, &key->n);
}

int rsa_mod_exp(bigint *r, const bigint *base, const bigint *exp, const bigint *m)
{
    return bi_modexp_secret(r, base, exp, m);
}

/* A random r in [2, n) with its inverse modulo n (r shares a factor with n only with negligible
 * probability, in which case another r is drawn). */
static int blinding_factor(const bigint *n, bigint *r, bigint *r_inv)
{
    for (int attempt = 0; attempt < 64; attempt++) {
        if (bi_random_bits(r, bi_bits(n)) != 0)
            return -1;
        if (bi_cmp_u32(r, 2) < 0 || bi_cmp(r, n) >= 0)
            continue;
        if (bi_modinv(r_inv, r, n) == 0)
            return 0;
    }
    return -1;
}

/* The key's CRT components are usable when p q = n and all five are present. */
static int have_crt_parameters(const rsa_private_key *key)
{
    if (bi_is_zero(&key->p) || bi_is_zero(&key->q) || bi_is_zero(&key->dp) || bi_is_zero(&key->dq) ||
        bi_is_zero(&key->qinv))
        return 0;
    bigint product;
    bi_init(&product);
    bi_mul(&product, &key->p, &key->q);
    const int consistent = bi_cmp(&product, &key->n) == 0;
    bi_free(&product);
    return consistent;
}

/* y = x^d mod n by the Chinese remainder theorem (Garner's formula, RFC 8017 5.1.2):
 *   m1 = x^dp mod p,  m2 = x^dq mod q,  h = qinv (m1 - m2) mod p,  y = m2 + h q. */
static int private_crt(const rsa_private_key *key, bigint *y, const bigint *x)
{
    bigint m1, m2, m2p, h;
    bi_init(&m1);
    bi_init(&m2);
    bi_init(&m2p);
    bi_init(&h);
    int status = bi_modexp_secret(&m1, x, &key->dp, &key->p);
    if (status == 0)
        status = bi_modexp_secret(&m2, x, &key->dq, &key->q);
    if (status == 0) {
        bi_mod(&m2p, &m2, &key->p);
        if (bi_cmp(&m1, &m2p) < 0)
            bi_add(&m1, &m1, &key->p);
        bi_sub(&h, &m1, &m2p); /* (m1 - m2) mod p, in [0, p) */
        bi_mulmod(&h, &h, &key->qinv, &key->p);
        bi_mul(&h, &h, &key->q);
        bi_add(y, &m2, &h);
    }
    bi_free(&m1);
    bi_free(&m2);
    bi_free(&m2p);
    bi_free(&h);
    return status;
}

int rsa_private_raw(const rsa_private_key *key, bigint *out, const bigint *in)
{
    if (bi_cmp(in, &key->n) >= 0 || bi_is_zero(&key->d))
        return -1;
    const int blind = !bi_is_zero(&key->e);
    int status = 0;
    bigint r, r_inv, x, y, check;
    bi_init(&r);
    bi_init(&r_inv);
    bi_init(&x);
    bi_init(&y);
    bi_init(&check);

    /* x = in * r^e mod n, so that x^d = in^d * r mod n */
    bi_copy(&x, in);
    if (blind) {
        if (blinding_factor(&key->n, &r, &r_inv) != 0) {
            status = -1;
        } else {
            status = bi_modexp(&check, &r, &key->e, &key->n);
            if (status == 0)
                status = bi_mulmod(&x, in, &check, &key->n);
        }
    }
    if (status == 0)
        status = have_crt_parameters(key) ? private_crt(key, &y, &x) : bi_modexp_secret(&y, &x, &key->d, &key->n);
    if (status == 0 && blind)
        status = bi_mulmod(&y, &y, &r_inv, &key->n);
    /* never release a result that is not a correct e-th root of the input: a fault in the CRT
     * computation would otherwise reveal a prime factor of n (Boneh, DeMillo and Lipton) */
    if (status == 0 && blind) {
        status = bi_modexp(&check, &y, &key->e, &key->n);
        if (status == 0 && bi_cmp(&check, in) != 0)
            status = -1;
    }
    if (status == 0)
        bi_copy(out, &y);
    bi_free(&r);
    bi_free(&r_inv);
    bi_free(&x);
    bi_free(&y);
    bi_free(&check);
    return status;
}

/* ---------------------------------------------------------------------------------------------
 * RSASSA-PKCS1-v1_5 with SHA-256 */

/* DER of DigestInfo ::= SEQUENCE { SEQUENCE { OID 2.16.840.1.101.3.4.2.1 (sha256), NULL },
 * OCTET STRING (32 bytes) }, without the 32 digest bytes that follow it (RFC 8017, 9.2, note 1) */
static const uint8_t SHA256_DIGEST_INFO[] = {
    0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01,
    0x65, 0x03, 0x04, 0x02, 0x01, 0x05, 0x00, 0x04, 0x20,
};

/* EMSA-PKCS1-v1_5 encoding of SHA-256(msg) into k bytes; -1 if k is too small. */
static int encode_pkcs1(const void *msg, size_t len, uint8_t *em, size_t k)
{
    const size_t t_len = sizeof SHA256_DIGEST_INFO + SHA256_DIGEST_SIZE;
    if (k < t_len + 11) /* 00 01, at least eight FF, 00 */
        return -1;
    em[0] = 0x00;
    em[1] = 0x01;
    memset(em + 2, 0xFF, k - t_len - 3);
    em[k - t_len - 1] = 0x00;
    memcpy(em + k - t_len, SHA256_DIGEST_INFO, sizeof SHA256_DIGEST_INFO);
    sha256(msg, len, em + k - SHA256_DIGEST_SIZE);
    return 0;
}

int rsa_sign_sha256(const rsa_private_key *key, const void *msg, size_t len, uint8_t *sig, size_t sig_size)
{
    const size_t k = rsa_modulus_bytes(&key->n);
    uint8_t em[RSA_MAX_BYTES];
    if (k > RSA_MAX_BYTES || sig_size < k || encode_pkcs1(msg, len, em, k) != 0)
        return -1;
    bigint m, s;
    bi_init(&m);
    bi_init(&s);
    bi_from_bytes(&m, em, k); /* EM < n because it starts with 00 01 and n has k bytes */
    int status = rsa_private_raw(key, &s, &m);
    if (status == 0)
        status = bi_to_bytes(&s, sig, k);
    bi_free(&m);
    bi_free(&s);
    secure_wipe(em, sizeof em);
    return status == 0 ? (int)k : -1;
}

int rsa_verify_sha256(const rsa_public_key *key, const void *msg, size_t len, const uint8_t *sig, size_t sig_len)
{
    const size_t k = rsa_modulus_bytes(&key->n);
    uint8_t expected[RSA_MAX_BYTES], recovered[RSA_MAX_BYTES];
    if (k > RSA_MAX_BYTES || sig_len != k || encode_pkcs1(msg, len, expected, k) != 0)
        return 0;
    bigint s, m;
    bi_init(&s);
    bi_init(&m);
    bi_from_bytes(&s, sig, sig_len);
    int valid = rsa_public_raw(key, &m, &s) == 0 && bi_to_bytes(&m, recovered, k) == 0 &&
                ct_equal(recovered, expected, k);
    bi_free(&s);
    bi_free(&m);
    return valid;
}

/* ---------------------------------------------------------------------------------------------
 * DER and PEM export (ITU-T X.690 distinguished encoding) */

typedef struct {
    uint8_t *data;
    size_t len;
} buffer;

static void append(buffer *b, const void *data, size_t len)
{
    uint8_t *grown = realloc(b->data, b->len + len);
    if (grown == NULL) {
        fputs("rsa: out of memory\n", stderr);
        abort();
    }
    b->data = grown;
    memcpy(b->data + b->len, data, len);
    b->len += len;
}

/* tag, length (short form below 128, else 0x81 / 0x82 / ... and big-endian length bytes), content */
static void append_tlv(buffer *b, uint8_t tag, const uint8_t *content, size_t len)
{
    uint8_t head[2 + sizeof(size_t)];
    size_t head_len = 0;
    head[head_len++] = tag;
    if (len < 0x80) {
        head[head_len++] = (uint8_t)len;
    } else {
        size_t bytes = 0;
        for (size_t v = len; v != 0; v >>= 8)
            bytes++;
        head[head_len++] = (uint8_t)(0x80 | bytes);
        for (size_t i = bytes; i-- > 0;)
            head[head_len++] = (uint8_t)(len >> (8 * i));
    }
    append(b, head, head_len);
    append(b, content, len);
}

/* INTEGER: minimal big-endian two's complement, so a leading 00 when the top bit is set */
static void append_integer(buffer *b, const bigint *value)
{
    const size_t len = rsa_modulus_bytes(value) + 1;
    uint8_t *bytes = malloc(len);
    if (bytes == NULL) {
        fputs("rsa: out of memory\n", stderr);
        abort();
    }
    bi_to_bytes(value, bytes, len);
    const size_t skip = (len > 1 && !(bytes[1] & 0x80)) ? 1 : 0;
    append_tlv(b, 0x02, bytes + skip, len - skip);
    secure_wipe(bytes, len);
    free(bytes);
}

static void wrap(buffer *b, uint8_t tag)
{
    buffer outer = {NULL, 0};
    append_tlv(&outer, tag, b->data, b->len);
    secure_wipe(b->data, b->len);
    free(b->data);
    *b = outer;
}

static char *pem(const buffer *der, const char *label)
{
    static const char alphabet[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const size_t b64_len = (der->len + 2) / 3 * 4;
    const size_t size = 2 * strlen(label) + 64 + b64_len + b64_len / 64 + 2;
    char *text = malloc(size);
    if (text == NULL) {
        fputs("rsa: out of memory\n", stderr);
        abort();
    }
    size_t pos = (size_t)sprintf(text, "-----BEGIN %s-----\n", label);
    size_t column = 0;
    for (size_t i = 0; i < der->len; i += 3) {
        /* three bytes become four characters of six bits; '=' pads a short last group */
        const size_t n = der->len - i < 3 ? der->len - i : 3;
        const uint32_t group = (uint32_t)der->data[i] << 16 | (n > 1 ? (uint32_t)der->data[i + 1] << 8 : 0) |
                               (n > 2 ? der->data[i + 2] : 0);
        for (size_t j = 0; j < 4; j++) {
            text[pos++] = j <= n ? alphabet[group >> (18 - 6 * j) & 63] : '=';
            if (++column == 64) {
                text[pos++] = '\n';
                column = 0;
            }
        }
    }
    if (column != 0)
        text[pos++] = '\n';
    sprintf(text + pos, "-----END %s-----\n", label);
    return text;
}

char *rsa_public_key_pem(const rsa_public_key *key)
{
    /* RSAPublicKey ::= SEQUENCE { modulus INTEGER, publicExponent INTEGER } */
    buffer rsa_key = {NULL, 0};
    append_integer(&rsa_key, &key->n);
    append_integer(&rsa_key, &key->e);
    wrap(&rsa_key, 0x30);

    /* SubjectPublicKeyInfo ::= SEQUENCE { AlgorithmIdentifier { rsaEncryption, NULL },
     *                                     BIT STRING (no unused bits) holding RSAPublicKey } */
    static const uint8_t algorithm[] = {0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7,
                                        0x0d, 0x01, 0x01, 0x01, 0x05, 0x00};
    buffer bits = {NULL, 0};
    append(&bits, "\0", 1);
    append(&bits, rsa_key.data, rsa_key.len);
    buffer spki = {NULL, 0};
    append(&spki, algorithm, sizeof algorithm);
    append_tlv(&spki, 0x03, bits.data, bits.len);
    wrap(&spki, 0x30);

    char *text = pem(&spki, "PUBLIC KEY");
    free(rsa_key.data);
    free(bits.data);
    free(spki.data);
    return text;
}

char *rsa_private_key_pem(const rsa_private_key *key)
{
    if (bi_is_zero(&key->p) || bi_is_zero(&key->q))
        return NULL;
    /* RSAPrivateKey ::= SEQUENCE { version 0, n, e, d, p, q, d mod (p-1), d mod (q-1), q^-1 mod p } */
    buffer der = {NULL, 0};
    bigint version;
    bi_init(&version);
    append_integer(&der, &version);
    const bigint *parts[] = {&key->n, &key->e, &key->d, &key->p, &key->q, &key->dp, &key->dq, &key->qinv};
    for (size_t i = 0; i < sizeof parts / sizeof parts[0]; i++)
        append_integer(&der, parts[i]);
    wrap(&der, 0x30);
    char *text = pem(&der, "RSA PRIVATE KEY");
    secure_wipe(der.data, der.len);
    free(der.data);
    return text;
}
