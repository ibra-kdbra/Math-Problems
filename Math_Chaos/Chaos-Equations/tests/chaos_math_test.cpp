// Tests for the equation code format and the adaptive time step. Run with ctest.
#include "../chaos_math.hpp"

#include <cmath>
#include <iostream>
#include <random>
#include <string>

static int failures = 0;
static int checks = 0;

#define CHECK(cond)                                                                       \
  do {                                                                                    \
    ++checks;                                                                             \
    if (!(cond)) {                                                                        \
      ++failures;                                                                         \
      std::cerr << __FILE__ << ":" << __LINE__ << ": CHECK failed: " #cond << std::endl;  \
    }                                                                                     \
  } while (0)

static bool SameParams(const double* a, const double* b) {
  for (int i = 0; i < num_params; ++i) {
    if (a[i] != b[i]) return false;
  }
  return true;
}

static void TestKnownCodes() {
  double zeros[num_params] = {};
  CHECK(ParamsToString(zeros) == "MMMMMM");   // (0,0,0) -> 9+3+1 = 13 -> 'M'

  double all_minus[num_params];
  double all_plus[num_params];
  for (int i = 0; i < num_params; ++i) { all_minus[i] = -1.0; all_plus[i] = 1.0; }
  CHECK(ParamsToString(all_minus) == "______");
  CHECK(ParamsToString(all_plus) == "ZZZZZZ");

  double p[num_params];
  StringToParams("MMMMMM", p);
  CHECK(SameParams(p, zeros));
  StringToParams("______", p);
  CHECK(SameParams(p, all_minus));

  // 'A' = 1 = (-1, -1, 0)
  StringToParams("AMMMMM", p);
  CHECK(p[0] == -1.0 && p[1] == -1.0 && p[2] == 0.0 && p[3] == 0.0);
}

static void TestRoundTrip() {
  std::mt19937 rng(12345u);
  std::uniform_int_distribution<int> coef(-1, 1);
  bool all_ok = true;
  bool valid_letters = true;
  for (int n = 0; n < 10000; ++n) {
    double p[num_params];
    for (int i = 0; i < num_params; ++i) p[i] = coef(rng);
    const std::string code = ParamsToString(p);
    valid_letters = valid_letters && code.size() == 6 &&
                    code.find_first_not_of("_ABCDEFGHIJKLMNOPQRSTUVWXYZ") == std::string::npos;
    double q[num_params];
    StringToParams(code, q);
    all_ok = all_ok && SameParams(p, q);
  }
  CHECK(valid_letters);
  CHECK(all_ok);

  // Every one of the 27 letters per position decodes and re-encodes to itself.
  const std::string letters = "_ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  bool letters_ok = true;
  for (char c : letters) {
    const std::string code(6, c);
    double p[num_params];
    StringToParams(code, p);
    letters_ok = letters_ok && ParamsToString(p) == code;
  }
  CHECK(letters_ok);
}

static void TestDecodingEdgeCases() {
  double upper[num_params], lower[num_params], mixed[num_params];
  StringToParams("HELLOX", upper);
  StringToParams("hellox", lower);
  StringToParams("HeLlOx", mixed);
  CHECK(SameParams(upper, lower));
  CHECK(SameParams(upper, mixed));

  // Short codes are padded with '_'; extra characters are ignored.
  double shorter[num_params], padded[num_params], longer[num_params];
  StringToParams("ABC", shorter);
  StringToParams("ABC___", padded);
  StringToParams("ABC___XYZ", longer);
  CHECK(SameParams(shorter, padded));
  CHECK(SameParams(longer, padded));

  // Unknown characters decode like '_'.
  double junk[num_params];
  StringToParams("1?-MMM", junk);
  StringToParams("___MMM", padded);
  CHECK(SameParams(junk, padded));
}

static void TestEquationText() {
  double p[9] = {1, 0, 0, 0, 0, 0, 0, 0, 0};
  CHECK(MakeEquationStr(p) == "x\u00b2");
  double q[9] = {-1, 0, 0, 0, 0, 1, 0, -1, 1};
  CHECK(MakeEquationStr(q) == "-x\u00b2 + yt - y + t");
  double z[9] = {};
  CHECK(MakeEquationStr(z).empty());
}

static void TestLimitStep() {
  const double d = 1e-5, dmin = 1e-7;
  // Forward: the step shrinks near slowly moving points but not below dmin.
  CHECK(LimitStep(1e-5, d, 0.0, dmin) == std::fmin(1e-5, d / 1e-5));
  CHECK(LimitStep(1e-5, d, 1000.0, dmin) == dmin);
  CHECK(std::fabs(LimitStep(1e-5, d, 10.0, dmin) - d / (10.0 + 1e-5)) < 1e-20);
  CHECK(LimitStep(2e-8, d, 1000.0, dmin) == 2e-8);   // never grows the current step

  // Reverse mirrors forward exactly (the issue: min() picked the larger negative step).
  bool mirrored = true;
  for (double dist : {0.0, 0.5, 10.0, 1000.0, 1e6}) {
    for (double rolling : {1e-5, 3e-6, 1e-7, 5e-8}) {
      mirrored = mirrored && LimitStep(-rolling, -d, dist, dmin) == -LimitStep(rolling, d, dist, dmin);
    }
  }
  CHECK(mirrored);
  CHECK(LimitStep(-1e-5, -d, 1000.0, dmin) == -dmin);   // slows down in reverse too
}

int main() {
  TestKnownCodes();
  TestRoundTrip();
  TestDecodingEdgeCases();
  TestEquationText();
  TestLimitStep();
  if (failures) {
    std::cerr << failures << " of " << checks << " checks failed" << std::endl;
    return 1;
  }
  std::cout << "All " << checks << " checks passed" << std::endl;
  return 0;
}
