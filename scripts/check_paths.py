#!/usr/bin/env python3
"""Check tracked file names: no spaces or parentheses, and no two paths that differ only in case.

Usage:
    python3 scripts/check_paths.py            # every tracked path
    python3 scripts/check_paths.py PATH...    # only these (pre-commit passes the staged files)

Spaces and parentheses force quoting in every shell command and percent-encoding in links; paths
that differ only in case collide on case-insensitive file systems (macOS, Windows).
"""
from __future__ import annotations

import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BAD = re.compile(r"[ ()]")


def tracked() -> list[str]:
    out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True)
    return [p for p in out.stdout.decode("utf-8", "replace").split("\0") if p]


def main(argv: list[str]) -> int:
    paths = argv or tracked()
    problems = [f"{p}: name contains a space or parenthesis" for p in paths if BAD.search(p)]
    folded: dict[str, set[str]] = defaultdict(set)
    for p in tracked():
        parts = p.split("/")
        for i in range(1, len(parts) + 1):
            prefix = "/".join(parts[:i])
            folded[prefix.lower()].add(prefix)
    selected = {p.lower() for p in paths}
    for key, variants in sorted(folded.items()):
        if len(variants) > 1 and (not argv or any(k.startswith(key) for k in selected)):
            problems.append(f"case-only conflict: {', '.join(sorted(variants))}")
    for line in problems:
        print(line)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
