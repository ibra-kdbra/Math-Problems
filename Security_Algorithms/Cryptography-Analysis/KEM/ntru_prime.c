/* Streamlined NTRU Prime (sntrup761), the NTRU-family KEM available in liboqs. */
#include <oqs/oqs.h>

#include "kem.h"

static const char *const algorithms[] = {
    OQS_KEM_alg_ntruprime_sntrup761,    /* NIST security category 2 */
};

int main(int argc, char **argv) {
    return kem_benchmark_main(argc, argv, "NTRU_Prime.csv", algorithms, sizeof algorithms / sizeof algorithms[0]);
}
