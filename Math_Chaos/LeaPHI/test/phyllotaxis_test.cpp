// Checks the golden angle used to place successive leaves.
#include <cmath>
#include <cstdio>

#include "phyllotaxis.hpp"

int main() {
    const double phi = (1 + std::sqrt(5.0)) / 2;
    const double degrees = GOLDEN_ANGLE * 180 / M_PI;
    int failures = 0;
    failures += std::fabs(GOLDEN_ANGLE - 2.399963) > 1e-6;                 // value in radians
    failures += std::fabs(GOLDEN_ANGLE - 2 * M_PI * (1 - 1 / phi)) > 1e-12;  // definition
    failures += std::fabs(GOLDEN_ANGLE / (2 * M_PI) - 1 / (phi * phi)) > 1e-12;  // fraction of a turn = 1/phi^2
    std::printf("golden angle = %.9f rad = %.6f degrees: %s\n", GOLDEN_ANGLE, degrees, failures ? "FAILED" : "ok");
    return failures ? 1 : 0;
}
