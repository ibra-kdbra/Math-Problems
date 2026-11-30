import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TARGET = ROOT / "Math_Chaos" / "Chaos-Equations(Art)"
DOCS = ROOT / "docs" / "src" / "content" / "docs" / "math-chaos" / "chaos-equations.mdx"


class ChaosEquationsBinaryTests(unittest.TestCase):
    def test_no_executable_is_tracked(self):
        listed = subprocess.run(
            ["git", "-C", str(ROOT), "ls-files", "Math_Chaos/Chaos-Equations(Art)"],
            check=True,
            capture_output=True,
            text=True,
        ).stdout.splitlines()
        self.assertEqual([path for path in listed if path.lower().endswith(".exe")], [])

    def test_docs_do_not_recommend_running_a_committed_binary(self):
        text = DOCS.read_text(encoding="utf-8").lower()
        self.assertNotIn("run the exe", text)
        self.assertNotIn("wine", text)
        self.assertIn("visual studio", text)

    def test_no_executable_is_present_in_the_source_directory(self):
        self.assertEqual(
            [path.name for path in TARGET.iterdir() if path.suffix.lower() == ".exe"],
            [],
        )
