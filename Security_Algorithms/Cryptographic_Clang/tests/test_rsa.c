/* SPDX-License-Identifier: MIT
 * RSA: PKCS#1 v1.5 / SHA-256 signatures against OpenSSL, the raw RSA functions against Python's pow(),
 * PEM export against OpenSSL, and freshly generated keys.
 *
 * The 2048-bit test key was made with `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048`
 * (OpenSSL 3.0.13) and exists only as a test vector. The signatures are the output of
 * `openssl dgst -sha256 -sign key.pem`; PKCS#1 v1.5 signing is deterministic, so rsa_sign_sha256 must
 * reproduce them byte for byte. PUBLIC_PEM is `openssl pkey -in key.pem -pubout`, and PRIVATE_PEM_SHA256
 * the SHA-256 of `openssl rsa -in key.pem -traditional` (the PKCS#1 form). */
#include "../src/rsa.h"
#include "../src/sha256.h"
#include "../src/sign.h"
#include "test_key.h"
#include "testing.h"

static const char *SIG_ABC =
    "252adcd0851d60c64353b5ae34e54903fe3cf4c27c2e9ae79109887fc4c796d3e22b4a6f562c66e6a559f56714e5b127"
    "81ca1187801cbe33490e055b6963723ff7697d43c1cdb0d2daa8f216e35b9c0c24fbdb835de0d98dbda5e0879eb990fa"
    "0d0f69e3a4337990cee0a838aa54215aebcf1df88b8372cd3d989890aa153dfe218f7eadd1be0a6fa905d3f5d4d727ef"
    "6840d9fb1f8f8bf9036eab42dfa27c0a52333f1d091d1513cdb059b070bde3a6ba22cc043ad9810330ec917bbbaf04f4"
    "795e89c8c0535cb17d3cf136737b2d01e2b48ca9549bf0d84678d217e54d24452e98bee0e64da5e5ffa20534f3945a1a"
    "a15b869a8d3eb03bd7b039a3ae32399a";

static const char *SIG_FOX =
    "51c477e636a5a43c0fc62708669740381b8437cbf3367f3f3e0e9dd6abff81372b78774593002cb272fb723f10ae93fe"
    "8dbd79ad14c91cf8949f6391ba24a692c96063353283d24b61cb5daec27b9c358fd788e9abc9b91485029d27211cba45"
    "103e1159ec864480ac2e68f33af4093f999c5dee5ba40e03c16300106b9d8e2f78b800dc2987f9bab042adc350665e00"
    "4ee0f97d135a7307ef58f278bc3a38d715c33486731da5a7797474ca0811da8b7ee581bfb27e771d04b381a07652458d"
    "3fef32fb46250c79094e4f7bb25a0b34733a3ea22c5348df9214e6542da3c452386fde61797a54d9f6a279d8fd6bd7c4"
    "2a32d49e6feb471fc6914182a60bcb9b";

static const char *SIG_EMPTY =
    "1067a76e68a5913db9876c230e4faabb48c515aef145bdd9a9401ae3e187232dac8d8731974601f84090ea55a73726a0"
    "e1134bd9d925681e8744eef4e90978553154ce5f2ba87d24cce369e92be40943cbc5d8aebc23b24301ed796b81159a5d"
    "f3f8df6b9f3a0b07ac3e84691bffe56a626dd58174472bef7f41b173de4aba352588790f237b33bf4c66db254a3470af"
    "ef669af79e635998ef5f12e1c354b5d52227e6adac798b7c81ef419f20568f8fc317a95b6ff43b97f3b8063f287ba08e"
    "709108392eb77aeba1387649de2c3590505aa9f0a723708576bcb41222ef49bb4f331e73eb4474e767d5a5d765daf10b"
    "78b9f778dbd0f17d4753e99d055a614d";

