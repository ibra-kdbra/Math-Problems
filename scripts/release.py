#!/usr/bin/env python3
"""Build and package the downloadable programs of a release, from each project's `release` section.

Usage:
    python3 scripts/release.py list                          # projects with a release section, and their platforms
    python3 scripts/release.py matrix                        # JSON matrix (project x platform) for GitHub Actions
    python3 scripts/release.py deps ID PLATFORM              # packages to install first (apt, brew or MSYS2 names)
    python3 scripts/release.py build ID PLATFORM             # run the build commands for that platform
    python3 scripts/release.py package ID PLATFORM --version V [--out DIR]
    python3 scripts/release.py check ID PLATFORM [--out DIR]   # run the packaged program's check command
    python3 scripts/release.py published                     # list the latest release's files for the docs site

PLATFORM is linux, windows or macos. A project's manifest says what a download holds:

    release:
      programs: [build/mandelbrot]      # built programs; the first is the one to run (".exe" added on Windows)
                                        # an entry {path: example, name: perlin-noise} renames it in the download
      files: [assets]                   # optional: files or folders the programs read, kept at the same paths
      platforms: [linux, windows, macos]  # optional (default: all three)
      run: ./mandelbrot --threads 4     # optional: how to start it, shown in the download's README; or one
                                        # command per platform: {windows: ..., linux: ..., macos: ...}
      unpack: build/dist/app-{platform}.zip  # optional: a zip the build made, used as the download's content
                                        # instead of `programs` (its single top folder is dropped)
      build:                            # optional: commands that replace build.commands, for every platform
        windows: [cmake -S . -B build -G Ninja, cmake --build build]   # (a list) or per platform (as here);
                                        # $PLATFORM holds linux, windows or macos while they run
      qt: true                          # optional: deploy the Qt libraries and plugins next to the program
      apt: [qml6-module-qtquick]        # optional: Ubuntu packages a Linux download needs besides its libraries
      check: ./mandelbrot --render check.png   # optional: a command that ends by itself, run in the packaged
                                        # folder with a minimal PATH, so a missing library fails the build;
                                        # leading NAME=value words set environment variables
      qml: qml                          # optional: QML folder scanned for imports (Qt Quick programs)

Packages for each platform come from build.requires: `apt` (Linux), `brew` (macOS) and `msys2` (Windows,
names without the mingw-w64-ucrt-x86_64- prefix).

A download is one folder, zipped (tar.gz on Linux): the programs, the files they read, the shared libraries
that are not part of the system (Windows and macOS), README.txt and LICENSE. Linux downloads list the apt
packages the programs use instead of carrying them. The script runs on the build machine of each platform:
Ubuntu, macOS with Homebrew, or the MSYS2 UCRT64 shell on Windows.

Requires PyYAML.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shlex
import shutil
import stat
import subprocess
import sys
import tarfile
import urllib.request
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import mp  # noqa: E402  (manifests, find, execute)

ROOT = mp.ROOT
PLATFORMS = ("linux", "windows", "macos")
RUNNERS = {"linux": "ubuntu-24.04", "windows": "windows-2025", "macos": "macos-15"}
ARCH = {"linux": "x64", "windows": "x64", "macos": "arm64"}
MSYS2_PREFIX = "mingw-w64-ucrt-x86_64-"
DOCS = "https://docs-math.vercel.app"
REPO = "https://github.com/ibra-kdbra/Math-Problems"
# The files of the latest release: the docs site shows a download button for each (docs/src/lib/downloads.ts).
PUBLISHED = ROOT / "docs/src/data/release.json"
# Shared libraries every Linux system has: not listed as packages to install.
LINUX_BASE = {"libc6", "libgcc-s1", "libstdc++6", "libc6-dev", "libgcc1", "libstdc++-12-dev", "zlib1g"}


def releasable() -> list[dict]:
    return [m for m in mp.manifests() if m.get("release")]


def platforms_of(m: dict) -> list[str]:
    return list(m["release"].get("platforms") or PLATFORMS)


def check_platform(m: dict, platform: str) -> None:
    if platform not in PLATFORMS:
        sys.exit(f"release: unknown platform '{platform}' (use one of {', '.join(PLATFORMS)})")
    if platform not in platforms_of(m):
        sys.exit(f"release: {m['id']} is not released for {platform}")


def packages(m: dict, platform: str) -> list[str]:
    requires = m["build"].get("requires") or {}
    if platform == "linux":
        return mp.apt_packages(m)
    if platform == "macos":
        return list(requires.get("brew") or [])
    return [MSYS2_PREFIX + p for p in requires.get("msys2") or []]


def toolchains(m: dict) -> list[str]:
    return mp.toolchains(m)


def matrix() -> dict:
    include = []
    for m in releasable():
        chains = toolchains(m)
        for platform in platforms_of(m):
            include.append({
                "id": m["id"],
                "name": f"{m['name']} ({platform})",
                "platform": platform,
                "os": RUNNERS[platform],
                "go": "go" in chains,
                "java": "java" in chains,
                "path": m["path"],
                "timeout": (m.get("ci") or {}).get("timeout", 30) + 15,
            })
    return {"include": include}


def build(m: dict, platform: str) -> int:
    custom = m["release"].get("build")
    if isinstance(custom, dict):
        custom = custom.get(platform)
    commands = custom or m["build"].get("commands") or []
    os.environ["PLATFORM"] = platform
    for command in commands:
        status = mp.execute(m, command)
        if status:
            return status
    return 0


# ---- packaging -------------------------------------------------------------------------------------------


def run(*args: str, cwd: Path | None = None, check: bool = True) -> str:
    # Resolve the tool on PATH first: Windows would otherwise look in System32 before PATH.
    tool = shutil.which(args[0]) or args[0]
    result = subprocess.run([tool, *args[1:]], cwd=cwd, capture_output=True, text=True)
    if check and result.returncode != 0:
        sys.exit(f"release: {' '.join(args)} failed:\n{result.stdout}{result.stderr}")
    return result.stdout


def program_file(project: Path, name: str, platform: str) -> Path:
    """The built program: `name`, with .exe on Windows, or in a Release/ folder of a multi-config build."""
    candidates = [project / name]
    if platform == "windows":
        candidates.insert(0, project / f"{name}.exe")
    path = Path(name)
    candidates += [project / path.parent / "Release" / (path.name + (".exe" if platform == "windows" else ""))]
    for c in candidates:
        if c.is_file():
            return c
    sys.exit(f"release: program '{name}' not found after the build (looked for {', '.join(str(c) for c in candidates)})")


def make_executable(path: Path) -> None:
    path.chmod(path.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)


def windows_libraries(programs: list[Path], dest: Path) -> list[str]:
    """Copies the MSYS2 DLLs the programs (and any plugin DLLs already in the folder) load, not the Windows ones."""
    copied: set[str] = {p.name for p in dest.glob("*.dll")}
    for program in [*programs, *dest.rglob("*.dll")]:
        for line in run("ldd", program.as_posix()).splitlines():
            # "	libglfw3.dll => /ucrt64/bin/libglfw3.dll (0x7ff...)"
            match = re.search(r"=>\s+(/\S+)\s+\(", line)
            if not match or "/ucrt64/" not in match.group(1).lower():
                continue
            source = Path(run("cygpath", "-w", match.group(1)).strip())
            if source.name not in copied:
                shutil.copy2(source, dest / source.name)
                copied.add(source.name)
    return sorted(copied)


def rpaths(path: Path) -> list[str]:
    out = run("otool", "-l", str(path)).splitlines()
    return [out[i + 2].split()[1] for i, line in enumerate(out) if line.strip() == "cmd LC_RPATH" and i + 2 < len(out)]


def macos_libraries(programs: list[Path], dest: Path, project: Path) -> list[str]:
    """Copies the Homebrew dylibs (and build-tree frameworks) the programs load next to them and points the
    programs at them."""
    libs = dest / "libs"
    for program in programs:
        run("dylibbundler", "-cd", "-of", "-b", "-x", str(program), "-d", str(libs), "-p", "@executable_path/libs/")
    # Frameworks a build links through @rpath (SFML 2's freetype.framework, for one) are not dylibbundler's:
    # copy them from the build tree to where the rpath @executable_path/libs/ finds them.
    for program in programs:
        for line in run("otool", "-L", str(program)).splitlines()[1:]:
            ref = line.strip().split(" (")[0]
            match = re.match(r"@rpath/(.*?)([^/]+)\.framework/", ref)
            if not match:
                continue
            target = (libs / match.group(1) / f"{match.group(2)}.framework").resolve()
            if target.exists():
                continue
            source = next((p for p in project.rglob(f"{match.group(2)}.framework") if p.is_dir()), None)
            if not source:
                sys.exit(f"release: {program.name} needs {match.group(2)}.framework, which is not in the build tree")
            libs.mkdir(exist_ok=True)
            shutil.copytree(source, target, symlinks=True)
            if "@executable_path/libs/" not in rpaths(program):
                run("install_name_tool", "-add_rpath", "@executable_path/libs/", str(program))
    # dyld refuses a binary that lists the same rpath twice, which dylibbundler can leave behind.
    binaries = [*programs, *libs.glob("*.dylib")] if libs.is_dir() else list(programs)
    for path in binaries:
        seen: set[str] = set()
        for rp in rpaths(path):
            if rp in seen:
                run("install_name_tool", "-delete_rpath", rp, str(path))
            seen.add(rp)
    bundled = sorted(p.name for p in libs.iterdir()) if libs.is_dir() else []
    # Changing install names breaks the signatures; Apple silicon only runs signed code, so sign again (ad hoc).
    frameworks = list(dest.glob("**/*.framework"))
    for path in [*binaries, *frameworks]:
        run("codesign", "--force", "--sign", "-", str(path))
    return bundled


def linux_packages(programs: list[Path]) -> list[str]:
    """The Ubuntu packages that hold the shared libraries the programs load."""
    names: set[str] = set()
    for program in programs:
        # A static program (Go without cgo) has no shared libraries: ldd says so and fails.
        for line in run("ldd", str(program), check=False).splitlines():
            match = re.search(r"=>\s+(/\S+)\s+\(", line)
            if not match:
                continue
            real = os.path.realpath(match.group(1))
            owner = run("dpkg", "-S", real, check=False) or run("dpkg", "-S", match.group(1), check=False)
            if owner:
                names.add(owner.split(":")[0].strip())
    return sorted(n for n in names if n not in LINUX_BASE)


def deploy_qt(m: dict, programs: list[Path], dest: Path, platform: str) -> None:
    qml = m["release"].get("qml")
    project = ROOT / m["path"]
    if platform == "windows":
        tool = next((t for t in ("windeployqt6", "windeployqt-qt6", "windeployqt") if shutil.which(t)), None)
        if not tool:
            sys.exit("release: windeployqt was not found (install the MSYS2 qt6-tools package)")
        # The offscreen platform as well, so --help and --version (and the release check) work without a desktop.
        args = [tool, "--release", "--no-translations", "--no-compiler-runtime", "--include-plugins", "qoffscreen"]
        if qml:
            args += ["--qmldir", str(project / qml)]
        for program in programs:
            print(run(*args, str(program)), file=sys.stderr)
    elif platform == "macos":
        sys.exit("release: Qt programs are not packaged for macOS yet")


def readme(m: dict, platform: str, version: str, main: str, extra: list[str]) -> str:
    rel = m["release"]
    command = rel.get("run") or f"./{main}"
    if isinstance(command, dict):
        command = command[platform]
    elif platform == "windows":
        command = re.sub(r"^\./(\S+)", lambda x: x.group(1) + ("" if x.group(1).endswith(".exe") else ".exe"), command)
    lines = [
        f"{m['name']} ({version}, {platform} {ARCH[platform]})",
        "",
        " ".join(m["summary"].split()),
        "",
        "Run it from this folder:",
        f"    {command}",
        "",
    ]
    lines += extra
    if m.get("docs"):
        lines.append(f"Explanation and an explorer in the browser: {DOCS}/{m['docs'].strip('/')}/")
    lines += [f"Source code: {REPO}/tree/main/{m['path']}", "", "MIT license: see LICENSE.", ""]
    return "\n".join(lines)


def archive(folder: Path, platform: str) -> Path:
    if platform == "linux":
        out = folder.with_name(folder.name + ".tar.gz")
        with tarfile.open(out, "w:gz") as tar:
            tar.add(folder, arcname=folder.name)
        return out
    out = folder.with_name(folder.name + ".zip")
    if platform == "macos":
        # ditto keeps permissions, symbolic links and signatures.
        run("ditto", "-c", "-k", "--keepParent", str(folder), str(out))
        return out
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for path in sorted(folder.rglob("*")):
            z.write(path, path.relative_to(folder.parent))
    return out


def archive_name(project_id: str, platform: str) -> str:
    """Name of a download without its extension, for example lorenz-attractor-macos-arm64."""
    return f"{project_id}-{platform}-{ARCH[platform]}"


def unpack(archive_glob: str, project: Path, platform: str, dest: Path) -> None:
    """Fills the download from a zip the build made, keeping the files' permissions."""
    matches = sorted(project.glob(archive_glob.replace("{platform}", platform)))
    if len(matches) != 1:
        sys.exit(f"release: expected one archive for '{archive_glob}', found {len(matches)}")
    with zipfile.ZipFile(matches[0]) as z:
        tops = {Path(n).parts[0] for n in z.namelist()}
        strip = len(tops) == 1 and any("/" in n for n in z.namelist())
        for info in z.infolist():
            parts = Path(info.filename).parts[1 if strip else 0:]
            if not parts or info.is_dir():
                continue
            target = dest.joinpath(*parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            with z.open(info) as src, open(target, "wb") as out:
                shutil.copyfileobj(src, out)
            mode = (info.external_attr >> 16) & 0o777
            if mode:
                target.chmod(mode)


def package(m: dict, platform: str, version: str, out: Path) -> Path:
    rel = m["release"]
    project = ROOT / m["path"]
    # No version in the name, so .../releases/latest/download/<name> always points at the newest build.
    name = archive_name(m["id"], platform)
    dest = out / name
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)

    programs = []
    if rel.get("unpack"):
        unpack(rel["unpack"], project, platform, dest)
    for entry in rel.get("programs") or []:
        path, rename = (entry, None) if isinstance(entry, str) else (entry["path"], entry.get("name"))
        source = program_file(project, path, platform)
        target = dest / (rename + source.suffix if rename else source.name)
        shutil.copy2(source, target)
        make_executable(target)
        programs.append(target)
    for entry in rel.get("files") or []:
        source = project / entry
        target = dest / entry
        target.parent.mkdir(parents=True, exist_ok=True)
        if source.is_dir():
            shutil.copytree(source, target, dirs_exist_ok=True)
        elif source.is_file():
            shutil.copy2(source, target)
        else:
            sys.exit(f"release: file '{entry}' listed in {m['id']}'s release section does not exist")

    extra: list[str] = []
    if rel.get("qt"):
        deploy_qt(m, programs, dest, platform)
    if platform == "windows":
        windows_libraries(programs, dest)
        extra += [
            "Windows: the program is not signed, so Windows may say it protected your PC. Choose",
            "\"More info\", then \"Run anyway\".",
            "",
        ]
    elif platform == "macos":
        if programs:
            macos_libraries(programs, dest, project)
        extra += [
            "macOS: the program is not signed by an Apple developer account. If macOS refuses to open it,",
            "remove the download quarantine once, from this folder:",
            "    xattr -dr com.apple.quarantine .",
            "",
        ]
    else:
        needed = sorted(set(linux_packages(programs)) | set(rel.get("apt") or []))
        if needed:
            extra += ["Linux: install the libraries it uses once (Ubuntu 24.04 or later, Debian 13 or later):",
                      f"    sudo apt install {' '.join(needed)}", ""]

    main = programs[0].name if programs else ""
    (dest / "README.txt").write_text(readme(m, platform, version, main, extra), encoding="utf-8")
    shutil.copy2(ROOT / "LICENSE", dest / "LICENSE")
    # What the download holds, in the build log.
    for path in sorted(dest.rglob("*")):
        if path.is_file():
            print(f"{path.stat().st_size:>12,}  {path.relative_to(dest).as_posix()}", file=sys.stderr)
    result = archive(dest, platform)
    print(result)
    return result


