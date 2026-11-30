// Based on HackerPoet's Chaos Equations (MIT, Copyright (c) 2019 HackerPoet).
#include "chaos_math.hpp"

#include <algorithm>
#include <cmath>
#include <sstream>

std::string ParamsToString(const double* params) {
  const char base27[] = "_ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  static_assert(num_params % 3 == 0, "Params must be a multiple of 3");
  int a = 0;
  int n = 0;
  std::string result;
  for (int i = 0; i < num_params; ++i) {
    a = a*3 + int(params[i]) + 1;
    n += 1;
    if (n == 3) {
      result += base27[a];
      a = 0;
      n = 0;
    }
  }
  return result;
}

void StringToParams(const std::string& str, double* params) {
  for (std::size_t i = 0; i < num_params/3; ++i) {
    int a = 0;
    const char c = (i < str.length() ? str[i] : '_');
    if (c >= 'A' && c <= 'Z') {
      a = int(c - 'A') + 1;
    } else if (c >= 'a' && c <= 'z') {
      a = int(c - 'a') + 1;
    }
    params[i*3 + 2] = double(a % 3) - 1.0;
    a /= 3;
    params[i*3 + 1] = double(a % 3) - 1.0;
    a /= 3;
    params[i*3 + 0] = double(a % 3) - 1.0;
  }
}

#define SIGN_OR_SKIP(i, x) \
  if (params[i] != 0.0) { \
    if (isFirst) { \
      if (params[i] == -1.0) ss << "-"; \
    } else { \
      if (params[i] == -1.0) ss << " - "; \
      else ss << " + "; \
    } \
    ss << x; \
    isFirst = false; \
  }
std::string MakeEquationStr(const double* params) {
  std::stringstream ss;
  bool isFirst = true;
  SIGN_OR_SKIP(0, "x²");
  SIGN_OR_SKIP(1, "y²");
  SIGN_OR_SKIP(2, "t²");
  SIGN_OR_SKIP(3, "xy");
  SIGN_OR_SKIP(4, "xt");
  SIGN_OR_SKIP(5, "yt");
  SIGN_OR_SKIP(6, "x");
  SIGN_OR_SKIP(7, "y");
  SIGN_OR_SKIP(8, "t");
  return ss.str();
}
#undef SIGN_OR_SKIP

double LimitStep(double rolling_delta, double delta, double dist, double delta_min) {
  const double size = std::min(std::fabs(rolling_delta), std::max(std::fabs(delta) / (dist + 1e-5), delta_min));
  return std::copysign(size, rolling_delta);
}
