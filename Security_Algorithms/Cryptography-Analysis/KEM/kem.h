#ifndef CRYPTOGRAPHY_ANALYSIS_KEM_H
#define CRYPTOGRAPHY_ANALYSIS_KEM_H

#include <stddef.h>

/*
 * KEM + DEM benchmark (hybrid encryption as in RFC 9180 / ISO 18033-2):
 *   keygen  - OQS_KEM_keypair
 *   encaps  - OQS_KEM_encaps: ciphertext and shared secret for the public key
 *   decaps  - OQS_KEM_decaps: shared secret from the ciphertext and the secret key
 *   dem_encrypt / dem_decrypt (per message) - HKDF-SHA256 of the shared secret gives an AES-256-GCM key;
 *     the message is encrypted under a random 96-bit nonce and the 128-bit tag is checked on decryption.
 * Each repetition checks that both shared secrets agree, that decryption returns the whole message,
 * and that a ciphertext with one modified byte is rejected.
 *
 * `algorithms` are liboqs algorithm names; those this liboqs build does not enable are skipped.
 * Returns the exit status for main(): 0, 1 if a check failed, 2 on a usage or output error.
 */
int kem_benchmark_main(int argc, char **argv, const char *default_output, const char *const *algorithms,
                       size_t algorithm_count);

#endif
