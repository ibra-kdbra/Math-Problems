/* RSA-OAEP with 2048-, 3072- and 4096-bit keys (3072 bits is about as strong as AES-128 and the NIST
   category 1 post-quantum schemes). Larger keys are a one-line change here, but an 8192-bit key takes
   around 15 seconds to generate. */
#include "rsa.h"

static const unsigned int key_bits[] = {2048, 3072, 4096};

int main(int argc, char **argv) {
    return rsa_benchmark_main(argc, argv, "RSA.csv", key_bits, sizeof key_bits / sizeof key_bits[0]);
}