def check(m: dict, platform: str, out: Path) -> int:
    """Runs the release's check command in the packaged folder, with only the system's own folders on PATH."""
    command = m["release"].get("check")
    if isinstance(command, dict):
        command = command.get(platform)
    if not command:
        print(f"[{m['id']}] no check command for {platform}")
        return 0
    folder = out / archive_name(m["id"], platform)
    args = shlex.split(command)
    env = dict(os.environ)
    env.pop("JAVA_HOME", None)
    # Leading NAME=value words set environment variables, as in a shell.
    while args and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*=.*", args[0]):
        name, _, value = args.pop(0).partition("=")
        env[name] = value
    program = folder / args[0].removeprefix("./")
    if platform == "windows":
        system = os.environ.get("SystemRoot", "C:\\Windows")
        env["PATH"] = f"{system}\\System32;{system}"
        if program.suffix.lower() not in (".exe", ".bat", ".cmd"):
            program = program.with_name(program.name + ".exe")
        # MSYS2's Python writes paths with "/", which cmd does not take.
        native = str(program).replace("/", "\\")
        argv = [f"{system}\\System32\\cmd.exe", "/c", native] if program.suffix.lower() in (".bat", ".cmd") else [native]
        argv += args[1:]
        # No "DLL not found" or crash dialogs: they would wait for a click. The child inherits the error mode.
        try:
            import ctypes
            ctypes.windll.kernel32.SetErrorMode(0x0001 | 0x0002 | 0x8000)
        except (ImportError, AttributeError, OSError):
            pass  # only a convenience: the check works with the dialogs too
    else:
        env["PATH"] = "/usr/bin:/bin"
        argv = [str(program), *args[1:]]
    print(f"[{m['id']}] check in {folder}: {' '.join(argv)}", flush=True)
    try:
        status = subprocess.run(argv, cwd=folder, env=env, timeout=180).returncode
    except subprocess.TimeoutExpired:
        print(f"[{m['id']}] the check did not finish within 3 minutes", file=sys.stderr)
        return 1
    if status != 0:
        print(f"[{m['id']}] the check failed with exit status {status}", file=sys.stderr)
    return status


