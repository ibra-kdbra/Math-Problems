/* SPDX-License-Identifier: MIT
 * The 2048-bit RSA key shared by the RSA tests. It was made with
 * `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048` (OpenSSL 3.0.13) and exists only as a
 * test vector: never use it for anything else. */
#ifndef CC_TEST_KEY_H
#define CC_TEST_KEY_H

#include "../src/rsa.h"

static const char *KEY_N =
    "a6f006449a207d23525df1f153ad04bb9ca9b7ef049e20ee8b4dde2616227e5d545a72bf409dcfe848680a318c469b57"
    "85f9a845e7e14efde36d7fd7454539dbfe62b35291cbb83afafd5d87c32afc7cbe594f9a5bcc876ad3d2e50d7ff2f19e"
    "10a76ed612b869fc83b9e8a6dc37f8f85fe170a7e1af50ed3849f166aa036b6a41d7f4f2b2161b06d031564ea55a1262"
    "11f0cbbe576105d209e2649e33449ba5bf62de623e6e2b967f337d4b8ed2c03bec3811cf4c0cd79c3912c601a54109f7"
    "048b8857c2d4fab212df90222fe8d67cc6133367920612230bba0b555f72044a2af253fffd1f28b2585fb1d871b45c05"
    "6fe0c8590e0d39c28bc6041b7f00739b";

static const char *KEY_D =
    "2a617955e5432641d7615e51040b42ce568187deb86f64b0ead0c3fb2b576a794b370336a6b2e9db70b66910172abdb9"
    "449c132a5c2a0921cfa136f971ee9737d0a7421b4e4447eb41591d6ba012c3b2efa840db513ee58a2b68b919ea47c52b"
    "79d2e802951218663112fb8b9110ecb631b14c2672d74d564c1a099d24c0657e55620817e6a34c4cf11feaf1eccfc6c3"
    "166fbf616deae5e38eda63bcc3f3ad41cb98178d961386c7ad335d8e9ed3555f0b5e6583e011d4af3aee6c26a02d3ba8"
    "3730bcb56841e85ef981ba90f13a1b5da9da38ac6e536e0cd5fabd9d98f7de5e571df72c4a91f39c1d0fd1ecca359cf2"
    "e053f074385058c6af49f80f08aa9be1";

static const char *KEY_P =
    "d4e9cb08b9e83b84a5feecc25db310b770d3e4c359881e7b2eb04947e482dd4b7f1fa9279a54546134683bcab7fd636a"
    "e8d7b947a5b9474186aa5ae4f0319e5b9e725861fdb412197d88a9405b19e2358ba1071415a03bde021a6c32bacd4226"
    "e3af1b9b6f640c7c17e309733f9fc99e0f9755bfadfd4d90f76b183f98b13683";

static const char *KEY_Q =
    "c8b86956866c8b08777c3c488d6b50472efe787ccd779a46dfa89ab042fea7c5f9552962edb15296cfd70f9ede20996e"
    "edb0a649f4d52af8d06ab5b0890e9f6fe7547d036338398bc8a08a566edf50f846e929fa32c2a471b82c915fe72ed0df"
    "f4826c65246c152215d6311c2b5d9be7b5da976e8eebafa5bf0ed474c4b60309";

/* with_primes: also fill in p, q, dp, dq and qinv, which enables the CRT path of the private key */
static void load_test_key(rsa_private_key *key, int with_primes)
{
    rsa_private_init(key);
    bi_from_hex(&key->n, KEY_N);
    bi_set_u32(&key->e, RSA_PUBLIC_EXPONENT);
    bi_from_hex(&key->d, KEY_D);
    if (with_primes) {
        bigint one, p1, q1;
        bi_init(&one);
        bi_init(&p1);
        bi_init(&q1);
        bi_set_u32(&one, 1);
        bi_from_hex(&key->p, KEY_P);
        bi_from_hex(&key->q, KEY_Q);
        bi_sub(&p1, &key->p, &one);
        bi_sub(&q1, &key->q, &one);
        bi_mod(&key->dp, &key->d, &p1);
        bi_mod(&key->dq, &key->d, &q1);
        bi_modinv(&key->qinv, &key->q, &key->p);
        bi_free(&one);
        bi_free(&p1);
        bi_free(&q1);
    }
}

#endif