static const char *PUBLIC_PEM =
    "-----BEGIN PUBLIC KEY-----\n"
    "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEApvAGRJogfSNSXfHxU60E\n"
    "u5ypt+8EniDui03eJhYifl1UWnK/QJ3P6EhoCjGMRptXhfmoRefhTv3jbX/XRUU5\n"
    "2/5is1KRy7g6+v1dh8Mq/Hy+WU+aW8yHatPS5Q1/8vGeEKdu1hK4afyDueim3Df4\n"
    "+F/hcKfhr1DtOEnxZqoDa2pB1/TyshYbBtAxVk6lWhJiEfDLvldhBdIJ4mSeM0Sb\n"
    "pb9i3mI+biuWfzN9S47SwDvsOBHPTAzXnDkSxgGlQQn3BIuIV8LU+rIS35AiL+jW\n"
    "fMYTM2eSBhIjC7oLVV9yBEoq8lP//R8oslhfsdhxtFwFb+DIWQ4NOcKLxgQbfwBz\n"
    "mwIDAQAB\n"
    "-----END PUBLIC KEY-----\n";

static const char *PRIVATE_PEM_SHA256 = "55019b6c169e2c1abbd915dd26e259100680dfafc858499474b563374cb20b0f";

/* Python: pow(0x123456789abcdef0123456789abcdef, 65537, n) */
static const char *RAW_INPUT = "123456789abcdef0123456789abcdef";
static const char *RAW_OUTPUT =
    "a4e654904dd4c8af5a9cd401bdbab51d253b8f8dd81369513eb77dc847967898f19852b5f5e3c038155a4eb3638cd17f"
    "0ebe3b9af0a4c5cca1405b23ce75e289a4d9125be0ec31eb6904fcd83a6cbbd90dac0126c909472507d6b338a363b432"
    "2645578fab9348ec40004002d249d364a119ec75c1447bc71d35d969ec1e731cd7216c6d7f580041d9ffbd629a8731a1"
    "35ac503f5ec3dfb684766d97f0c18a293c34b0cef35240da8ddce327cde116ce464140e941afacbd2d6762a18f59795f"
    "26b009b90805a3ea3aec83ffcd1a90670d1da293abb55dd36862a9d51d1eb7945f42a0aaf891309241c3db9894e098b5"
    "d37400abade1c1ea091511452257f8aa";

static const char *FOX = "The quick brown fox jumps over the lazy dog";

static void known_signatures(void)
{
    rsa_private_key key;
    rsa_public_key pub;
    load_test_key(&key, 0);
    rsa_public_init(&pub);
    rsa_public_from_private(&pub, &key);
    uint8_t sig[RSA_MAX_BYTES], expected[256];
    int len;

    len = rsa_sign_sha256(&key, "abc", 3, sig, sizeof sig);
    check(len == 256 && equals_hex(sig, 256, SIG_ABC), "sign(\"abc\") equals the OpenSSL signature");
    len = rsa_sign_sha256(&key, FOX, strlen(FOX), sig, sizeof sig);
    check(len == 256 && equals_hex(sig, 256, SIG_FOX), "sign(fox) equals the OpenSSL signature");
    len = rsa_sign_sha256(&key, NULL, 0, sig, sizeof sig);
    check(len == 256 && equals_hex(sig, 256, SIG_EMPTY), "sign(empty message) equals the OpenSSL signature");

    unhex(SIG_ABC, expected, sizeof expected);
    check(rsa_verify_sha256(&pub, "abc", 3, expected, 256) == 1, "verify accepts OpenSSL's signature of \"abc\"");
    check(rsa_verify_sha256(&pub, "abd", 3, expected, 256) == 0, "verify rejects it for another message");
    check(rsa_verify_sha256(&pub, "ab", 2, expected, 256) == 0, "verify rejects it for a truncated message");
    check(rsa_verify_sha256(&pub, "abc", 3, expected, 255) == 0, "verify rejects a signature of the wrong length");
    int rejected = 0;
    for (int bit = 0; bit < 2048; bit += 97) {
        expected[bit / 8] ^= (uint8_t)(1u << (bit % 8));
        rejected += rsa_verify_sha256(&pub, "abc", 3, expected, 256) == 0;
        expected[bit / 8] ^= (uint8_t)(1u << (bit % 8));
    }
    check(rejected == 22, "verify rejects the signature with any one of 22 bits flipped (%d rejected)", rejected);
    memset(sig, 0xFF, 256);
    check(rsa_verify_sha256(&pub, "abc", 3, sig, 256) == 0, "verify rejects a signature >= n");
    check(rsa_sign_sha256(&key, "abc", 3, sig, 255) == -1, "sign refuses a buffer shorter than the modulus");

    /* a signature of the right hash but with PS too short (a classic forgery format) is rejected:
     * build EM = 00 01 FF 00 DigestInfo H 00..00 and "sign" it with the private key */
    uint8_t em[256];
    memset(em, 0, sizeof em);
    em[1] = 0x01;
    em[2] = 0xFF;
    static const uint8_t prefix[] = {0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01,
                                     0x65, 0x03, 0x04, 0x02, 0x01, 0x05, 0x00, 0x04, 0x20};
    memcpy(em + 4, prefix, sizeof prefix);
    sha256("abc", 3, em + 4 + sizeof prefix);
    bigint m, s;
    bi_init(&m);
    bi_init(&s);
    bi_from_bytes(&m, em, sizeof em);
    rsa_private_raw(&key, &s, &m);
    bi_to_bytes(&s, sig, 256);
    check(rsa_verify_sha256(&pub, "abc", 3, sig, 256) == 0, "verify rejects a block with garbage after the hash");
    bi_free(&m);
    bi_free(&s);

    rsa_private_free(&key);
    rsa_public_free(&pub);
}

