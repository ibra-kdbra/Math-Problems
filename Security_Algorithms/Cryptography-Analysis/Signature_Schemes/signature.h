#ifndef CRYPTOGRAPHY_ANALYSIS_SIGNATURE_H
#define CRYPTOGRAPHY_ANALYSIS_SIGNATURE_H

#include <stddef.h>

/*
 * Signature benchmark: keygen (OQS_SIG_keypair), then sign and verify each of the three messages
 * (32, 230 and 766 bytes, signed in full). Each repetition checks that the signature verifies and that
 * a modified message and a modified signature are both rejected.
 *
 * `algorithms` are liboqs algorithm names; those this liboqs build does not enable are skipped.
 * Returns the exit status for main(): 0, 1 if a check failed, 2 on a usage or output error.
 */
int signature_benchmark_main(int argc, char **argv, const char *default_output, const char *const *algorithms,
                             size_t algorithm_count);

#endif
