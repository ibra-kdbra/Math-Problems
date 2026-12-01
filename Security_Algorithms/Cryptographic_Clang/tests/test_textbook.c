/* SPDX-License-Identifier: MIT
 * Textbook RSA on decimal strings: rsa_encrypt and rsa_decrypt, with their input validation. */
#include <stdlib.h>
#include <string.h>

#include "../src/rsa.h"
#include "test_key.h"
#include "testing.h"

/* Runs rsa_encrypt (decrypt = 0) or rsa_decrypt on the strings and returns the status; the result
 * text, if any, is copied into out. */
static int run(int decrypt, const char *text, const char *n, const char *key, char *out, size_t size)
{
    char *result = NULL;
    const int status = decrypt ? rsa_decrypt(text, n, key, &result) : rsa_encrypt(text, n, key, &result);
    check_quiet((status == 0) == (result != NULL), "result is set exactly when the call succeeds (%s)",
                rsa_textbook_error(status));
    out[0] = '\0';
    if (result != NULL) {
        snprintf(out, size, "%s", result);
        free(result);
    }
    return status;
}

static void small_keys(void)
{
    char out[64];
    /* the textbook example: p = 61, q = 53, n = 3233, e = 17, d = 2753 */
    check(run(0, "65", "3233", "17", out, sizeof out) == 0 && strcmp(out, "2790") == 0, "65^17 mod 3233 = 2790");
    check(run(1, "2790", "3233", "2753", out, sizeof out) == 0 && strcmp(out, "65") == 0, "2790^2753 mod 3233 = 65");
    int all = 1;
    for (int m = 0; m < 3233; m += 7) {
        char text[16], back[16];
        snprintf(text, sizeof text, "%d", m);
        char cipher[16];
        all &= run(0, text, "3233", "17", cipher, sizeof cipher) == 0 &&
               run(1, cipher, "3233", "2753", back, sizeof back) == 0 && strcmp(back, text) == 0;
    }
    check(all, "every 7th message below 3233 survives a round trip");

    check(run(0, "0", "3233", "17", out, sizeof out) == 0 && strcmp(out, "0") == 0, "0 encrypts to 0");
    check(run(0, "1", "3233", "17", out, sizeof out) == 0 && strcmp(out, "1") == 0, "1 encrypts to 1");
    check(run(0, "3232", "3233", "17", out, sizeof out) == 0 && strcmp(out, "3232") == 0, "n-1 encrypts to n-1 (odd e)");
    check(run(0, "000065", "03233", "0017", out, sizeof out) == 0 && strcmp(out, "2790") == 0,
          "leading zeros are accepted");
    /* a short message with a small exponent is just an integer root: no modular reduction happens */
    check(run(0, "10", "3233", "2", out, sizeof out) == 0 && strcmp(out, "100") == 0, "10^2 mod 3233 = 100");
}

