#include <oqs/oqs.h>
#include "signature.h"
#include "../utils.h"

#define DILITHIUM_SIGNATURE_VARIANTS_NUMBER 3

int main() {
    // Run performance analysis for different signature algorithms
    // Newer liboqs releases replaced the round-3 Dilithium parameter sets with the
    // standardised ML-DSA (FIPS 204), which descends from them.
    const char *signature_algs[DILITHIUM_SIGNATURE_VARIANTS_NUMBER] = {
#if defined(OQS_SIG_alg_dilithium_2)
            OQS_SIG_alg_dilithium_2,
            OQS_SIG_alg_dilithium_3,
            OQS_SIG_alg_dilithium_5,
#else
            OQS_SIG_alg_ml_dsa_44,
            OQS_SIG_alg_ml_dsa_65,
            OQS_SIG_alg_ml_dsa_87,
#endif
    };

    // Test algorithms with every message of different sizes
    for (size_t i = 0; i < DILITHIUM_SIGNATURE_VARIANTS_NUMBER; i++) {
        puts("Short message");
        run_signature_scheme_performance_analysis(signature_algs[i], short_message);
        puts("Medium message");
        run_signature_scheme_performance_analysis(signature_algs[i], medium_message);
        puts("Long message");
        run_signature_scheme_performance_analysis(signature_algs[i], long_message);
    }
}

