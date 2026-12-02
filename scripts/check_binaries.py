#!/usr/bin/env python3
"""Reject compiled executables and object files (ELF, PE, Mach-O, Java class files).

Usage: python3 scripts/check_binaries.py FILE...   (pre-commit passes the staged files)
"""
from __future__ import annotations

import sys
from pathlib import Path

MAGIC = {
    b"\x7fELF": "ELF executable or object file",
    b"MZ": "Windows (PE) executable",
    b"\xcf\xfa\xed\xfe": "Mach-O executable",
    b"\xce\xfa\xed\xfe": "Mach-O executable",
    b"\xca\xfe\xba\xbe": "Mach-O universal binary or Java class file",
}


def kind(path: Path) -> str | None:
    try:
        head = path.open("rb").read(4)
    except OSError:
        return None
    for magic, name in MAGIC.items():
        if head.startswith(magic):
            return name
    return None


def main(paths: list[str]) -> int:
    bad = [(p, k) for p in paths if (k := kind(Path(p)))]
    for path, what in bad:
        print(f"{path}: {what}; commit the source and its build instructions instead")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