static void validation(void)
{
    char out[64];
    check(run(0, "3233", "3233", "17", out, sizeof out) == RSA_TEXTBOOK_TOO_LARGE, "message equal to n is refused");
    check(run(0, "99999", "3233", "17", out, sizeof out) == RSA_TEXTBOOK_TOO_LARGE, "message above n is refused");
    check(run(1, "3233", "3233", "17", out, sizeof out) == RSA_TEXTBOOK_TOO_LARGE, "ciphertext equal to n is refused");
    const char *bad[] = {"", "-5", "+5", " 5", "5 ", "1 2", "0x10", "12a", "1e3", "5.0", "\n"};
    int refused = 1;
    for (size_t i = 0; i < sizeof bad / sizeof bad[0]; i++) {
        refused &= run(0, bad[i], "3233", "17", out, sizeof out) == RSA_TEXTBOOK_BAD_NUMBER;
        refused &= run(0, "5", bad[i], "17", out, sizeof out) == RSA_TEXTBOOK_BAD_NUMBER;
        refused &= run(0, "5", "3233", bad[i], out, sizeof out) == RSA_TEXTBOOK_BAD_NUMBER;
        refused &= run(1, bad[i], "3233", "17", out, sizeof out) == RSA_TEXTBOOK_BAD_NUMBER;
    }
    check(refused, "empty strings, signs, spaces, hex, exponents and letters are refused in every argument");

    check(run(0, "5", "3234", "17", out, sizeof out) == RSA_TEXTBOOK_BAD_MODULUS, "an even modulus is refused");
    check(run(0, "0", "1", "17", out, sizeof out) == RSA_TEXTBOOK_BAD_MODULUS, "the modulus 1 is refused");
    check(run(0, "0", "0", "17", out, sizeof out) == RSA_TEXTBOOK_BAD_MODULUS, "the modulus 0 is refused");
    check(run(0, "1", "2", "1", out, sizeof out) == RSA_TEXTBOOK_BAD_MODULUS, "the modulus 2 is refused");
    check(run(0, "5", "3233", "0", out, sizeof out) == RSA_TEXTBOOK_BAD_EXPONENT, "the exponent 0 is refused");
    check(run(0, "5", "3233", "000", out, sizeof out) == RSA_TEXTBOOK_BAD_EXPONENT, "the exponent 000 is refused");
    check(run(0, "2", "3", "1", out, sizeof out) == 0 && strcmp(out, "2") == 0, "the smallest valid modulus, 3, works");

    char *result = (char *)1;
    check(rsa_encrypt(NULL, "3233", "17", &result) == RSA_TEXTBOOK_NULL_ARGUMENT && result == NULL,
          "NULL message: refused, result cleared");
    check(rsa_encrypt("5", NULL, "17", &result) == RSA_TEXTBOOK_NULL_ARGUMENT, "NULL modulus is refused");
    check(rsa_decrypt("5", "3233", NULL, &result) == RSA_TEXTBOOK_NULL_ARGUMENT, "NULL exponent is refused");
    check(rsa_encrypt("5", "3233", "17", NULL) == RSA_TEXTBOOK_NULL_ARGUMENT, "NULL result pointer is refused");

    /* length limit: 2500 digits are fine, 2501 are not */
    char *digits = malloc(RSA_TEXTBOOK_MAX_DIGITS + 2);
    memset(digits, '7', RSA_TEXTBOOK_MAX_DIGITS + 1);
    digits[RSA_TEXTBOOK_MAX_DIGITS + 1] = '\0';
    check(rsa_encrypt(digits, "3233", "17", &result) == RSA_TEXTBOOK_BAD_NUMBER && result == NULL,
          "a message of %d digits is refused", RSA_TEXTBOOK_MAX_DIGITS + 1);
    digits[RSA_TEXTBOOK_MAX_DIGITS] = '\0';
    check(rsa_encrypt("5", digits, "3", &result) == 0, "a modulus of %d digits is accepted", RSA_TEXTBOOK_MAX_DIGITS);
    free(result);
    free(digits);

    check(strlen(rsa_textbook_error(RSA_TEXTBOOK_TOO_LARGE)) > 10 && strcmp(rsa_textbook_error(0), "ok") == 0 &&
              strlen(rsa_textbook_error(-99)) > 5,
          "every status has a message");
}

/* The 2048-bit test key, with the numbers converted to decimal: textbook RSA equals the raw RSA
 * functions on bigints. */
static void big_key(void)
{
    rsa_private_key key;
    load_test_key(&key, 0);
    char *n = bi_to_dec(&key.n), *d = bi_to_dec(&key.d), *e = bi_to_dec(&key.e);
    rsa_public_key pub;
    rsa_public_init(&pub);
    rsa_public_from_private(&pub, &key);

    bigint m, c;
    bi_init(&m);
    bi_init(&c);
    int equal = 1, back = 1;
    for (int i = 0; i < 4; i++) {
        bi_random_bits(&m, 1000 + 300 * (size_t)i);
        rsa_public_raw(&pub, &c, &m);
        char *m_text = bi_to_dec(&m), *c_text = bi_to_dec(&c);
        char *ours = NULL, *plain = NULL;
        equal &= rsa_encrypt(m_text, n, e, &ours) == 0 && ours != NULL && strcmp(ours, c_text) == 0;
        back &= rsa_decrypt(c_text, n, d, &plain) == 0 && plain != NULL && strcmp(plain, m_text) == 0;
        free(m_text);
        free(c_text);
        free(ours);
        free(plain);
    }
    check(equal, "2048-bit encryption equals rsa_public_raw");
    check(back, "2048-bit decryption returns the message");
    bi_free(&m);
    bi_free(&c);
    free(n);
    free(d);
    free(e);
    rsa_public_free(&pub);
    rsa_private_free(&key);
}

int main(void)
{
    small_keys();
    validation();
    big_key();
    return finish("textbook RSA");
}
