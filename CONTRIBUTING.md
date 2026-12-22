# Contributing to Math-Problems

First off, thank you for considering contributing to Math-Problems! It's people like you that make this journey into computational mathematics and chaos theory such a great resource for students and developers.

## How Can I Contribute?

### 1. 🐛 Reporting Bugs

If you find a bug in a simulation or an algorithm, please open an issue on GitHub!

* **Use a clear and descriptive title.**
* **Describe the exact steps** which reproduce the problem.
* **Provide specific examples** to demonstrate the steps.

### 2. 💡 Suggesting Enhancements

Have an idea for a new algorithm, a better way to visualize a Mandelbrot set, or a new evolutionary parameter for GenePool?

* Open an issue to discuss your idea before writing code. This ensures your work aligns with the project's goals.

### 3. 👩‍💻 Submitting a Pull Request

If you are ready to write code, follow these steps:

1. **Fork the repository.**
2. **Create a branch from `dev`:** `git checkout dev && git checkout -b fix/lorenz-rk4-stages`
3. **Write your code.**
    * *If you are adding a Python script:* Ensure it runs smoothly and pin its dependencies in a `requirements.txt`.
    * *If you are adding C++ code:* Ensure your `CMakeLists.txt` (or `Makefile`) is updated and builds without warnings.
