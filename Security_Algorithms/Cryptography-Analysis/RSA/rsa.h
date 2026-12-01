#ifndef CRYPTOGRAPHY_ANALYSIS_RSA_H
#define CRYPTOGRAPHY_ANALYSIS_RSA_H

#include <stddef.h>

/*
 * RSA benchmark with the OpenSSL 3 EVP API: keygen (EVP_PKEY_Q_keygen, e = 65537), then RSA-OAEP
 * (SHA-256, MGF1-SHA-256) encryption and decryption of each message that fits (at most k - 66 bytes for
 * a k-byte modulus). Keys stay in memory. Each repetition checks that decryption returns the message and
 * that a modified ciphertext is rejected.
 * Returns the exit status for main(): 0, 1 if a check failed, 2 on a usage or output error.
 */
int rsa_benchmark_main(int argc, char **argv, const char *default_output, const unsigned int *key_bits,
                       size_t key_count);

#endif
