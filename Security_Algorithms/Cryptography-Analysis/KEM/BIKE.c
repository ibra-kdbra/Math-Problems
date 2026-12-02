/* BIKE (QC-MDPC codes). */
#include <oqs/oqs.h>

#include "kem.h"

static const char *const algorithms[] = {
    OQS_KEM_alg_bike_l1,    /* NIST security category 1 */
    OQS_KEM_alg_bike_l3,    /* category 3 */
    OQS_KEM_alg_bike_l5,    /* category 5 */
};

int main(int argc, char **argv) {
    return kem_benchmark_main(argc, argv, "BIKE.csv", algorithms, sizeof algorithms / sizeof algorithms[0]);
}