4. **Update the project manifest.** Every project has a `project.yaml` (see *Project manifests* below). Add one for a new project, and keep build, run and test commands current.
5. **Update the Documentation.** If you add a new algorithm, please add a brief explanation to the appropriate section in the Astro documentation (`docs/src/content/docs/`).
6. **Check it the way CI will:** `python3 scripts/mp.py ci <project-id>` and `python3 scripts/validate_manifests.py`.
7. **Commit your changes** using [Conventional Commits](https://www.conventionalcommits.org/):
   `git commit -m "fix(lorenz): use the stage argument in the RK4 right-hand side"`. Reference the issue
   in the body (`Fixes #123`).
8. **Push to the branch:** `git push origin fix/lorenz-rk4-stages`
9. **Open a Pull Request against `dev`.** The template asks how you verified the change.

### Branches

* `dev` is where work happens: open pull requests against it.
* `main` holds reviewed releases; it only receives merges from `dev`.
* One issue per pull request keeps reviews small.

## 🎓 For Students

We especially welcome contributions from students learning algorithms and chaos theory! If you are tackling a "Good First Issue" or just want to add a basic sorting algorithm visualization, don't be afraid to submit a PR. We will review it and help you get it merged.

## 🧰 Setting up your machine

The repository mixes languages, so install only what the project you work on needs:
`python3 scripts/mp.py deps <project-id>` prints its Ubuntu packages, and each project's README lists the
rest. Commands for Ubuntu 24.04 / Debian (macOS: Homebrew; Windows: winget or WSL):

| Language / toolchain | Used by | Ubuntu packages | Homebrew |
| --- | --- | --- | --- |
| C / C++ (gcc 13+ or clang 18+, CMake 3.16+, Make) | most native projects | `build-essential cmake ninja-build pkg-config` | `cmake ninja pkg-config` |
| OpenGL / windowing | Lorenz, LeaPHI, Equa Plot, Chaos Patterns | `libgl-dev libglfw3-dev libglew-dev libglm-dev freeglut3-dev xvfb` | `glfw glew glm freeglut` |
| Qt 6 | Number Theory, Sorting | `qt6-base-dev qt6-declarative-dev qml6-module-qtquick*` | `qt` |
| SFML | Mandelbrot Coloring (fetched by CMake) | `libx11-dev libxrandr-dev libxcursor-dev libxi-dev libudev-dev libfreetype-dev libflac-dev libvorbis-dev libgl1-mesa-dev` | — |
| Python 3.12+ | metaheuristics, path planning, PySpace, Quine-McCluskey, SOLvatore | `python3 python3-venv` | `python` |
| Java 21 (Gradle wrapper included) | Particle Life | `openjdk-21-jdk` | `openjdk@21` |
| Go (version in `go.mod`) | Physarum | `golang` | `go` |
| A browser | the JavaScript simulations (serve with `python3 -m http.server`) | — | — |
| Node.js 22.12+ | the docs site | — | `node` |

Python projects keep their dependencies in a per-project virtual environment (`.venv/`, ignored by git);
their manifests create it in the build step.

### The docs site

```sh
cd docs
npm ci
npm run dev        # http://localhost:4321
npm run build      # what CI builds
```

## ➕ Adding a new project

- [ ] A directory under the matching area (`Math_Chaos/`, `Unique_Algorithms/`, …), named without spaces or
      parentheses.
- [ ] A `README.md`: what it is, the mathematics (with formulas and references), build, run, test, controls.
- [ ] A `project.yaml` with working `build`, `run` (with a `headless` command for CI where possible) and
      `test` commands; `python3 scripts/validate_manifests.py` passes. CI picks the project up automatically.
- [ ] Tests that check real properties (known values, invariants, reference implementations), seeded.
- [ ] Original work only: do not copy code, fonts or media from other projects. Use libraries through the
      build system (CMake FetchContent, pip, npm, Gradle, Go modules) instead of committing them. Then run
      `python3 scripts/third_party.py` and `python3 scripts/readme_index.py` to refresh `THIRD_PARTY.md`
      and the README index.
- [ ] A docs page under `docs/src/content/docs/` and its path in the manifest's `docs` field.
- [ ] `python3 scripts/mp.py ci <id>` passes from a clean checkout.

## 🪝 Pre-commit hooks

The hooks in [`.pre-commit-config.yaml`](.pre-commit-config.yaml) run the repository checks on the files
you commit:
* large files (over 1 MB), compiled binaries, case-only name clashes and private keys are rejected;
* YAML and JSON must parse, and line endings must be consistent;
* manifests are validated, and `THIRD_PARTY.md` and the README index must be up to date;
* relative Markdown links must resolve.

```sh
pip install pre-commit
pre-commit install            # run on every commit
pre-commit run --all-files    # check the whole tree
```

## 📦 Large files

* Do not commit binaries, build outputs, virtual environments or `node_modules`.
* Keep images small: screenshots as optimised PNG/JPEG/WebP, ideally under 300 KB each; prefer a short
  MP4/WebM over a large GIF.
* Generated data that a program can recreate belongs in `.gitignore`, not in the repository.

## 📝 Coding Style

* Try to keep your code well-commented. Mathematical algorithms can be dense, so explain *why* the code does what it does, not just *what* it does.
* If you are writing interactive visualizations, strive for real-time performance (e.g., 60 FPS for OpenGL applications).


## 🗂️ Project manifests

Each project directory contains a `project.yaml` that describes it in a machine-readable way. CI, the
documentation site and the knowledge graph all read these files, so they are the single source of truth.

```yaml
schema: 1
id: lorenz-attractor              # unique slug
name: Lorenz Attractor
summary: One or two sentences on what it does and how.
domain: dynamical-systems         # a domain id from knowledge/concepts.yaml
languages: [C++]
build:
  system: make                    # cmake | make | qmake | msbuild | gradle | go | python | static | manual
  commands: [make]                # run from the project directory
  requires: { apt: [freeglut3-dev] }
run: { command: ./lorenz, gui: true, headless: timeout 10 xvfb-run -a ./lorenz }
test: null                        # or { command: ctest --test-dir build }
license: MIT                      # SPDX id for this directory
upstream: null                    # or { url, author, ref } for work derived from another project
concepts: [lorenz-system, runge-kutta-methods, strange-attractors]
related: [theories-visuals]       # ids of other projects
docs: math-chaos/lorenz-attractor # page under docs/src/content/docs
ci: { timeout: 20 }               # optional CI hints: skip (with a reason), toolchains, python, timeout
status: working                   # working | broken
```

- The full schema is [`schemas/project.schema.json`](schemas/project.schema.json).
- Concepts must exist in [`knowledge/concepts.yaml`](knowledge/concepts.yaml); add a new concept there (with a
  one-line summary and its domain) before using it.
- Validate before opening a pull request:

  ```sh
  pip install -r scripts/requirements.txt
  python3 scripts/validate_manifests.py
  ```

## 🛠️ Building any project with `scripts/mp.py`

`scripts/mp.py` runs a project's build, test and headless commands straight from its manifest. CI runs the
same commands, so a project that passes locally passes in CI.

```sh
python3 scripts/mp.py list                    # every project with its status and build system
python3 scripts/mp.py deps lorenz-attractor   # apt packages it needs
python3 scripts/mp.py ci lorenz-attractor     # build, test, then a headless smoke run
python3 scripts/mp.py run lorenz-attractor    # start it
python3 scripts/mp.py all build               # build everything, then print a summary table
```

A project is named by its `id` or its directory. Commands run in the project directory; a Python project's
`.venv/bin` comes first on `PATH` once its build step has created the environment.

The **Projects** workflow builds, tests and smoke-runs each project that a push or pull request changes
(every project when `scripts/`, `schemas/` or the workflow change, on the weekly schedule, and on a manual
run). Projects marked `status: broken` are still built and reported but do not fail the run. The `ci-ok`
job summarises the result.

## 📦 Releases and downloads

A project becomes a download when its manifest has a `release` section, read by `scripts/release.py`:

```yaml
release:
  programs: [build/mandelbrot]          # what the build makes; the first is the main one (.exe added on Windows)
  files: [data]                         # files or folders the programs read at run time
  platforms: [linux, windows, macos]    # the default
  run: ./mandelbrot                     # shown in the download's README.txt
  check: ./mandelbrot --render check.png --size 200x200   # ends by itself; run in the packaged folder
```

Packages for the other platforms go under `build.requires`: `brew` (macOS) and `msys2` (Windows, MSYS2 UCRT64
names without the `mingw-w64-ucrt-x86_64-` prefix). `release.build` replaces the build commands where a
platform needs other ones, and `qt: true` deploys the Qt libraries on Windows. The schema describes every
field.

```sh
python3 scripts/release.py list                               # projects with a release section
python3 scripts/release.py build perlin-noise linux
python3 scripts/release.py package perlin-noise linux --version v1.0.0
python3 scripts/release.py check perlin-noise linux          # runs the packaged program once
```

The **Release** workflow builds, packages and checks every download on Windows, macOS (Apple silicon) and
Linux whenever a push to `dev` changes a manifest or the release scripts.

To publish a release, open **Actions → Release → Run workflow**, keep the branch `main`, type a version such
as `v1.0.0` and run it. The programs are built into a hidden draft; when all of them pass, the release is
published and its tag created on that commit. If a build fails, nothing is published: use "Re-run failed
jobs". Pushing a tag does the same:

```sh
git tag -s v1.0.0 -m "Math Problems 1.0.0" && git push origin v1.0.0
```

The release notes list the downloads and the changes since the previous tag, grouped by commit type, so
Conventional Commit subjects become the changelog.

The download buttons on the project pages always open the latest release. The site shows a button for each
file in `docs/src/data/release.json`, so after a release that adds or drops a download, refresh that list:

```sh
python3 scripts/release.py published
```

Thank you for being part of the journey!
