/* ML-KEM (FIPS 203) and the round-3 CRYSTALS-Kyber submission it was standardised from. */
#include <oqs/oqs.h>

#include "kem.h"

static const char *const algorithms[] = {
    OQS_KEM_alg_ml_kem_512,     /* NIST security category 1 */
    OQS_KEM_alg_ml_kem_768,     /* category 3 */
    OQS_KEM_alg_ml_kem_1024,    /* category 5 */
    OQS_KEM_alg_kyber_512,
    OQS_KEM_alg_kyber_768,
    OQS_KEM_alg_kyber_1024,
};

int main(int argc, char **argv) {
    return kem_benchmark_main(argc, argv, "Kyber.csv", algorithms, sizeof algorithms / sizeof algorithms[0]);
}
