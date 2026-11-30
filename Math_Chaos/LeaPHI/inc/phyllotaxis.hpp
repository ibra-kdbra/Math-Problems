#pragma once

// The golden angle: dividing a full turn in the golden ratio leaves a smaller arc of
// 2*pi*(1 - 1/phi) = pi*(3 - sqrt(5)) ~ 2.399963 rad ~ 137.508 degrees. Placing each new leaf at
// this angle from the previous one never lines leaves up, because the golden ratio is the
// irrational number that is hardest to approximate by fractions.
constexpr double GOLDEN_ANGLE = 3.14159265358979323846 * (3.0 - 2.23606797749978969640);
