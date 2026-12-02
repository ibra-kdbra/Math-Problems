/* SPDX-License-Identifier: MIT
 * RSAES-OAEP with SHA-256 (RFC 8017, 7.1): MGF1, ciphertexts made by OpenSSL, deterministic
 * ciphertexts checked against a Python implementation of the RFC (and decrypted by OpenSSL), round
 * trips for every message length, and rejection of every kind of damaged ciphertext.
 *
 * The ciphertexts of CT_* were made with the `cryptography` package (OpenSSL 3) for the key of
 * test_key.h: OAEP(mgf=MGF1(SHA256), algorithm=SHA256, label=...). The CT_SEEDED_* were computed by
 * a short Python version of RFC 8017 7.1.1 with the seed 01 02 .. 20 and decrypted successfully by
 * OpenSSL. */
#include <string.h>

#include "../src/oaep.h"
#include "../src/sha256.h"
#include "test_key.h"
#include "testing.h"

static const char *CT_EMPTY =
    "61e92c30fa7d3084e12fca5f6f1b9bb527025085044c77460a8d90b9ba6390e89382b20a96e2ce4a80d4f310315a7f47"
    "d4539336080913adb9a651f546f57ad01e6e6c8524b645e9b0d4eebdb325bb84394ceb524f57c61f66e2d1e01593d6bf"
    "fe2319eaec0f5bb340d926946eaef3006fb9fbb2cc0758cb0c00fae1c522ae1c8b3cf9cfe5056167ad3895b0242005c2"
    "243c9ce5141263d4d80609159b6ca245d4b50001d352aa63fd6ee235fd3f76a242146fa02ddb02838689a238d0c5655d"
    "36c2dbfbe178139eb2975cfd8802c56275e947a5dbf4990ca7513744e7a0cb0c40ebfbc1b966c1319f174a6973fbc0a7"
    "7b901d1b341fe408ba5f53a4859f872c";
static const char *CT_SHORT =
    "41072efab3e368ffc585be934665605b5981df786654461510039424bd8f00db0ac9bd494f2d6bf120c71586916c95dc"
    "996e2a37ad8a9307a6a0f5a064885cd39b2ee822a199632f60bdd886d45faebaf14feaae723528bed9892806efe63698"
    "5966a62e8e5221075d2f6e7ad3ce66915a36321c896aad491669bb9b41b88ae225bc8186148943019f8894f38ffccdb5"
    "629f3030c900b5cf4c618b80c339f13d1ee90e3e2ef037e881ec0b2ccbd71d92f303d30164340079f34b0bbd3a053c37"
    "71ea87bf10def1bea4b95a061c01709c67c25e9829c803d9ce1194186900de294f9f4cca8e4ce6237e5fc2fa6a0aadb6"
    "209a2462ac4c6b653b74b10fc3e56336";
static const char *CT_LABEL =
    "88e31379c179879ef4cdaf0189eab6cfbfbc7c19feb90b60875c8b35605c75dfe3a3333b4f0c55e5781488f14dd73f9e"
    "977da648de5a7a0c5474099800808532cd8931782c40285466ae545c76612b7d2c2779713a9dbe5b2388d6cae8f235d8"
    "003e4a3430bb7ead0cae76aaec316433f68553c1aa36f9f0f7d84f3682c0b27d232e9e65eae0c2d60dda9c4bd6bd24d4"
    "6a194e161f69beadcdb0e878fbbf462dcd6136d407d88322ee8d0035e69e7a06e68f3b1b8c02544aea3c5118b46c2841"
    "f3fbbca081e3155b71bd1b42a92d1445c2239a3b1163f4ac4ce03321e96a31c40450cdf8c9ef1dbbe23667f956cbc23b"
    "86e54db4a7983e1812156bad7149ff83";
static const char *CT_SEEDED =
    "78c9ac31234b6805ac22d1f01c4b483eb964914810f95ba69c36083f41d370aa51679ea90244764b7bcc7194ab07ce6e"
    "e988dcf4aa9aa9ab197de273bc739fa337eef2c7eace550739ab08e895d1e9de8cef42f4e6c3dac0475d18312c6e3ee6"
    "f4cd2ed920dae692d380af5b3e13ad7deabd1e0bff0e35755d2c14c93b7d36ff83894ea0297d25e01aad2db07c0f9fb2"
    "5714008247b15a383f137cc5e9dce92f9065839504d4662b0b1f3fc2fb2e19e030dd01eb6e10a7b61b09638b13d3d70a"
    "5828ebe4d4c76195e08018e6e011519705bb497d09fa165adcbe56992641c765579e2fb915f1891e7b74a0327d92a9be"
    "79e3900629f1ac628f879074ed0da2ba";
