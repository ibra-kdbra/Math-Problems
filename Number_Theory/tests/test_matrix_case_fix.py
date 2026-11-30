import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
NUMBER_THEORY = Path(__file__).resolve().parents[1]
ALGORITHMS = NUMBER_THEORY / "algorithms"
GXX = shutil.which("g++")


@unittest.skipUnless(GXX, "g++ is required for compile checks")
class MatrixExponentiationCaseFixTests(unittest.TestCase):
    def test_number_theory_has_no_case_insensitive_duplicate_paths(self):
        listed = subprocess.run(
            ["git", "-C", str(ROOT), "ls-files", "Number_Theory"],
            check=True,
            capture_output=True,
            text=True,
        ).stdout.splitlines()
        lowered = [path.lower() for path in listed]
        duplicates = sorted({path for path in lowered if lowered.count(path) > 1})
        self.assertEqual(duplicates, [])

    def test_multiply_2x2_handles_non_symmetric_matrices(self):
        source = """
#include <iostream>
#include "matrix_multiply.hpp"
int main() {
  number_theory::Matrix2x2 a{{{{1, 2}}, {{3, 4}}}};
  number_theory::Matrix2x2 b{{{{5, 6}}, {{7, 8}}}};
  auto c = number_theory::multiply_2x2(a, b);
  std::cout << c[0][0] << ' ' << c[0][1] << ' '
            << c[1][0] << ' ' << c[1][1] << '\\n';
}
"""
        with tempfile.TemporaryDirectory() as tmp:
            probe = Path(tmp) / "probe.cpp"
            binary = Path(tmp) / "probe"
            probe.write_text(source)
            subprocess.run(
                [GXX, "-std=c++17", f"-I{ALGORITHMS}", str(probe), "-o", str(binary)],
                check=True,
            )
            output = subprocess.run(
                [str(binary)], check=True, capture_output=True, text=True
            ).stdout.strip()
        self.assertEqual(output, "19 22 43 50")

    def test_renamed_sources_compile(self):
        sources = [
            ALGORITHMS / "fibonacci_matrix_power.cpp",
            ALGORITHMS / "linear_recurrence_matrix_power.cpp",
            ALGORITHMS / "segmented_sieve_simple.cpp",
            ALGORITHMS / "NUMBER THEORY PROBLEMS" / "segmented_sieve_range.cpp",
        ]
        for source in sources:
            with self.subTest(source=source.name):
                subprocess.run(
                    [GXX, "-std=c++17", "-fsyntax-only", str(source)],
                    check=True,
                    capture_output=True,
                    text=True,
                )

    def test_fibonacci_program_prints_requested_term(self):
        with tempfile.TemporaryDirectory() as tmp:
            binary = Path(tmp) / "fib"
            subprocess.run(
                [
                    GXX,
                    "-std=c++17",
                    str(ALGORITHMS / "fibonacci_matrix_power.cpp"),
                    "-o",
                    str(binary),
                ],
                check=True,
            )
            output = subprocess.run(
                [str(binary)], input="10\n", check=True, capture_output=True, text=True
            ).stdout.strip()
        self.assertEqual(output, "55")


if __name__ == "__main__":
    unittest.main()
