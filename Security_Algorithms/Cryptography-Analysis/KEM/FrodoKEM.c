/* FrodoKEM (plain LWE), with AES- and SHAKE-based matrix generation. */
#include <oqs/oqs.h>

#include "kem.h"

static const char *const algorithms[] = {
    OQS_KEM_alg_frodokem_640_aes,       /* NIST security category 1 */
    OQS_KEM_alg_frodokem_640_shake,
    OQS_KEM_alg_frodokem_976_aes,       /* category 3 */
    OQS_KEM_alg_frodokem_976_shake,
    OQS_KEM_alg_frodokem_1344_aes,      /* category 5 */
    OQS_KEM_alg_frodokem_1344_shake,
};

int main(int argc, char **argv) {
    return kem_benchmark_main(argc, argv, "FrodoKEM.csv", algorithms, sizeof algorithms / sizeof algorithms[0]);
}