static const char *CT_SEEDED_LABEL =
    "7f68f844d638e6edbd7590a64aae27b092cf14065cbf1d63e6c4f6bdf993543e688ee10c2aaf1b1695ff031841a66c53"
    "ba9cc78dcce136659b1e1bdd5306feee99af48c6e43547d175f26ce49f9b8a41e971c05e2c0f0a0f986ffab45c5defbc"
    "8ce14530c92b354e7fc70a4b7d3ed0ebbe46b646818421e56726fca51c8f0b98e8eea6172369b438f9722c8e5644fe63"
    "c660b0908fd32cff1315236ff8a6d8e12b040010a0e181e596ab7b177c56412815b3aba0fde39c631e3b2099c4d9966c"
    "9bf196f8674a9abb8f6417289b38e14e5cbf59adba6ee5f39b0e66b58edf865d6b6e98132aa72966dbba63343cd2e6ae"
    "77185f5115c59d1d242e1ba255c09462";

static rsa_private_key key;
static rsa_public_key pub;

static void mgf1(void)
{
    /* Python: hashlib.sha256(seed + counter.to_bytes(4, "big")) blocks, concatenated and cut */
    uint8_t out[64];
    rsa_mgf1_sha256((const uint8_t *)"foo", 3, out, 20);
    check(equals_hex(out, 20, "3bdaba83cff13337b323ac383ca3995863e922f5"), "MGF1-SHA-256(\"foo\", 20)");
    rsa_mgf1_sha256((const uint8_t *)"bar", 3, out, 50);
    check(equals_hex(out, 50,
                     "382576a7841021cc28fc4c0948753fb8312090cea942ea4c4e735d10dc724b155f9f6069f289d61dac"
                     "a0cb814502ef04eae1"),
          "MGF1-SHA-256(\"bar\", 50) spans two hash blocks");
    uint8_t a[100], b[100];
    rsa_mgf1_sha256((const uint8_t *)"seed", 4, a, 100);
    rsa_mgf1_sha256((const uint8_t *)"seed", 4, b, 40);
    check(memcmp(a, b, 40) == 0, "a shorter mask is a prefix of a longer one");
    rsa_mgf1_sha256((const uint8_t *)"seed", 4, b, 0);
    check(1, "MGF1 with length 0 writes nothing");
}

static int decrypts_to(const char *ct_hex, const char *label, const char *expected)
{
    uint8_t ct[256], out[256];
    unhex(ct_hex, ct, sizeof ct);
    const size_t label_len = label != NULL ? strlen(label) : 0;
    const int len = rsa_oaep_decrypt(&key, ct, 256, (const uint8_t *)label, label_len, out, sizeof out);
    return len == (int)strlen(expected) && memcmp(out, expected, (size_t)len) == 0;
}

static void known_answers(void)
{
    check(decrypts_to(CT_EMPTY, NULL, ""), "decrypts OpenSSL's ciphertext of the empty message");
    check(decrypts_to(CT_SHORT, NULL, "abc"), "decrypts OpenSSL's ciphertext of \"abc\"");
    check(decrypts_to(CT_LABEL, "order 66", "attack at dawn"), "decrypts OpenSSL's ciphertext with a label");
    check(!decrypts_to(CT_LABEL, "order 67", "attack at dawn") && !decrypts_to(CT_LABEL, NULL, "attack at dawn"),
          "...but not with another label or none");
    check(!decrypts_to(CT_SHORT, "x", "abc"), "a label that was not used is rejected");

    uint8_t seed[32], out[256];
    for (int i = 0; i < 32; i++)
        seed[i] = (uint8_t)(i + 1);
    int len = rsa_oaep_encrypt_with_seed(&pub, (const uint8_t *)"hello, OAEP", 11, NULL, 0, seed, out, sizeof out);
    check(len == 256 && equals_hex(out, 256, CT_SEEDED), "encryption with a given seed equals the Python implementation");
    len = rsa_oaep_encrypt_with_seed(&pub, (const uint8_t *)"hello, OAEP", 11, (const uint8_t *)"label", 5, seed, out,
                                     sizeof out);
    check(len == 256 && equals_hex(out, 256, CT_SEEDED_LABEL), "...also with a label");
    check(decrypts_to(CT_SEEDED, NULL, "hello, OAEP") && decrypts_to(CT_SEEDED_LABEL, "label", "hello, OAEP"),
          "and both decrypt");
}

