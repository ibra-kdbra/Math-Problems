/* ML-DSA (FIPS 204), standardised from CRYSTALS-Dilithium. Current liboqs (0.16.0) no longer has the
   round-3 Dilithium parameter sets; they are benchmarked too when an older liboqs still provides them. */
#include <oqs/oqs.h>

#include "signature.h"

static const char *const algorithms[] = {
    OQS_SIG_alg_ml_dsa_44,      /* NIST security category 2 */
    OQS_SIG_alg_ml_dsa_65,      /* category 3 */
    OQS_SIG_alg_ml_dsa_87,      /* category 5 */
#if defined(OQS_SIG_alg_dilithium_2)
    OQS_SIG_alg_dilithium_2,
    OQS_SIG_alg_dilithium_3,
    OQS_SIG_alg_dilithium_5,
#endif
};

int main(int argc, char **argv) {
    return signature_benchmark_main(argc, argv, "CRYSTALS_Dilithium.csv", algorithms,
                                    sizeof algorithms / sizeof algorithms[0]);
}
