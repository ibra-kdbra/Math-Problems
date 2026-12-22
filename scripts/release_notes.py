#!/usr/bin/env python3
"""Writes the notes of a GitHub release: a table of the downloads and the changes since the previous release.

Usage:
    python3 scripts/release_notes.py --version v1.0.0 --dir release-out [--previous v0.9.0] [--ref COMMIT] > notes.md

The downloads are the archives in --dir (made by scripts/release.py package). The changes come from the
commit subjects between the previous tag and --ref (default: the version's tag), grouped by their
Conventional Commits type; without a previous tag the notes say it is the first release. Merge commits are
left out, and dependency updates are counted rather than listed.

Requires PyYAML.
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import mp  # noqa: E402
from release import ARCH, REPO, archive_name  # noqa: E402

LABELS = {"windows": "Windows", "macos": "macOS", "linux": "Linux"}
GROUPS = [
    ("feat", "New"),
    ("fix", "Fixed"),
    ("perf", "Faster"),
    ("docs", "Documentation"),
    ("test", "Tests"),
    ("refactor", "Code"),
]
SUBJECT = re.compile(r"^(?P<type>[a-z]+)(\((?P<scope>[^)]*)\))?!?: (?P<text>.+)$")


def git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=mp.ROOT, capture_output=True, text=True).stdout.strip()


def previous_tag(version: str) -> str | None:
    tags = [t for t in git("tag", "--list", "v*", "--sort=-creatordate").splitlines() if t and t != version]
    return tags[0] if tags else None


def first_sentence(text: str) -> str:
    text = " ".join(text.split())
    match = re.match(r"(.+?[.!?])(\s|$)", text)
    return match.group(1) if match else text


def downloads(version: str, folder: Path) -> list[str]:
    files = {p.name for p in folder.iterdir() if p.is_file()}
    rows = []
    for m in mp.manifests():
        if not m.get("release"):
            continue
        cells = []
        for platform in ("windows", "macos", "linux"):
            ext = "tar.gz" if platform == "linux" else "zip"
            name = f"{archive_name(m['id'], platform)}.{ext}"
            cells.append(f"[{ext}]({REPO}/releases/download/{version}/{name})" if name in files else "–")
        if all(c == "–" for c in cells):
            continue
        title = f"[{m['name']}](https://docs-math.vercel.app/{m['docs'].strip('/')}/)" if m.get("docs") else m["name"]
        rows.append(f"| {title} | {first_sentence(m['summary'])} | {' | '.join(cells)} |")
    if not rows:
        return []
    head = "| Program | What it does | " + " | ".join(f"{LABELS[p]} ({ARCH[p]})" for p in ("windows", "macos", "linux")) + " |"
    return [head, "| --- | --- | --- | --- | --- |", *rows]


def changes(previous: str, version: str, ref: str) -> list[str]:
    log = git("log", "--no-merges", "--format=%h%x09%s", f"{previous}..{ref}")
    grouped: dict[str, list[str]] = {}
    dependencies = 0
    other = 0
    for line in log.splitlines():
        sha, _, subject = line.partition("\t")
        match = SUBJECT.match(subject)
        kind = match.group("type") if match else ""
        if kind == "build" and (match.group("scope") or "").startswith("deps"):
            dependencies += 1
            continue
        if kind not in dict(GROUPS):
            other += 1
            continue
        text = match.group("text")
        scope = match.group("scope")
        grouped.setdefault(kind, []).append(f"- {f'**{scope}**: ' if scope else ''}{text} ({sha})")
    lines = []
    for kind, title in GROUPS:
        if grouped.get(kind):
            lines += [f"### {title}", "", *grouped[kind], ""]
    tail = []
    if dependencies:
        tail.append(f"{dependencies} dependency update{'s' if dependencies != 1 else ''}")
    if other:
        tail.append(f"{other} build, CI and maintenance change{'s' if other != 1 else ''}")
    if tail:
        lines += [f"Also: {' and '.join(tail)}.", ""]
    lines.append(f"Full list: {REPO}/compare/{previous}...{version}")
    return lines


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--version", required=True)
    parser.add_argument("--dir", required=True, help="folder that holds the release archives")
    parser.add_argument("--previous", help="previous release tag (default: the newest other v* tag)")
    parser.add_argument("--ref", help="last commit of the release (default: the version's tag)")
    args = parser.parse_args()

    out = [
        "Programs from the repository, ready to run: unzip one and follow the README.txt inside. Each one also has a "
        "page with an explorer that runs in the browser.",
        "",
        "Windows builds are 64-bit and macOS builds are for Apple silicon. Neither is signed, so both systems warn "
        "the first time; each README says how to open the program. Linux builds need Ubuntu 24.04, Debian 13 or "
        "later, and their README lists the packages to install.",
        "",
        "## Downloads",
        "",
        *downloads(args.version, Path(args.dir)),
        "",
    ]
    previous = args.previous or previous_tag(args.version)
    if previous:
        out += [f"## Changes since {previous}", "", *changes(previous, args.version, args.ref or args.version)]
    else:
        out += ["This is the first release."]
    print("\n".join(out).rstrip() + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
