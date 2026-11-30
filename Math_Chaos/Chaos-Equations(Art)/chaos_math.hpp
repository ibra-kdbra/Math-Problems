// Pure helpers of Chaos Equations (no SFML), shared by the program and the tests.
// Based on HackerPoet's Chaos Equations (MIT, Copyright (c) 2019 HackerPoet).
#pragma once

#include <string>

// x' and y' each have 9 coefficients (for x^2, y^2, t^2, xy, xt, yt, x, y, t),
// and every coefficient is -1, 0 or 1.
static const int num_params = 18;

// Encodes the 18 coefficients as 6 letters: each group of 3 coefficients
// (c0, c1, c2) is the base-3 number a = 9(c0+1) + 3(c1+1) + (c2+1) in 0..26,
// written as "_ABCDEFGHIJKLMNOPQRSTUVWXYZ"[a].
std::string ParamsToString(const double* params);

// Inverse of ParamsToString. Letters are case-insensitive; a missing or
// unknown character decodes like '_' (three coefficients of -1).
void StringToParams(const std::string& str, double* params);

// The right-hand side of one coordinate as text, e.g. "x² - yt + t".
// Reads 9 coefficients; returns "" if all of them are 0.
std::string MakeEquationStr(const double* params);

// Limits the adaptive time step. rolling_delta is the current (signed) step,
// delta the requested one, dist how far the on-screen points moved and
// delta_min the smallest allowed step size. The size of the result is
// min(|rolling_delta|, max(|delta| / (dist + 1e-5), delta_min)) and its sign
// is the sign of rolling_delta, so playing backwards slows down exactly where
// playing forwards does.
double LimitStep(double rolling_delta, double delta, double dist, double delta_min);
