#!/usr/bin/env python3
"""Check that .github/dependabot.yml watches every folder with dependencies.

Usage:
    python3 scripts/check_dependabot.py

A folder counts when Git tracks a requirements*.txt, package-lock.json, build.gradle or go.mod in it. Exits 1 and
names the folders that are missing, and those that are watched although they have no such file.
"""
from __future__ import annotations

import fnmatch
import subprocess
import sys
from pathlib import Path, PurePosixPath

import yaml

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / ".github" / "dependabot.yml"
FILES = {"pip": "requirements*.txt", "npm": "package-lock.json", "gradle": "build.gradle", "gomod": "go.mod"}


def folders_with(pattern: str, tracked: list[str]) -> set[str]:
    """Folders ("/" is the root) that hold a tracked file with this name."""
    paths = (PurePosixPath(name) for name in tracked)
    return {"/" + str(p.parent).removeprefix(".") for p in paths if fnmatch.fnmatch(p.name, pattern)}


def watched(config: dict, ecosystem: str) -> set[str]:
    """Folders that the configuration names for a package ecosystem."""
    found: set[str] = set()
    for update in config.get("updates", []):
        if update.get("package-ecosystem") == ecosystem:
            found.update(update.get("directories") or [update.get("directory", "/")])
    return {"/" + folder.strip("/") for folder in found}


def problems(config: dict, tracked: list[str]) -> list[str]:
    out = []
    for ecosystem, pattern in FILES.items():
        present, named = folders_with(pattern, tracked), watched(config, ecosystem)
        out += [f"{ecosystem}: {folder} has a {pattern} but is not watched" for folder in sorted(present - named)]
        out += [f"{ecosystem}: {folder} is watched but has no {pattern}" for folder in sorted(named - present)]
    return out


def main() -> int:
    tracked = subprocess.run(["git", "ls-files"], cwd=ROOT, check=True, capture_output=True, text=True).stdout.splitlines()
    found = problems(yaml.safe_load(CONFIG.read_text(encoding="utf-8")), tracked)
    for line in found:
        print(line, file=sys.stderr)
    if not found:
        print("Dependabot watches every folder with dependencies")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