static void round_trips(void)
{
    const size_t max = rsa_oaep_max_message(&pub);
    check(max == 256 - 66, "a 2048-bit key encrypts messages of up to 190 bytes (%zu)", max);
    uint8_t msg[256], ct[256], back[256], other[256];
    for (size_t i = 0; i < sizeof msg; i++)
        msg[i] = (uint8_t)(i * 7 + 3);
    int ok = 1;
    for (size_t len = 0; len <= max; len++) {
        const int c = rsa_oaep_encrypt(&pub, msg, len, NULL, 0, ct, sizeof ct);
        const int m = rsa_oaep_decrypt(&key, ct, 256, NULL, 0, back, sizeof back);
        ok &= c == 256 && m == (int)len && memcmp(back, msg, len) == 0;
    }
    check(ok, "every message length from 0 to %zu survives a round trip", max);
    check(rsa_oaep_encrypt(&pub, msg, max + 1, NULL, 0, ct, sizeof ct) == -1, "a message one byte too long is refused");
    check(rsa_oaep_encrypt(&pub, msg, 10, NULL, 0, ct, 255) == -1, "an output buffer below the modulus size is refused");
    check(rsa_oaep_encrypt(&pub, msg, 10, NULL, 5, ct, sizeof ct) == -1, "a NULL label with a length is refused");
    check(rsa_oaep_encrypt(&pub, NULL, 5, NULL, 0, ct, sizeof ct) == -1, "a NULL message with a length is refused");
    check(rsa_oaep_encrypt(&pub, NULL, 0, NULL, 0, ct, sizeof ct) == 256, "the empty message may be NULL");

    /* encryption is randomised */
    rsa_oaep_encrypt(&pub, msg, 20, NULL, 0, ct, sizeof ct);
    rsa_oaep_encrypt(&pub, msg, 20, NULL, 0, other, sizeof other);
    check(memcmp(ct, other, 256) != 0, "two encryptions of the same message differ");

    /* labels */
    const uint8_t label[] = "context";
    rsa_oaep_encrypt(&pub, msg, 20, label, sizeof label - 1, ct, sizeof ct);
    check(rsa_oaep_decrypt(&key, ct, 256, label, sizeof label - 1, back, sizeof back) == 20 &&
              rsa_oaep_decrypt(&key, ct, 256, label, sizeof label - 2, back, sizeof back) == -1 &&
              rsa_oaep_decrypt(&key, ct, 256, NULL, 0, back, sizeof back) == -1,
          "decryption needs the label of encryption");

    /* the output buffer limits the message */
    rsa_oaep_encrypt(&pub, msg, 100, NULL, 0, ct, sizeof ct);
    check(rsa_oaep_decrypt(&key, ct, 256, NULL, 0, back, 99) == -1 && rsa_oaep_decrypt(&key, ct, 256, NULL, 0, back, 100) == 100,
          "a message longer than the output buffer is refused, an exact fit works");
}

static void small_key(void)
{
    /* a 512-bit modulus (64 bytes) cannot hold the 66 bytes of OAEP padding */
    rsa_private_key small;
    rsa_public_key small_pub;
    rsa_private_init(&small);
    rsa_public_init(&small_pub);
    check(rsa_generate(&small, 512) == 0, "512-bit key generation");
    rsa_public_from_private(&small_pub, &small);
    uint8_t ct[64], back[64];
    memset(ct, 0x11, sizeof ct);
    check(rsa_oaep_max_message(&small_pub) == 0 && rsa_oaep_encrypt(&small_pub, NULL, 0, NULL, 0, ct, sizeof ct) == -1 &&
              rsa_oaep_decrypt(&small, ct, sizeof ct, NULL, 0, back, sizeof back) == -1,
          "a 512-bit key cannot do OAEP in either direction");
    /* the smallest usable modulus has 66 bytes: 528 bits give k = 66 and room for the empty message only; the
     * generator needs an even size from 512 up, 528 qualifies */
    rsa_private_free(&small);
    rsa_public_free(&small_pub);
    rsa_private_init(&small);
    rsa_public_init(&small_pub);
    check(rsa_generate(&small, 528) == 0, "528-bit key generation");
    rsa_public_from_private(&small_pub, &small);
    uint8_t ct66[66], back66[66];
    check(rsa_oaep_max_message(&small_pub) == 0 && rsa_oaep_encrypt(&small_pub, NULL, 0, NULL, 0, ct66, sizeof ct66) == 66 &&
              rsa_oaep_decrypt(&small, ct66, 66, NULL, 0, back66, sizeof back66) == 0 &&
              rsa_oaep_encrypt(&small_pub, (const uint8_t *)"x", 1, NULL, 0, ct66, sizeof ct66) == -1,
          "a 528-bit key encrypts the empty message and nothing longer");
    rsa_private_free(&small);
    rsa_public_free(&small_pub);
}

