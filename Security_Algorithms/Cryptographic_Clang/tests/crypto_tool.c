/* SPDX-License-Identifier: MIT
 * crypto_tool: exposes the library to the differential tests.
 *
 *   crypto_tool batch                         one operation per line on stdin, one result per line
 *   crypto_tool sha256 FILE                   hex digest
 *   crypto_tool hmac KEYHEX FILE              hex HMAC-SHA-256
 *   crypto_tool cmac KEYHEX FILE              hex AES-CMAC
 *   crypto_tool cbc-encrypt KEYHEX IVHEX IN OUT
 *   crypto_tool cbc-decrypt KEYHEX IVHEX IN OUT
 *   crypto_tool oaep-encrypt NHEX EHEX LABELHEX IN OUT          RSA-OAEP (SHA-256), random seed
 *   crypto_tool oaep-decrypt NHEX EHEX DHEX LABELHEX IN OUT [PHEX QHEX]    with p and q: through the CRT
 *
 * Batch operations (byte strings and numbers in hex, "-" for an empty byte string):
 *   sha256 M | hmac K M | cmac K M | cbcenc K IV M | cbcdec K IV C
 *   add A B | sub A B | mul A B | div A B | shl A BITS | shr A BITS | gcd A B | modinv A M
 *   modexp B E M | modexps B E M | prime N | dec A | fromdec DIGITS
 *   sign N D M | signcrt N D P Q M | verify N E M S | keygen BITS
 *   oaepenc N E M LABEL SEED | oaepdec N E D C LABEL | oaepdeccrt N E D P Q C LABEL | mgf1 SEED LENGTH
 *   textenc M N E | textdec C N D          (decimal strings in and out; errors are named)
 * Results are hex (div: "q r"; dec: decimal; prime and verify: 1 or 0), or "error" / "none". */
#define _POSIX_C_SOURCE 200809L /* getline, open, fdopen */
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include "../src/bigint.h"
#include "../src/cbc.h"
#include "../src/cmac.h"
#include "../src/hmac.h"
#include "../src/oaep.h"
#include "../src/rsa.h"
#include "../src/sha256.h"

static int parse_bytes(const char *hex, uint8_t **out, size_t *len)
{
    *len = 0;
    *out = malloc(strlen(hex) / 2 + 1);
    if (*out == NULL)
        return -1;
    if (strcmp(hex, "-") == 0)
        return 0;
    const size_t n = strlen(hex);
    if (n % 2 != 0)
        return -1;
    for (size_t i = 0; i < n; i += 2) {
        unsigned value;
        if (sscanf(hex + i, "%2x", &value) != 1)
            return -1;
        (*out)[(*len)++] = (uint8_t)value;
    }
    return 0;
}

static void print_bytes(const uint8_t *data, size_t len)
{
    for (size_t i = 0; i < len; i++)
        printf("%02x", data[i]);
    if (len == 0)
        putchar('-');
    putchar('\n');
}

static void print_number(const bigint *a)
{
    char *hex = bi_to_hex(a);
    puts(hex);
    free(hex);
}

static uint8_t *read_file(const char *path, size_t *len)
{
    FILE *f = fopen(path, "rb");
    if (f == NULL)
        return NULL;
    size_t cap = 4096;
    uint8_t *data = malloc(cap);
    *len = 0;
    for (size_t got; data != NULL && (got = fread(data + *len, 1, cap - *len, f)) > 0;) {
        *len += got;
        if (*len == cap) {
            uint8_t *grown = realloc(data, cap *= 2);
            if (grown == NULL)
                free(data);
            data = grown;
        }
    }
    fclose(f);
    return data;
}

/* A new file is private (0600): it may hold a decrypted message. */
static int write_file(const char *path, const uint8_t *data, size_t len)
{
    const int fd = open(path, O_WRONLY | O_CREAT | O_TRUNC, 0600);
    if (fd < 0)
        return -1;
    FILE *f = fdopen(fd, "wb");
    if (f == NULL) {
        close(fd);
        return -1;
    }
    const int ok = fwrite(data, 1, len, f) == len;
    return fclose(f) == 0 && ok ? 0 : -1;
}