static void raw_rsa(void)
{
    rsa_private_key key;
    rsa_public_key pub;
    load_test_key(&key, 0);
    rsa_public_init(&pub);
    rsa_public_from_private(&pub, &key);
    bigint m, c, back, expected;
    bi_init(&m);
    bi_init(&c);
    bi_init(&back);
    bi_init(&expected);
    bi_from_hex(&m, RAW_INPUT);
    bi_from_hex(&expected, RAW_OUTPUT);
    check(rsa_public_raw(&pub, &c, &m) == 0 && bi_cmp(&c, &expected) == 0, "m^e mod n equals Python's pow()");
    check(rsa_private_raw(&key, &back, &c) == 0 && bi_cmp(&back, &m) == 0, "c^d mod n gives m back");
    check(rsa_public_raw(&pub, &c, &pub.n) == -1 && rsa_private_raw(&key, &c, &pub.n) == -1,
          "inputs >= n are refused");
    bi_free(&m);
    bi_free(&c);
    bi_free(&back);
    bi_free(&expected);
    rsa_private_free(&key);
    rsa_public_free(&pub);
}

/* The private operation with the CRT parameters, with blinding and with the final check. */
static void crt_and_blinding(void)
{
    rsa_private_key plain, crt;
    rsa_public_key pub;
    load_test_key(&plain, 0);
    load_test_key(&crt, 1);
    rsa_public_init(&pub);
    rsa_public_from_private(&pub, &crt);
    uint8_t sig[RSA_MAX_BYTES], expected[256];

    int len = rsa_sign_sha256(&crt, "abc", 3, sig, sizeof sig);
    check(len == 256 && equals_hex(sig, 256, SIG_ABC), "signing through the CRT path equals OpenSSL's signature");
    len = rsa_sign_sha256(&crt, FOX, strlen(FOX), sig, sizeof sig);
    check(len == 256 && equals_hex(sig, 256, SIG_FOX), "the same for the fox sentence");
    unhex(SIG_ABC, expected, sizeof expected);
    len = sign(&crt, "abc", 3, sig, sizeof sig);
    check(len == 256 && memcmp(sig, expected, 256) == 0 && verify(&pub, "abc", 3, sig, 256) == 1 &&
              verify(&pub, "abd", 3, sig, 256) == 0,
          "sign() and verify() are the SHA-256 PKCS#1 v1.5 functions");

    /* the edge values: 0, 1 and n - 1 (d is odd, so (n-1)^d = n-1) are fixed points */
    bigint x, a, b, one;
    bi_init(&x);
    bi_init(&a);
    bi_init(&b);
    bi_init(&one);
    bi_set_u32(&one, 1);
    int edges = 1;
    for (int which = 0; which < 3; which++) {
        if (which == 0)
            bi_set_u32(&x, 0);
        else if (which == 1)
            bi_set_u32(&x, 1);
        else
            bi_sub(&x, &crt.n, &one);
        edges &= rsa_private_raw(&crt, &a, &x) == 0 && bi_cmp(&a, &x) == 0;
    }
    check(edges, "0, 1 and n-1 come back unchanged");

    /* random inputs: CRT and plain exponentiation agree, and so does a repeated call (blinding
     * draws a new random factor each time but the result is a function of the input) */
    int agree = 1;
    for (int i = 0; i < 6; i++) {
        bi_random_bits(&x, 2040);
        bi_add(&x, &x, &one);
        const int s1 = rsa_private_raw(&crt, &a, &x), s2 = rsa_private_raw(&plain, &b, &x);
        agree &= s1 == 0 && s2 == 0 && bi_cmp(&a, &b) == 0;
        rsa_private_raw(&crt, &b, &x);
        agree &= bi_cmp(&a, &b) == 0;
        /* and the result really is x^d: raising it to e gives x back */
        rsa_public_raw(&pub, &b, &a);
        agree &= bi_cmp(&b, &x) == 0;
    }
    check(agree, "CRT, plain and repeated private operations agree on random inputs");

    /* rsa_mod_exp is the secret-exponent exponentiation */
    bigint r1, r2;
    bi_init(&r1);
    bi_init(&r2);
    bi_set_u32(&x, 12345);
    check(rsa_mod_exp(&r1, &x, &crt.d, &crt.n) == 0 && bi_modexp_secret(&r2, &x, &crt.d, &crt.n) == 0 &&
              bi_cmp(&r1, &r2) == 0 && rsa_mod_exp(&r1, &x, &crt.d, &one) == -1,
          "rsa_mod_exp equals bi_modexp_secret and refuses a modulus of 1");
    bi_free(&r1);
    bi_free(&r2);

    /* a fault in the CRT computation must not produce output: damage dp and the result is refused */
    bi_set_u32(&x, 424242);
    bi_set_u32(&b, 0);
    bi_add(&crt.dp, &crt.dp, &one);
    check(rsa_private_raw(&crt, &a, &x) == -1 && bi_is_zero(&b) && rsa_sign_sha256(&crt, "abc", 3, sig, sizeof sig) == -1,
          "a corrupted CRT parameter makes the private operation fail instead of leaking a factor");
    /* p q != n: the CRT parameters are ignored and the plain exponent is used */
    bi_sub(&crt.dp, &crt.dp, &one);
    bi_add(&crt.q, &crt.q, &one);
    check(rsa_sign_sha256(&crt, "abc", 3, sig, sizeof sig) == 256 && equals_hex(sig, 256, SIG_ABC),
          "inconsistent p and q are ignored");

    /* a key with only n and d (no e) still works: it just cannot be blinded or checked */
    rsa_private_key bare;
    rsa_private_init(&bare);
    bi_copy(&bare.n, &plain.n);
    bi_copy(&bare.d, &plain.d);
    check(rsa_sign_sha256(&bare, "abc", 3, sig, sizeof sig) == 256 && equals_hex(sig, 256, SIG_ABC),
          "a key with n and d only signs");
    rsa_private_free(&bare);

    bi_free(&x);
    bi_free(&a);
    bi_free(&b);
    bi_free(&one);
    rsa_private_free(&plain);
    rsa_private_free(&crt);
    rsa_public_free(&pub);
}

