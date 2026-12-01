/* SPDX-License-Identifier: MIT
 * Textbook RSA on decimal strings (see rsa.h): input validation and the two modular powers. */
#include <stdlib.h>
#include <string.h>

#include "rsa.h"

const char *rsa_textbook_error(int code)
{
    switch (code) {
    case RSA_TEXTBOOK_OK:
        return "ok";
    case RSA_TEXTBOOK_NULL_ARGUMENT:
        return "a required argument is missing";
    case RSA_TEXTBOOK_BAD_NUMBER:
        return "not a decimal number (1 to 2500 digits, no sign or spaces)";
    case RSA_TEXTBOOK_BAD_MODULUS:
        return "the modulus must be odd and at least 3";
    case RSA_TEXTBOOK_BAD_EXPONENT:
        return "the exponent must be at least 1";
    case RSA_TEXTBOOK_TOO_LARGE:
        return "the message must be smaller than the modulus";
    default:
        return "unknown error";
    }
}

/* Parses 1..RSA_TEXTBOOK_MAX_DIGITS decimal digits. */
static int parse(bigint *out, const char *text)
{
    if (text == NULL)
        return RSA_TEXTBOOK_NULL_ARGUMENT;
    const size_t len = strlen(text);
    if (len == 0 || len > RSA_TEXTBOOK_MAX_DIGITS || bi_from_dec(out, text) != 0)
        return RSA_TEXTBOOK_BAD_NUMBER;
    return RSA_TEXTBOOK_OK;
}

/* result = base^exponent mod n for the three decimal strings. */
static int power(const char *base_text, const char *n_text, const char *exp_text, char **result)
{
    if (result == NULL)
        return RSA_TEXTBOOK_NULL_ARGUMENT;
    *result = NULL;
    bigint base, n, exponent, out;
    bi_init(&base);
    bi_init(&n);
    bi_init(&exponent);
    bi_init(&out);

    int status = parse(&base, base_text);
    if (status == RSA_TEXTBOOK_OK)
        status = parse(&n, n_text);
    if (status == RSA_TEXTBOOK_OK)
        status = parse(&exponent, exp_text);
    if (status == RSA_TEXTBOOK_OK && (!bi_is_odd(&n) || bi_cmp_u32(&n, 3) < 0))
        status = RSA_TEXTBOOK_BAD_MODULUS;
    if (status == RSA_TEXTBOOK_OK && bi_is_zero(&exponent))
        status = RSA_TEXTBOOK_BAD_EXPONENT;
    if (status == RSA_TEXTBOOK_OK && bi_cmp(&base, &n) >= 0)
        status = RSA_TEXTBOOK_TOO_LARGE;
    if (status == RSA_TEXTBOOK_OK) {
        /* the exponent may be a private key: use the exponentiation whose operations do not depend on its bits */
        if (rsa_mod_exp(&out, &base, &exponent, &n) != 0)
            status = RSA_TEXTBOOK_BAD_MODULUS;
        else
            *result = bi_to_dec(&out);
    }
    bi_free(&base);
    bi_free(&n);
    bi_free(&exponent);
    bi_free(&out);
    return status;
}

int rsa_encrypt(const char *message, const char *n, const char *e, char **result)
{
    return power(message, n, e, result);
}

int rsa_decrypt(const char *ciphertext, const char *n, const char *d, char **result)
{
    return power(ciphertext, n, d, result);
}