/* One batch line; words[0] is the operation. */
static void run(char **words, int count)
{
    const char *op = words[0];
    uint8_t *a = NULL, *b = NULL, *c = NULL;
    size_t alen = 0, blen = 0, clen = 0;
    bigint x, y, z, w;
    bi_init(&x);
    bi_init(&y);
    bi_init(&z);
    bi_init(&w);

#define NEED(n)                  \
    if (count != (n) + 1) {      \
        puts("error");           \
        goto done;               \
    }
    if (strcmp(op, "sha256") == 0) {
        NEED(1);
        uint8_t digest[SHA256_DIGEST_SIZE];
        parse_bytes(words[1], &a, &alen);
        sha256(a, alen, digest);
        print_bytes(digest, sizeof digest);
    } else if (strcmp(op, "hmac") == 0) {
        NEED(2);
        uint8_t tag[HMAC_SHA256_SIZE];
        parse_bytes(words[1], &a, &alen);
        parse_bytes(words[2], &b, &blen);
        hmac_sha256(a, alen, b, blen, tag);
        print_bytes(tag, sizeof tag);
    } else if (strcmp(op, "cmac") == 0) {
        NEED(2);
        uint8_t tag[AES_CMAC_SIZE];
        parse_bytes(words[1], &a, &alen);
        parse_bytes(words[2], &b, &blen);
        if (aes_cmac(a, alen, b, blen, tag) == 0)
            print_bytes(tag, sizeof tag);
        else
            puts("error");
    } else if (strcmp(op, "cbcenc") == 0 || strcmp(op, "cbcdec") == 0) {
        NEED(3);
        parse_bytes(words[1], &a, &alen);
        parse_bytes(words[2], &b, &blen);
        parse_bytes(words[3], &c, &clen);
        uint8_t *out = malloc(AES_CBC_OUTPUT_LEN(clen));
        size_t out_len = 0;
        int status = -1;
        if (blen == AES_BLOCK_SIZE && op[3] == 'e') {
            status = aes_cbc_encrypt(a, alen, b, c, clen, out);
            out_len = AES_CBC_OUTPUT_LEN(clen);
        } else if (blen == AES_BLOCK_SIZE) {
            status = aes_cbc_decrypt(a, alen, b, c, clen, out, &out_len);
        }
        if (status == 0)
            print_bytes(out, out_len);
        else
            puts("error");
        free(out);
    } else if (strcmp(op, "add") == 0 || strcmp(op, "sub") == 0 || strcmp(op, "mul") == 0 ||
               strcmp(op, "div") == 0 || strcmp(op, "gcd") == 0 || strcmp(op, "modinv") == 0) {
        NEED(2);
        if (bi_from_hex(&x, words[1]) != 0 || bi_from_hex(&y, words[2]) != 0) {
            puts("error");
        } else if (op[0] == 'a') {
            bi_add(&z, &x, &y);
            print_number(&z);
        } else if (op[0] == 's') {
            if (bi_sub(&z, &x, &y) == 0)
                print_number(&z);
            else
                puts("negative");
        } else if (op[0] == 'm' && op[1] == 'u') {
            bi_mul(&z, &x, &y);
            print_number(&z);
        } else if (op[0] == 'd') {
            if (bi_divmod(&z, &w, &x, &y) != 0) {
                puts("error");
            } else {
                char *q = bi_to_hex(&z), *r = bi_to_hex(&w);
                printf("%s %s\n", q, r);
                free(q);
                free(r);
            }
        } else if (op[0] == 'g') {
            bi_gcd(&z, &x, &y);
            print_number(&z);
        } else {
            if (bi_modinv(&z, &x, &y) == 0)
                print_number(&z);
            else
                puts("none");
        }
    } else if (strcmp(op, "shl") == 0 || strcmp(op, "shr") == 0) {
        NEED(2);
        bi_from_hex(&x, words[1]);
        const size_t bits = (size_t)strtoul(words[2], NULL, 10);
        if (op[2] == 'l')
            bi_shl(&z, &x, bits);
        else
            bi_shr(&z, &x, bits);
        print_number(&z);
    } else if (strcmp(op, "modexp") == 0 || strcmp(op, "modexps") == 0) {
        NEED(3);
        bi_from_hex(&x, words[1]);
        bi_from_hex(&y, words[2]);
        bi_from_hex(&w, words[3]);
        const int status = op[6] == 's' ? bi_modexp_secret(&z, &x, &y, &w) : bi_modexp(&z, &x, &y, &w);
        if (status == 0)
            print_number(&z);
        else
            puts("error");
    } else if (strcmp(op, "prime") == 0) {
        NEED(1);
        bi_from_hex(&x, words[1]);
        printf("%d\n", bi_is_probable_prime(&x, 20));
    } else if (strcmp(op, "dec") == 0) {
        NEED(1);
        bi_from_hex(&x, words[1]);
        char *text = bi_to_dec(&x);
        puts(text);
        free(text);
    } else if (strcmp(op, "fromdec") == 0) {
        NEED(1);
        if (bi_from_dec(&x, words[1]) == 0)
            print_number(&x);
        else
            puts("error");
    } else if (strcmp(op, "sign") == 0 || strcmp(op, "verify") == 0) {
        const int signing = op[0] == 's';
        NEED(signing ? 3 : 4);
        rsa_private_key key;
        rsa_public_key pub;
        rsa_private_init(&key);
        rsa_public_init(&pub);
        bi_from_hex(&key.n, words[1]);
        parse_bytes(words[3], &a, &alen);
        if (signing) {
            uint8_t sig[RSA_MAX_BYTES];
            bi_set_u32(&key.e, RSA_PUBLIC_EXPONENT);
            bi_from_hex(&key.d, words[2]);
            const int len = rsa_sign_sha256(&key, a, alen, sig, sizeof sig);
            if (len > 0)
                print_bytes(sig, (size_t)len);
            else
                puts("error");
        } else {
            bi_copy(&pub.n, &key.n);
            bi_from_hex(&pub.e, words[2]);
            parse_bytes(words[4], &b, &blen);
            printf("%d\n", rsa_verify_sha256(&pub, a, alen, b, blen));
        }
        rsa_private_free(&key);
        rsa_public_free(&pub);
    } else if (strcmp(op, "signcrt") == 0 || strcmp(op, "oaepdeccrt") == 0 || strcmp(op, "oaepdec") == 0) {
        /* private key operations on keys with and without the CRT parameters */
        const int crt = op[strlen(op) - 1] == 't';
        const int signing = op[0] == 's';
        NEED(signing ? 5 : (crt ? 7 : 5));
        rsa_private_key key;
        rsa_private_init(&key);
        bi_from_hex(&key.n, words[1]);
        if (signing) {
            bi_set_u32(&key.e, RSA_PUBLIC_EXPONENT);
            bi_from_hex(&key.d, words[2]);
            bi_from_hex(&key.p, words[3]);
            bi_from_hex(&key.q, words[4]);
        } else {
            bi_from_hex(&key.e, words[2]);
            bi_from_hex(&key.d, words[3]);
            if (crt) {
                bi_from_hex(&key.p, words[4]);
                bi_from_hex(&key.q, words[5]);
            }
        }
        if (crt || signing) {
            bigint one, p1, q1;
            bi_init(&one);
            bi_init(&p1);
            bi_init(&q1);
            bi_set_u32(&one, 1);
            bi_sub(&p1, &key.p, &one);
            bi_sub(&q1, &key.q, &one);
            bi_mod(&key.dp, &key.d, &p1);
            bi_mod(&key.dq, &key.d, &q1);
            bi_modinv(&key.qinv, &key.q, &key.p);
            bi_free(&one);
            bi_free(&p1);
            bi_free(&q1);
        }
        if (signing) {
            parse_bytes(words[5], &a, &alen);
            uint8_t sig[RSA_MAX_BYTES];
            const int len = rsa_sign_sha256(&key, a, alen, sig, sizeof sig);
            if (len > 0)
                print_bytes(sig, (size_t)len);
            else
                puts("error");
        } else {
            const int base = crt ? 6 : 4;
            parse_bytes(words[base], &a, &alen);
            parse_bytes(words[base + 1], &b, &blen);
            uint8_t out[RSA_MAX_BYTES];
            const int len = rsa_oaep_decrypt(&key, a, alen, b, blen, out, sizeof out);
            if (len >= 0)
                print_bytes(out, (size_t)len);
            else
                puts("error");
        }
        rsa_private_free(&key);
    } else if (strcmp(op, "oaepenc") == 0) {
        NEED(5);
        rsa_public_key pub;
        rsa_public_init(&pub);
        bi_from_hex(&pub.n, words[1]);
        bi_from_hex(&pub.e, words[2]);
        parse_bytes(words[3], &a, &alen);
        parse_bytes(words[4], &b, &blen);
        parse_bytes(words[5], &c, &clen);
        uint8_t out[RSA_MAX_BYTES];
        const int len = clen == SHA256_DIGEST_SIZE
                            ? rsa_oaep_encrypt_with_seed(&pub, a, alen, b, blen, c, out, sizeof out)
                            : -1;
        if (len > 0)
            print_bytes(out, (size_t)len);
        else
            puts("error");
        rsa_public_free(&pub);
    } else if (strcmp(op, "mgf1") == 0) {
        NEED(2);
        parse_bytes(words[1], &a, &alen);
        const size_t length = (size_t)strtoul(words[2], NULL, 10);
        uint8_t *mask = malloc(length + 1);
        rsa_mgf1_sha256(a, alen, mask, length);
        print_bytes(mask, length);
        free(mask);
    } else if (strcmp(op, "textenc") == 0 || strcmp(op, "textdec") == 0) {
        NEED(3);
        char *result = NULL;
        const int status = op[4] == 'e' ? rsa_encrypt(words[1], words[2], words[3], &result)
                                         : rsa_decrypt(words[1], words[2], words[3], &result);
        if (status == 0)
            puts(result);
        else
            puts(status == RSA_TEXTBOOK_TOO_LARGE ? "too-large" : "error");
        free(result);
    } else if (strcmp(op, "keygen") == 0) {
        NEED(1);
        rsa_private_key key;
        rsa_private_init(&key);
        if (rsa_generate(&key, (unsigned)strtoul(words[1], NULL, 10)) != 0) {
            puts("error");
        } else {
            const bigint *parts[] = {&key.n, &key.e, &key.d, &key.p, &key.q};
            for (int i = 0; i < 5; i++) {
                char *hex = bi_to_hex(parts[i]);
                printf("%s%s", i ? " " : "", hex);
                free(hex);
            }
            putchar('\n');
        }
        rsa_private_free(&key);
    } else {
        puts("error");
    }
#undef NEED
done:
    free(a);
    free(b);
    free(c);
    bi_free(&x);
    bi_free(&y);
    bi_free(&z);
    bi_free(&w);
}

