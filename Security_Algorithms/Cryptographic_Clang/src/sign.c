/* SPDX-License-Identifier: MIT */
#include "sign.h"

int sign(const rsa_private_key *key, const void *msg, size_t len, uint8_t *sig, size_t sig_size)
{
    return rsa_sign_sha256(key, msg, len, sig, sig_size);
}

int verify(const rsa_public_key *key, const void *msg, size_t len, const uint8_t *sig, size_t sig_len)
{
    return rsa_verify_sha256(key, msg, len, sig, sig_len);
}