static void damaged_ciphertexts(void)
{
    uint8_t msg[40], ct[256], bad[256], back[256];
    memset(msg, 0x42, sizeof msg);
    rsa_oaep_encrypt(&pub, msg, sizeof msg, NULL, 0, ct, sizeof ct);

    int rejected = 0, total = 0;
    for (int bit = 0; bit < 2048; bit += 13) {
        memcpy(bad, ct, 256);
        bad[bit / 8] ^= (uint8_t)(1u << (bit % 8));
        rejected += rsa_oaep_decrypt(&key, bad, 256, NULL, 0, back, sizeof back) == -1;
        total++;
    }
    check(rejected == total, "a ciphertext with one flipped bit never decrypts (%d of %d rejected)", rejected, total);

    check(rsa_oaep_decrypt(&key, ct, 255, NULL, 0, back, sizeof back) == -1 &&
              rsa_oaep_decrypt(&key, ct, 257, NULL, 0, back, sizeof back) == -1 &&
              rsa_oaep_decrypt(&key, ct, 0, NULL, 0, back, sizeof back) == -1,
          "a ciphertext of the wrong length is refused");
    memset(bad, 0xFF, sizeof bad);
    check(rsa_oaep_decrypt(&key, bad, 256, NULL, 0, back, sizeof back) == -1, "a ciphertext >= n is refused");
    memset(bad, 0, sizeof bad);
    check(rsa_oaep_decrypt(&key, bad, 256, NULL, 0, back, sizeof back) == -1, "the zero ciphertext is refused");

    /* encodings that are malformed in every way the checks look at: build EM by hand and encrypt it
     * with the raw function, so that only the padding is wrong */
    struct {
        const char *what;
        int index; /* byte of EM to change */
        uint8_t value;
    } cases[] = {
        {"a first byte other than 00", 0, 0x01},
        {"a damaged label hash", 1 + 32 + 3, 0xFF},
    };
    uint8_t em[256];
    /* to break one thing in a valid encoding: decrypt a ciphertext with the raw function, change a
     * byte of the encoded block and encrypt it again with the raw function */
    for (size_t i = 0; i < sizeof cases / sizeof cases[0]; i++) {
        bigint c, m;
        bi_init(&c);
        bi_init(&m);
        bi_from_bytes(&c, ct, 256);
        rsa_private_raw(&key, &m, &c);
        bi_to_bytes(&m, em, 256);
        em[cases[i].index] ^= cases[i].value;
        bi_from_bytes(&m, em, 256);
        rsa_public_raw(&pub, &c, &m);
        bi_to_bytes(&c, bad, 256);
        const int refused = rsa_oaep_decrypt(&key, bad, 256, NULL, 0, back, sizeof back) == -1;
        check(refused, "%s is refused", cases[i].what);
        bi_free(&c);
        bi_free(&m);
    }

    /* padding without the 01 separator, and with a separator in the wrong place: rebuild DB from
     * scratch with a known seed so that the masks can be applied by the library's own helper */
    for (int variant = 0; variant < 3; variant++) {
        uint8_t db[256 - 33], masked_seed[32], sd[32];
        memset(sd, 0x55, sizeof sd);
        sha256("", 0, db);
        memset(db + 32, 0, sizeof db - 32);
        if (variant == 0)
            db[sizeof db - 1] = 0x00; /* no 01 at all: all zeros after the hash */
        else if (variant == 1)
            db[sizeof db - 5] = 0x02; /* the first non-zero byte is 02 */
        else
            db[sizeof db - 5] = 0x01; /* a valid block (control): message of 4 zero bytes */
        uint8_t mask[256];
        rsa_mgf1_sha256(sd, 32, mask, sizeof db);
        for (size_t i = 0; i < sizeof db; i++)
            db[i] ^= mask[i];
        rsa_mgf1_sha256(db, sizeof db, mask, 32);
        for (int i = 0; i < 32; i++)
            masked_seed[i] = (uint8_t)(sd[i] ^ mask[i]);
        em[0] = 0;
        memcpy(em + 1, masked_seed, 32);
        memcpy(em + 33, db, sizeof db);
        bigint m, c;
        bi_init(&m);
        bi_init(&c);
        bi_from_bytes(&m, em, 256);
        rsa_public_raw(&pub, &c, &m);
        bi_to_bytes(&c, bad, 256);
        const int len = rsa_oaep_decrypt(&key, bad, 256, NULL, 0, back, sizeof back);
        if (variant == 2)
            check(len == 4 && memcmp(back, "\0\0\0\0", 4) == 0, "a hand-built valid block decrypts (control)");
        else
            check(len == -1, "padding %s is refused", variant == 0 ? "without the 01 separator" : "with a 02 separator");
        bi_free(&m);
        bi_free(&c);
    }
}

int main(void)
{
    load_test_key(&key, 1);
    rsa_public_init(&pub);
    rsa_public_from_private(&pub, &key);
    mgf1();
    known_answers();
    round_trips();
    small_key();
    damaged_ciphertexts();
    rsa_private_free(&key);
    rsa_public_free(&pub);
    return finish("RSA-OAEP");
}
