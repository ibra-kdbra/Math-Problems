import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TARGET = ROOT / "Math_Chaos" / "Gravity_Particles"


class NoTrackedExecutablesTests(unittest.TestCase):
    def test_no_executables_are_tracked(self):
        listed = subprocess.run(
            ["git", "-C", str(ROOT), "ls-files", "Math_Chaos/Gravity_Particles"],
            check=True,
            capture_output=True,
            text=True,
        ).stdout.splitlines()
        executables = [
            path
            for path in listed
            if path.lower().endswith((".exe", ".dll", ".so", ".dylib", ".out", ".app"))
        ]
        self.assertEqual(executables, [])

    def test_no_executables_are_present_in_the_source_directory(self):
        executables = [
            str(path.relative_to(ROOT))
            for path in TARGET.iterdir()
            if path.is_file()
            and path.name.lower().endswith((".exe", ".dll", ".so", ".dylib", ".out", ".app"))
        ]
        self.assertEqual(executables, [])


if __name__ == "__main__":
    unittest.main()
