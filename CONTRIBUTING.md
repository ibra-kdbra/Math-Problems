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
2. **Create a new branch:** `git checkout -b feature/your-feature-name`
3. **Write your code.**
    * *If you are adding a Python script:* Ensure it runs smoothly and include a `requirements.txt` if needed.
    * *If you are adding C++ code:* Ensure your `CMakeLists.txt` is updated and builds correctly.
4. **Update the project manifest.** Every project has a `project.yaml` (see *Project manifests* below). Add one for a new project, and keep build, run and test commands current.
5. **Update the Documentation.** If you add a new algorithm, please add a brief explanation to the appropriate section in the Astro documentation (`docs/src/content/docs/`).
6. **Commit your changes:** `git commit -m "Add some feature"`
7. **Push to the branch:** `git push origin feature/your-feature-name`
8. **Submit a Pull Request.**

## 🎓 For Students

We especially welcome contributions from students learning algorithms and chaos theory! If you are tackling a "Good First Issue" or just want to add a basic sorting algorithm visualization, don't be afraid to submit a PR. We will review it and help you get it merged.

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

Thank you for being part of the journey!
