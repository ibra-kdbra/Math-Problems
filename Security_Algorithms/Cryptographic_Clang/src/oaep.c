/* SPDX-License-Identifier: MIT */
#include "oaep.h"

#include <string.h>

#include "random.h"
#include "util.h"

#define H SHA256_DIGEST_SIZE

void rsa_mgf1_sha256(const uint8_t *seed, size_t seed_len, uint8_t *out, size_t len)
{
    uint8_t counter[4], block[H];
    for (uint32_t i = 0; len > 0; i++) {
        sha256_ctx ctx;
        store_be32(counter, i);
        sha256_init(&ctx);
        sha256_update(&ctx, seed, seed_len);
        sha256_update(&ctx, counter, sizeof counter);
        sha256_final(&ctx, block);
        const size_t n = len < H ? len : H;
        memcpy(out, block, n);
        out += n;
        len -= n;
    }
    secure_wipe(block, sizeof block);
}

size_t rsa_oaep_max_message(const rsa_public_key *key)
{
    const size_t k = rsa_modulus_bytes(&key->n);
    return k > RSA_OAEP_OVERHEAD ? k - RSA_OAEP_OVERHEAD : 0;
}

/* XORs mask (len bytes derived from `seed`) into data. */
static void xor_mgf1(uint8_t *data, size_t len, const uint8_t *seed, size_t seed_len)
{
    uint8_t mask[RSA_MAX_BYTES];
    rsa_mgf1_sha256(seed, seed_len, mask, len);
    for (size_t i = 0; i < len; i++)
        data[i] ^= mask[i];
    secure_wipe(mask, len);
}

int rsa_oaep_encrypt_with_seed(const rsa_public_key *key, const uint8_t *msg, size_t len, const uint8_t *label,
                               size_t label_len, const uint8_t seed[H], uint8_t *out, size_t out_size)
{
    const size_t k = rsa_modulus_bytes(&key->n);
    if (k > RSA_MAX_BYTES || k < RSA_OAEP_OVERHEAD || len > rsa_oaep_max_message(key) || out_size < k ||
        (label == NULL && label_len != 0) ||
        (msg == NULL && len != 0))
        return -1;

    uint8_t em[RSA_MAX_BYTES];
    uint8_t *masked_seed = em + 1, *db = em + 1 + H;
    const size_t db_len = k - H - 1;
    em[0] = 0x00;
    memcpy(masked_seed, seed, H);
    sha256(label != NULL ? label : (const uint8_t *)"", label_len, db);
    memset(db + H, 0x00, db_len - H - len - 1); /* PS */
    db[db_len - len - 1] = 0x01;
    if (len > 0)
        memcpy(db + db_len - len, msg, len);
    xor_mgf1(db, db_len, seed, H);          /* maskedDB */
    xor_mgf1(masked_seed, H, db, db_len);   /* maskedSeed */

    bigint m, c;
    bi_init(&m);
    bi_init(&c);
    bi_from_bytes(&m, em, k);
    int status = rsa_public_raw(key, &c, &m);
    if (status == 0)
        status = bi_to_bytes(&c, out, k);
    bi_free(&m);
    bi_free(&c);
    secure_wipe(em, sizeof em);
    return status == 0 ? (int)k : -1;
}

int rsa_oaep_encrypt(const rsa_public_key *key, const uint8_t *msg, size_t len, const uint8_t *label,
                     size_t label_len, uint8_t *out, size_t out_size)
{
    uint8_t seed[H];
    if (random_bytes(seed, sizeof seed) != 0)
        return -1;
    const int result = rsa_oaep_encrypt_with_seed(key, msg, len, label, label_len, seed, out, out_size);
    secure_wipe(seed, sizeof seed);
    return result;
}

int rsa_oaep_decrypt(const rsa_private_key *key, const uint8_t *ciphertext, size_t len, const uint8_t *label,
                     size_t label_len, uint8_t *out, size_t out_size)
{
    const size_t k = rsa_modulus_bytes(&key->n);
    if (k > RSA_MAX_BYTES || k < RSA_OAEP_OVERHEAD || len != k || (label == NULL && label_len != 0))
        return -1;

    uint8_t em[RSA_MAX_BYTES], lhash[H];
    bigint c, m;
    bi_init(&c);
    bi_init(&m);
    bi_from_bytes(&c, ciphertext, len);
    int status = rsa_private_raw(key, &m, &c); /* fails when c >= n */
    if (status == 0)
        status = bi_to_bytes(&m, em, k);
    bi_free(&c);
    bi_free(&m);
    if (status != 0) {
        secure_wipe(em, sizeof em);
        return -1;
    }

    const uint8_t *masked_seed = em + 1;
    uint8_t *db = em + 1 + H;
    const size_t db_len = k - H - 1;
    uint8_t seed[H];
    memcpy(seed, masked_seed, H);
    xor_mgf1(seed, H, db, db_len);  /* seed = maskedSeed XOR MGF1(maskedDB) */
    xor_mgf1(db, db_len, seed, H);  /* DB = maskedDB XOR MGF1(seed) */
    sha256(label != NULL ? label : (const uint8_t *)"", label_len, lhash);

    /* good: all ones if EM starts with 00, DB starts with the label hash, then zeros, one 01 byte */
    uint32_t good = ct_mask_eq(em[0], 0) & (0u - (uint32_t)ct_equal(db, lhash, H));
    uint32_t looking = 0xFFFFFFFFu; /* still inside the run of zero bytes */
    uint32_t found = 0;             /* the first non-zero byte after the hash was 01 */
    size_t index = 0;               /* offset of that byte */
    for (size_t i = H; i < db_len; i++) {
        const uint32_t zero = ct_mask_eq(db[i], 0);
        const uint32_t one = ct_mask_eq(db[i], 1);
        const uint32_t first_nonzero = looking & ~zero;
        found |= first_nonzero & one;
        index = (size_t)ct_select(first_nonzero, (uint32_t)i, (uint32_t)index);
        looking &= zero;
    }
    good &= found;

    int result = -1;
    if (good != 0) {
        const size_t msg_len = db_len - index - 1;
        if (msg_len <= out_size) {
            memcpy(out, db + index + 1, msg_len);
            result = (int)msg_len;
        }
    }
    secure_wipe(em, sizeof em);
    secure_wipe(seed, sizeof seed);
    secure_wipe(lhash, sizeof lhash);
    return result;
}
