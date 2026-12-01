/* Falcon (FN-DSA, NTRU lattices). */
#include <oqs/oqs.h>

#include "signature.h"

static const char *const algorithms[] = {
    OQS_SIG_alg_falcon_512,     /* NIST security category 1 */
    OQS_SIG_alg_falcon_1024,    /* category 5 */
};

int main(int argc, char **argv) {
    return signature_benchmark_main(argc, argv, "Falcon.csv", algorithms, sizeof algorithms / sizeof algorithms[0]);
}