def published() -> int:
    """Writes the latest release's file names and sizes to docs/src/data/release.json. The buttons link to the
    latest release, so this only has to run again after a release that adds or drops a download."""
    api = REPO.replace("https://github.com/", "https://api.github.com/repos/") + "/releases/latest"
    request = urllib.request.Request(api, headers={"Accept": "application/vnd.github+json"})
    token = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN")
    if token:
        request.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            release = json.load(response)
    except OSError as error:
        sys.exit(f"release: could not read the latest release: {error}")
    files = {a["name"]: a["size"] for a in sorted(release["assets"], key=lambda a: a["name"])}
    if not files:
        sys.exit(f"release: {release['tag_name']} has no files")
    PUBLISHED.write_text(json.dumps({"version": release["tag_name"], "files": files}, indent=2) + "\n", encoding="utf-8")
    print(f"{PUBLISHED.relative_to(ROOT)}: {release['tag_name']}, {len(files)} files")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0],
                                     formatter_class=argparse.RawDescriptionHelpFormatter, epilog=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("list")
    sub.add_parser("matrix")
    sub.add_parser("published")
    for action in ("deps", "build"):
        p = sub.add_parser(action)
        p.add_argument("project")
        p.add_argument("platform")
    p = sub.add_parser("package")
    p.add_argument("project")
    p.add_argument("platform")
    p.add_argument("--version", required=True, help="release name, for example v1.0.0")
    p.add_argument("--out", default="release-out", help="folder for the archives (default: release-out)")
    p = sub.add_parser("check")
    p.add_argument("project")
    p.add_argument("platform")
    p.add_argument("--out", default="release-out", help="folder that holds the packaged folders (default: release-out)")
    args = parser.parse_args()

    if args.action == "list":
        for m in releasable():
            names = [p if isinstance(p, str) else p["path"] for p in m["release"].get("programs") or []] or [m["release"]["unpack"]]
            print(f"{m['id']:28s} {', '.join(platforms_of(m)):24s} {', '.join(names)}")
        return 0
    if args.action == "matrix":
        print(json.dumps(matrix()))
        return 0
    if args.action == "published":
        return published()
    m = mp.find(args.project)
    if not m.get("release"):
        sys.exit(f"release: {m['id']} has no release section in its project.yaml")
    check_platform(m, args.platform)
    if args.action == "deps":
        print(" ".join(packages(m, args.platform)))
        return 0
    if args.action == "build":
        return build(m, args.platform)
    if args.action == "check":
        return check(m, args.platform, Path(args.out).resolve())
    if not re.fullmatch(r"[A-Za-z0-9._-]+", args.version):
        sys.exit("release: the version may only hold letters, digits, dots, dashes and underscores")
    out = Path(args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    package(m, args.platform, args.version, out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