static int batch(void)
{
    char *line = NULL;
    size_t cap = 0;
    while (getline(&line, &cap, stdin) != -1) {
        char *words[10];
        int count = 0;
        for (char *word = strtok(line, " \t\r\n"); word != NULL && count < 10; word = strtok(NULL, " \t\r\n"))
            words[count++] = word;
        if (count > 0)
            run(words, count);
        fflush(stdout);
    }
    free(line);
    return 0;
}

int main(int argc, char **argv)
{
    if (argc == 2 && strcmp(argv[1], "batch") == 0)
        return batch();

    size_t len = 0, key_len = 0, iv_len = 0;
    uint8_t *key = NULL, *iv = NULL;
    if (argc == 3 && strcmp(argv[1], "sha256") == 0) {
        uint8_t *data = read_file(argv[2], &len), digest[SHA256_DIGEST_SIZE];
        if (data == NULL)
            return 1;
        sha256(data, len, digest);
        print_bytes(digest, sizeof digest);
        free(data);
        return 0;
    }
    if (argc == 4 && (strcmp(argv[1], "hmac") == 0 || strcmp(argv[1], "cmac") == 0)) {
        uint8_t *data = read_file(argv[3], &len), tag[32];
        if (data == NULL || parse_bytes(argv[2], &key, &key_len) != 0)
            return 1;
        int status = 0;
        if (argv[1][0] == 'h') {
            hmac_sha256(key, key_len, data, len, tag);
            print_bytes(tag, HMAC_SHA256_SIZE);
        } else if ((status = aes_cmac(key, key_len, data, len, tag)) == 0) {
            print_bytes(tag, AES_CMAC_SIZE);
        }
        free(data);
        free(key);
        return status == 0 ? 0 : 1;
    }
    if (argc == 6 && (strcmp(argv[1], "cbc-encrypt") == 0 || strcmp(argv[1], "cbc-decrypt") == 0)) {
        uint8_t *data = read_file(argv[4], &len);
        if (data == NULL || parse_bytes(argv[2], &key, &key_len) != 0 || parse_bytes(argv[3], &iv, &iv_len) != 0 ||
            iv_len != AES_BLOCK_SIZE)
            return 1;
        uint8_t *out = malloc(AES_CBC_OUTPUT_LEN(len));
        size_t out_len = AES_CBC_OUTPUT_LEN(len);
        const int status = strcmp(argv[1], "cbc-encrypt") == 0 ? aes_cbc_encrypt(key, key_len, iv, data, len, out)
                                                               : aes_cbc_decrypt(key, key_len, iv, data, len, out, &out_len);
        const int written = status == 0 && write_file(argv[5], out, out_len) == 0;
        free(out);
        free(data);
        free(key);
        free(iv);
        return written ? 0 : 1;
    }
    if ((argc == 7 && strcmp(argv[1], "oaep-encrypt") == 0) ||
        ((argc == 8 || argc == 10) && strcmp(argv[1], "oaep-decrypt") == 0)) {
        const int encrypting = argv[1][5] == 'e';
        const int label_at = encrypting ? 4 : 5;
        uint8_t *data = read_file(argv[label_at + 1], &len), *label = NULL;
        size_t label_len = 0;
        rsa_private_key priv;
        rsa_public_key pub;
        rsa_private_init(&priv);
        rsa_public_init(&pub);
        int ok = data != NULL && parse_bytes(argv[label_at], &label, &label_len) == 0 &&
                 bi_from_hex(&pub.n, argv[2]) == 0 && bi_from_hex(&pub.e, argv[3]) == 0;
        uint8_t out[RSA_MAX_BYTES];
        int out_len = -1;
        if (ok && encrypting) {
            out_len = rsa_oaep_encrypt(&pub, data, len, label, label_len, out, sizeof out);
        } else if (ok) {
            bi_copy(&priv.n, &pub.n);
            bi_copy(&priv.e, &pub.e);
            ok = bi_from_hex(&priv.d, argv[4]) == 0;
            if (ok && argc == 10) {
                bigint one, p1, q1;
                bi_init(&one);
                bi_init(&p1);
                bi_init(&q1);
                bi_set_u32(&one, 1);
                ok = bi_from_hex(&priv.p, argv[8]) == 0 && bi_from_hex(&priv.q, argv[9]) == 0;
                bi_sub(&p1, &priv.p, &one);
                bi_sub(&q1, &priv.q, &one);
                bi_mod(&priv.dp, &priv.d, &p1);
                bi_mod(&priv.dq, &priv.d, &q1);
                bi_modinv(&priv.qinv, &priv.q, &priv.p);
                bi_free(&one);
                bi_free(&p1);
                bi_free(&q1);
            }
            if (ok)
                out_len = rsa_oaep_decrypt(&priv, data, len, label, label_len, out, sizeof out);
        }
        const int written = ok && out_len >= 0 && write_file(argv[label_at + 2], out, (size_t)out_len) == 0;
        free(data);
        free(label);
        rsa_private_free(&priv);
        rsa_public_free(&pub);
        return written ? 0 : 1;
    }
    fputs("usage: crypto_tool batch | sha256 FILE | hmac KEYHEX FILE | cmac KEYHEX FILE |\n"
          "       cbc-encrypt KEYHEX IVHEX IN OUT | cbc-decrypt KEYHEX IVHEX IN OUT |\n"
          "       oaep-encrypt NHEX EHEX LABELHEX IN OUT | oaep-decrypt NHEX EHEX DHEX LABELHEX IN OUT [PHEX QHEX]\n",
          stderr);
    return 2;
}