static void pem_export(void)
{
    rsa_private_key key;
    rsa_public_key pub;
    load_test_key(&key, 1);
    rsa_public_init(&pub);
    rsa_public_from_private(&pub, &key);
    char *text = rsa_public_key_pem(&pub);
    check(strcmp(text, PUBLIC_PEM) == 0, "public key PEM equals `openssl pkey -pubout`");
    free(text);
    text = rsa_private_key_pem(&key);
    uint8_t digest[SHA256_DIGEST_SIZE];
    sha256(text, strlen(text), digest);
    check(equals_hex(digest, sizeof digest, PRIVATE_PEM_SHA256), "private key PEM equals `openssl rsa -traditional`");
    free(text);
    rsa_private_free(&key);

    load_test_key(&key, 0);
    check(rsa_private_key_pem(&key) == NULL, "no private PEM without p and q");
    rsa_private_free(&key);
    rsa_public_free(&pub);
}

static void generated_key(unsigned bits)
{
    rsa_private_key key;
    rsa_public_key pub;
    rsa_private_init(&key);
    rsa_public_init(&pub);
    if (rsa_generate(&key, bits) != 0) {
        check(0, "%u-bit key generation", bits);
        return;
    }
    rsa_public_from_private(&pub, &key);

    bigint t, one, p1, q1, g, lambda;
    bi_init(&t);
    bi_init(&one);
    bi_init(&p1);
    bi_init(&q1);
    bi_init(&g);
    bi_init(&lambda);
    bi_set_u32(&one, 1);
    bi_mul(&t, &key.p, &key.q);
    check(bi_cmp(&t, &key.n) == 0 && bi_bits(&key.n) == bits && bi_cmp_u32(&key.e, 65537) == 0,
          "%u-bit key: n = p q has exactly %u bits, e = 65537", bits, bits);
    check(bi_is_probable_prime(&key.p, 20) == 1 && bi_is_probable_prime(&key.q, 20) == 1 &&
              bi_bits(&key.p) == bits / 2 && bi_bits(&key.q) == bits / 2,
          "%u-bit key: p and q are primes of %u bits", bits, bits / 2);
    bi_sub(&p1, &key.p, &one);
    bi_sub(&q1, &key.q, &one);
    bi_gcd(&g, &p1, &q1);
    bi_mul(&lambda, &p1, &q1);
    bi_divmod(&lambda, NULL, &lambda, &g);
    bi_mulmod(&t, &key.e, &key.d, &lambda);
    check(bi_cmp_u32(&t, 1) == 0 && bi_bits(&key.d) > bits / 2,
          "%u-bit key: e d = 1 mod lcm(p - 1, q - 1) and d > 2^(bits/2)", bits);
    bi_mulmod(&t, &key.qinv, &key.q, &key.p);
    int crt = bi_cmp_u32(&t, 1) == 0;
    bi_mod(&t, &key.d, &p1);
    crt &= bi_cmp(&t, &key.dp) == 0;
    bi_mod(&t, &key.d, &q1);
    crt &= bi_cmp(&t, &key.dq) == 0;
    check(crt, "%u-bit key: dp, dq and qinv are consistent", bits);

    uint8_t sig[RSA_MAX_BYTES];
    const int len = rsa_sign_sha256(&key, "hello", 5, sig, sizeof sig);
    check(len == (int)bits / 8 && rsa_verify_sha256(&pub, "hello", 5, sig, (size_t)len) == 1 &&
              rsa_verify_sha256(&pub, "hellO", 5, sig, (size_t)len) == 0,
          "%u-bit key: sign and verify", bits);
    char *pem = rsa_private_key_pem(&key);
    check(pem != NULL && strncmp(pem, "-----BEGIN RSA PRIVATE KEY-----\n", 32) == 0, "%u-bit key: PEM export", bits);
    free(pem);

    bi_free(&t);
    bi_free(&one);
    bi_free(&p1);
    bi_free(&q1);
    bi_free(&g);
    bi_free(&lambda);
    rsa_private_free(&key);
    rsa_public_free(&pub);
}

int main(void)
{
    known_signatures();
    raw_rsa();
    crt_and_blinding();
    pem_export();
    generated_key(512);
    generated_key(1024);
    rsa_private_key key;
    rsa_private_init(&key);
    check(rsa_generate(&key, 256) == -1 && rsa_generate(&key, 1025) == -1, "unsupported key sizes are refused");
    rsa_private_free(&key);
    return finish("RSA");
}
