#!/usr/bin/env python3
"""Build, test and run any project in this repository from its project.yaml manifest.

Usage:
    python3 scripts/mp.py list                      # every project: id, status, build system, path
    python3 scripts/mp.py show ID                   # the manifest's build, run and test commands
    python3 scripts/mp.py deps ID                   # apt packages the project needs (one line)
    python3 scripts/mp.py build ID                  # run the build commands in the project directory
    python3 scripts/mp.py test ID                   # run the test command (after build)
    python3 scripts/mp.py smoke ID                  # run the headless command (after build)
    python3 scripts/mp.py run ID                    # run the program interactively (after build)
    python3 scripts/mp.py ci ID                     # build, then test and smoke when defined
    python3 scripts/mp.py all [ACTION] [--only IDS]  # run ACTION (default ci) for every project, print a table
    python3 scripts/mp.py matrix [--since REF]      # JSON matrix for GitHub Actions

ID is a project id (e.g. lorenz-attractor) or its directory (e.g. Math_Chaos/Lorenz-Attractor).

Commands run with bash in the project directory. When the project has a virtual environment in
.venv/ (Python projects create one in their build step), its bin/ directory is put first on PATH,
so `python3` and `pytest` in a command refer to the project's environment.

A headless command of a GUI program is usually wrapped in `timeout N`; exit status 124 (the
program was still running when the timeout expired) then counts as success.

Requires PyYAML.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
SKIP_DIRS = {".git", "node_modules", "build", "dist", ".venv", "venv"}
# Changes under these paths affect every project, so CI rebuilds all of them.
SHARED_PATHS = ("scripts/", "schemas/", ".github/workflows/projects.yml")
TOOLCHAINS = {"python": "python", "go": "go", "gradle": "java"}


def manifests() -> list[dict]:
    found = []
    for path in sorted(ROOT.rglob("project.yaml")):
        parts = path.relative_to(ROOT).parts
        if SKIP_DIRS.intersection(parts) or any(p.startswith(".") for p in parts):
            continue
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
        data["path"] = path.parent.relative_to(ROOT).as_posix()
        found.append(data)
    return found


def find(key: str) -> dict:
    key = key.rstrip("/")
    for m in manifests():
        if key in (m["id"], m["path"]):
            return m
    sys.exit(f"mp: no project with id or path '{key}' (see: python3 scripts/mp.py list)")


def toolchains(m: dict) -> list[str]:
    chains = set((m.get("ci") or {}).get("toolchains", []))
    system = m["build"]["system"]
    if system in TOOLCHAINS:
        chains.add(TOOLCHAINS[system])
    return sorted(chains)


def apt_packages(m: dict) -> list[str]:
    packages = list((m["build"].get("requires") or {}).get("apt", []))
    commands = " ".join(filter(None, [m["run"].get("headless"), (m.get("test") or {}).get("command")]))
    if "xvfb-run" in commands and "xvfb" not in packages:
        packages.append("xvfb")
    return packages


def environment(project_dir: Path) -> dict:
    env = dict(os.environ)
    venv = project_dir / ".venv"
    if (venv / "bin").is_dir():
        env["VIRTUAL_ENV"] = str(venv)
        env["PATH"] = f"{venv / 'bin'}{os.pathsep}{env.get('PATH', '')}"
    env.setdefault("MPLBACKEND", "Agg")
    return env


def execute(m: dict, command: str, *, allow_timeout: bool = False) -> int:
    project_dir = ROOT / m["path"]
    print(f"\n[{m['id']}] $ {command}", flush=True)
    # The bash on PATH: on Windows a bare "bash" would start the one in System32 (WSL), not MSYS2's.
    bash = shutil.which("bash") or "bash"
    status = subprocess.run([bash, "-eo", "pipefail", "-c", command], cwd=project_dir,
                            env=environment(project_dir)).returncode
    if status == 124 and allow_timeout:
        print(f"[{m['id']}] still running when the timeout expired: counted as success", flush=True)
        return 0
    if status != 0:
        print(f"[{m['id']}] command failed with exit status {status}", file=sys.stderr, flush=True)
    return status


def build(m: dict) -> int:
    for command in m["build"].get("commands") or []:
        status = execute(m, command)
        if status:
            return status
    return 0


def test(m: dict) -> int:
    command = (m.get("test") or {}).get("command")
    if not command:
        print(f"[{m['id']}] no test command in the manifest")
        return 0
    return execute(m, command)


def smoke(m: dict) -> int:
    command = m["run"].get("headless")
    if not command:
        print(f"[{m['id']}] no headless command in the manifest")
        return 0
    return execute(m, command, allow_timeout="timeout " in command)


def changed_paths(since: str) -> list[str] | None:
    """Files changed between REF and HEAD, or None when REF is unusable (then everything runs)."""
    if not since or set(since) == {"0"}:
        return None
    result = subprocess.run(["git", "diff", "--name-only", f"{since}...HEAD"], cwd=ROOT,
                            capture_output=True, text=True)
    if result.returncode != 0:
        result = subprocess.run(["git", "diff", "--name-only", since, "HEAD"], cwd=ROOT,
                                capture_output=True, text=True)
        if result.returncode != 0:
            return None
    return [line for line in result.stdout.splitlines() if line]


def matrix(since: str | None) -> dict:
    changed = changed_paths(since) if since else None
    if changed is not None and any(p.startswith(SHARED_PATHS) for p in changed):
        changed = None
    include = []
    for m in manifests():
        ci = m.get("ci") or {}
        if ci.get("skip"):
            continue
        if changed is not None and not any(p.startswith(m["path"] + "/") for p in changed):
            continue
        chains = toolchains(m)
        include.append({
            "id": m["id"],
            "name": m["name"],
            "path": m["path"],
            "apt": " ".join(apt_packages(m)),
            "python": "python" in chains,
            "node": "node" in chains,
            "go": "go" in chains,
            "java": "java" in chains,
            "python-version": str(ci.get("python", "3.12")),
            "broken": m["status"] == "broken",
            "timeout": ci.get("timeout", 30),
        })
    return {"include": include}


def run_all(action: str, only: list[str] | None) -> int:
    """Run one action for every project (CI-skipped ones excluded) and print a summary table."""
    import time

    steps = {"build": build, "test": test, "smoke": smoke, "ci": lambda m: build(m) or test(m) or smoke(m)}
    rows = []
    for m in manifests():
        if only and m["id"] not in only and m["path"] not in only:
            continue
        reason = (m.get("ci") or {}).get("skip")
        if reason:
            rows.append((m["id"], "skipped", 0.0, reason))
            continue
        start = time.monotonic()
        status = steps[action](m)
        rows.append((m["id"], "ok" if status == 0 else f"FAILED ({status})", time.monotonic() - start,
                     "known broken" if m["status"] == "broken" else ""))
    print(f"\n{'project':28s} {'result':12s} {'seconds':>8s}  note")
    for pid, result, seconds, note in rows:
        print(f"{pid:28s} {result:12s} {seconds:8.1f}  {note}")
    failed = [r for r in rows if r[1].startswith("FAILED")]
    print(f"\n{len(rows) - len(failed)} of {len(rows)} passed or skipped")
    return 1 if failed else 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0],
                                     formatter_class=argparse.RawDescriptionHelpFormatter, epilog=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("list")
    for action in ("show", "deps", "build", "test", "smoke", "run", "ci"):
        sub.add_parser(action).add_argument("project")
    p_all = sub.add_parser("all")
    p_all.add_argument("step", nargs="?", default="ci", choices=["build", "test", "smoke", "ci"])
    p_all.add_argument("--only", nargs="+", help="limit to these project ids or paths")
    p_matrix = sub.add_parser("matrix")
    p_matrix.add_argument("--since", help="only projects with files changed since this git ref")
    args = parser.parse_args()

    if args.action == "list":
        for m in manifests():
            skip = " (CI skip)" if (m.get("ci") or {}).get("skip") else ""
            print(f"{m['id']:28s} {m['status']:8s} {m['build']['system']:7s} {m['path']}{skip}")
        return 0
    if args.action == "all":
        return run_all(args.step, args.only)
    if args.action == "matrix":
        print(json.dumps(matrix(args.since)))
        return 0

    m = find(args.project)
    if args.action == "show":
        shown = {k: m.get(k) for k in ("id", "name", "path", "languages", "build", "run", "test", "ci", "status")}
        print(yaml.safe_dump(shown, sort_keys=False, allow_unicode=True), end="")
        return 0
    if args.action == "deps":
        print(" ".join(apt_packages(m)))
        return 0
    if args.action == "build":
        return build(m)
    if args.action == "test":
        return test(m)
    if args.action == "smoke":
        return smoke(m)
    if args.action == "run":
        return execute(m, m["run"]["command"])
    # ci
    return build(m) or test(m) or smoke(m)


if __name__ == "__main__":
    sys.exit(main())
