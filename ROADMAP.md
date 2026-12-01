# Roadmap

This repository is a collection of computational-mathematics projects (chaos, fractals, number theory,
numerical linear algebra, cryptography, metaheuristics, artificial life) written in C, C++, Java, Go,
Python and JavaScript, plus a documentation site in `docs/`. This roadmap takes it from a folder of
experiments to a validated, continuously tested body of work with a documentation site that presents it
properly.

The work is split the way a divide-and-conquer algorithm splits a problem: each phase is broken into
sub-phases small enough to finish and verify on their own, every sub-phase is a checklist of issues, and a
phase is closed only when its exit criteria hold.

```mermaid
flowchart LR
    P0["0 · Groundwork"] --> P1["1 · Audit & backlog"]
    P1 --> P2["2 · Foundation"]
    P2 --> P3["3 · Build & correctness"]
    P3 --> P4["4 · Testing & validation"]
    P2 --> P5["5 · CI/CD"]
    P4 --> P5
    P3 --> P6["6 · Docs content"]
    P5 --> P7["7 · Docs platform"]
    P6 --> P7
    P7 --> P8["8 · Knowledge graph"]
    P8 --> P9["9 · New features"]
```

## How the work is tracked

| Phase | Milestone | Epic | Issues |
| --- | --- | --- | ---: |
| 2 · Foundation & hygiene | [milestone](https://github.com/ibra-kdbra/Math-Problems/milestones) | [#408](https://github.com/ibra-kdbra/Math-Problems/issues/408) | 61 |
| 3 · Build & correctness | [milestone](https://github.com/ibra-kdbra/Math-Problems/milestones) | [#409](https://github.com/ibra-kdbra/Math-Problems/issues/409) | 186 |
| 4 · Testing & validation | [milestone](https://github.com/ibra-kdbra/Math-Problems/milestones) | [#410](https://github.com/ibra-kdbra/Math-Problems/issues/410) | 35 |
| 5 · CI/CD | [milestone](https://github.com/ibra-kdbra/Math-Problems/milestones) | [#411](https://github.com/ibra-kdbra/Math-Problems/issues/411) | 12 |
| 6 · Docs content | [milestone](https://github.com/ibra-kdbra/Math-Problems/milestones) | [#412](https://github.com/ibra-kdbra/Math-Problems/issues/412) | 53 |
| 7 · Docs platform | [milestone](https://github.com/ibra-kdbra/Math-Problems/milestones) | [#413](https://github.com/ibra-kdbra/Math-Problems/issues/413) | 25 |
| 8 · Knowledge graph | [milestone](https://github.com/ibra-kdbra/Math-Problems/milestones) | [#414](https://github.com/ibra-kdbra/Math-Problems/issues/414) | 3 |
| 9 · New features | [milestone](https://github.com/ibra-kdbra/Math-Problems/milestones) | [#415](https://github.com/ibra-kdbra/Math-Problems/issues/415) | 20 |

Every issue carries four labels: `type:` (bug, build, security, legal, docs, test, ...), `area:` (top-level
directory), `priority:` and `size:`. Small, self-contained tasks are also labelled `good first issue`.
Priorities mean:

- **P0:** broken build, crash, memory-safety or security bug, or a licensing problem
- **P1:** wrong results or a major gap
- **P2:** quality and hygiene
- **P3:** nice to have

## Progress

| Phase | Status |
| --- | --- |
| 0 · Groundwork | ✅ Done |
| 1 · Audit & backlog | ✅ Done: 395 issues (#11–#407) and 8 epics (#408–#415) |
| 2 · Foundation & hygiene | ✅ Done, except shrinking the git history ([#50](https://github.com/ibra-kdbra/Math-Problems/issues/50): the tree went from 143 MB to 42 MB; the history is unchanged by decision) |
| 3 · Build & correctness | ✅ Done: every project builds from a clean checkout and passes its smoke run in CI |
| 4 · Testing & validation | ✅ Done: every project has automated tests (unit, reference vectors, sanitizers, fuzzing, browser) |
| 5 · CI/CD | ✅ Done: Projects matrix from the manifests, Docs (build + 285 e2e tests), static analysis (CodeQL, cppcheck, sanitizers), lint, pre-commit, Dependabot. Release automation ([#306](https://github.com/ibra-kdbra/Math-Problems/issues/306)) is open |
| 6 · Docs content | 🟡 Every project page rewritten from its code; one shared page template ([#307](https://github.com/ibra-kdbra/Math-Problems/issues/307)) and a frontmatter pass ([#317](https://github.com/ibra-kdbra/Math-Problems/issues/317)) remain |
| 7 · Docs platform | ✅ Done: in-house Astro site replaces Starlight (design tokens, layout, academic components, Mermaid, charts, search, SEO, accessibility). Open: snippet imports ([#375](https://github.com/ibra-kdbra/Math-Problems/issues/375)), a second locale ([#384](https://github.com/ibra-kdbra/Math-Problems/issues/384)), images still copied into docs ([#368](https://github.com/ibra-kdbra/Math-Problems/issues/368)) |
| 8 · Knowledge graph | ✅ Done: graph.json, the interactive graph page, concept and domain pages with backlinks and local graphs |
| 9 · New features | ⏳ Not started: the feature issues [#389](https://github.com/ibra-kdbra/Math-Problems/issues/389)–[#407](https://github.com/ibra-kdbra/Math-Problems/issues/407) |

At the time of writing, 369 of the 395 audit issues are fixed on `dev`; they close on GitHub when `dev` is merged
into `main`.

Phase 2, done:

- Every project is original MIT work ([#25](https://github.com/ibra-kdbra/Math-Problems/issues/25)). All 23 projects that held code from other
  repositories were rewritten from scratch in clean-room conditions, with tests:
  - first the six whose sources had no licence: the JPEG codec ([#12](https://github.com/ibra-kdbra/Math-Problems/issues/12)), Equa Plot ([#14](https://github.com/ibra-kdbra/Math-Problems/issues/14)),
    the firefly ([#30](https://github.com/ibra-kdbra/Math-Problems/issues/30)), bat-search ([#31](https://github.com/ibra-kdbra/Math-Problems/issues/31)) and flower-pollination ([#32](https://github.com/ibra-kdbra/Math-Problems/issues/32)) optimisers, and path
    planning ([#33](https://github.com/ibra-kdbra/Math-Problems/issues/33));
  - then the other 17, which had carried their authors' licence files.
  
  LeaPHI fetches Dear ImGui at build time instead of keeping a copy. [`THIRD_PARTY.md`](THIRD_PARTY.md), generated from
  the manifests by `scripts/third_party.py`, records that the tree holds no third-party code, and CI
  fails if it goes stale.
- The commercial audio in Chaos_Dotter was removed ([#21](https://github.com/ibra-kdbra/Math-Problems/issues/21)). LeaPHI's non-free Triangle library
  was replaced by its own constrained Delaunay triangulation ([#22](https://github.com/ibra-kdbra/Math-Problems/issues/22)).
- Committed binaries removed.
- Ignore rules, line endings, `.editorconfig`, security policy, issue forms and `CODEOWNERS` added.
- `project.yaml` manifests for all 33 projects, plus the concept vocabulary and a validator.

Phase 2, also done: names without spaces or parentheses, enforced in CI ([#40](https://github.com/ibra-kdbra/Math-Problems/issues/40), [#48](https://github.com/ibra-kdbra/Math-Problems/issues/48), [#55](https://github.com/ibra-kdbra/Math-Problems/issues/55)),
the full code of conduct ([#51](https://github.com/ibra-kdbra/Math-Problems/issues/51)), and 100 MB of unused media removed from the tree ([#50](https://github.com/ibra-kdbra/Math-Problems/issues/50), still open
for the history).

Phase 3: every fix is verified against its original reproduction. That covered compile and link
failures, ASan/UBSan crashes, fuzzing, a cross-site scripting payload in a browser, published test
vectors (NIST, RFC 4231, RFC 4493) and known mathematical values.

## Working rules

- **Nothing lands unverified.** A change is done when it builds from a clean checkout, its tests pass and,
  once Phase 5 lands, CI is green. A bug fix comes with a test that failed before the fix.
- **One issue, one pull request.** Reference the issue (`Fixes #123`). Commits follow Conventional
  Commits, for example `fix(lorenz): use the stage argument in the RK4 right-hand side`.
- **Branches.** Work happens on `dev`; `main` receives reviewed merges from `dev`.
- **Signed commits** under the maintainer's identity.
- **Phase order.** P0 items inside a phase come first. Later phases can start on sub-phases whose
  inputs are ready (the CI skeleton does not need every project fixed first).

---

## State at the audit (November 2026)

Every project was built out of tree with its own build system, compiled again with `-Wall -Wextra`, run
under AddressSanitizer and UndefinedBehaviorSanitizer where it is native code, smoke-run headless (`xvfb`,
headless Chromium), and checked against known mathematical values, published test vectors and the claims
on its docs page.

- **33 projects plus the docs site.** 8 projects do not build from a clean checkout and one more
  crashes on its own sample input. Only 3 projects have tests, and one of those suites does not compile.
- **No continuous integration.** The only workflow file sits in a sub-directory, where GitHub never
  runs it.
- **395 issues filed:** 39 P0, 92 P1, 174 P2, 90 P3. 357 of them were reproduced by building,
  running or diffing; the rest cite exact source lines.
- **Licensing needs a pass.** Most projects build on existing open-source work. Several are missing
  their upstream licence file or credit, and some carry licences (GPL-3.0, AGPL-3.0, Commons Clause,
  non-commercial) that the root MIT licence cannot cover. Phase 2.1 fixes this first.
- **Docs pages drift from the code.** Several pages describe features that the code does not have.

| Project | Stack | Build | Status at audit | Tests | Issues | P0 |
| --- | --- | --- | --- | --- | ---: | ---: |
| `Encoder_Decoder/dnslib` | C++ | CMake | ⚠️ builds, warnings | yes | 11 | 4 |
| `Encoder_Decoder/image_en-decoding` | C++ | Make | ⚠️ builds, warnings | no | 5 | 1 |
| `Equations_Field/Differentiator` | C++ | Make | ⚠️ builds, crashes at run time | no | 16 | 2 |
| `Equations_Field/Equa_Plot` | C++, Python | CMake | ⚠️ builds, warnings | no | 8 | 1 |
| `Mandlebrot/Fractal-gh` | JavaScript | none | ✅ works | no | 8 | 1 |
| `Mandlebrot/Mandelbrot-Coloring` | C++ | CMake | ❌ fails | no | 9 | 2 |
| `Mandlebrot/Mandelbrot-set-explorer` | Python | none | ✅ works | no | 11 | 0 |
| `Math_Chaos/Buddhabrot_Computation` | C++ | Make | ⚠️ builds, warnings | no | 13 | 0 |
| `Math_Chaos/Chaos-Equations(Art)` | C++ | MSBuild | ❌ fails | no | 7 | 0 |
| `Math_Chaos/Chaos_Dotter` | JavaScript | none | ✅ works | no | 10 | 1 |
| `Math_Chaos/Chaos_Patterns` | C++ | Make | ⚠️ builds, warnings | no | 16 | 0 |
| `Math_Chaos/GenePool` | JavaScript | none | ✅ works | no | 7 | 1 |
| `Math_Chaos/Gravity_Particles` | C++ | CMake | ⚠️ builds, warnings | no | 9 | 0 |
| `Math_Chaos/LeaPHI` | C++, C | CMake | ⚠️ builds, warnings | no | 15 | 1 |
| `Math_Chaos/Lenia` | JavaScript, Jupyter, MATLAB | none | ✅ works | no | 8 | 1 |
| `Math_Chaos/Lorenz-Attractor` | C++ | Make | ⚠️ builds, warnings | no | 10 | 0 |
| `Math_Chaos/Particle_Life` | Java | Gradle | ❌ fails | no | 8 | 2 |
| `Math_Chaos/PerlinNoise` | C++ | Make | ✅ builds | no | 5 | 1 |
| `Math_Chaos/Physarum` | Go | go | ⚠️ builds, warnings | yes | 10 | 1 |
| `Math_Chaos/Primordial-Particle-System` | JavaScript | none | ✅ works | no | 9 | 1 |
| `Math_Chaos/Theories_Visuals` | Python | none | ✅ works | no | 7 | 0 |
| `Number_Theory` | C++, QML | CMake | ⚠️ builds, warnings | no | 34 | 1 |
| `PySpace` | Python | none | ✅ works | no | 9 | 1 |
| `Security_Algorithms/Cryptographic_Clang` | C | Make | ⚠️ builds, warnings | no | 16 | 3 |
| `Security_Algorithms/Cryptography-Analysis` | C | CMake | ❌ fails | no | 14 | 1 |
| `Security_Algorithms/SOLvatore` | Python | none | ❌ fails | no | 5 | 1 |
| `Sorting_algorithms_Visualization` | C++ | qmake | ❌ fails | no | 12 | 3 |
| `Sparse_Matrix` | C++ | CMake | ❌ fails | yes | 11 | 3 |
| `Unique_Algorithms/FireflyAlgorithm` | Python | none | ✅ works | no | 5 | 1 |
| `Unique_Algorithms/Many_Objective_Cooperative_Bat_Searching` | Python | none | ⚠️ works, warnings | no | 9 | 1 |
| `Unique_Algorithms/Metaheuristic_Flower_Pollination` | Python | none | ❌ fails | no | 7 | 2 |
| `Unique_Algorithms/Path_planning` | Python | none | ✅ works | no | 9 | 1 |
| `Unique_Algorithms/Quine-McCluskey` | Python | none | ✅ works | no | 5 | 0 |
| `docs` (site) | Astro, TypeScript | npm | ⚠️ builds, warnings | no | 35 | 0 |
| Repository and CI | | | | | 22 | 1 |

---

## Phase 0 · Groundwork ✅

| Step | Exit criteria |
| --- | --- |
| 0.1 Sync `dev` with `main` | `dev` contains every commit on `main` |
| 0.2 Toolchains for every language in the repo | gcc/clang, CMake, Qt 6, SFML, GLFW, Java 21, Go, Python 3, Node 22 available |

## Phase 1 · Audit & backlog ✅

| Step | Exit criteria |
| --- | --- |
| 1.1 Build and run every project out of tree | build status recorded per project (table above) |
| 1.2 Read every project for correctness, memory safety, security, licensing and docs accuracy | findings carry file/line evidence |
| 1.3 Label taxonomy and one milestone per phase | labels and milestones exist on GitHub |
| 1.4 One issue per finding, deduplicated, plus one epic per phase | 395 issues and 8 epics open |

## Phase 2 · Foundation & hygiene

Clean the ground before building on it.

| Sub-phase | What it covers | Exit criteria |
| --- | --- | --- |
| 2.1 Legal and attribution | Upstream licence files and credits for every third-party component; replace or remove what cannot be redistributed | `THIRD_PARTY.md` (or REUSE metadata) covers every project; root README states the licence situation truthfully |
| 2.2 Repository layout | Path-safe names (no spaces or parentheses), `Mandlebrot` → `Mandelbrot`, case collisions | `git ls-files` shows no spaces, parentheses or case-only duplicates; every reference updated; old docs URLs redirect |
| 2.3 Weight loss | Committed executables and object files, duplicated media, oversized GIFs and unreferenced assets | no compiled artifacts tracked; each image stored once; no single asset over 2 MB without a reason |
| 2.4 Scaffolding and manifests | `.editorconfig`, `.gitattributes`, templates, `SECURITY.md`, `CODEOWNERS`, a `project.yaml` per project and a root task runner | every project has a manifest that validates against its JSON Schema |
| 2.5 Per-project hygiene | Dead code, stale vendored libraries, implicit globals, hard-coded paths | per the issues |

The per-project manifest is the spine of everything after this phase: CI, the docs pages and the knowledge
graph all read it, so they cannot drift apart.

```yaml
# Math_Chaos/Lorenz-Attractor/project.yaml (illustrative)
name: Lorenz Attractor
summary: Integrates the Lorenz system and renders the trajectory in 3-D with OpenGL.
languages: [C++]
build: { system: cmake, command: cmake -S . -B build && cmake --build build }
run: ./build/lorenz
test: ctest --test-dir build
dependencies: [OpenGL, GLUT]
concepts: [lorenz-system, ordinary-differential-equations, runge-kutta-methods, strange-attractors]
related: [Math_Chaos/Theories_Visuals, Math_Chaos/Chaos-Equations]
origin: null            # or { url, author, licence } for derived work
licence: MIT
```

## Phase 3 · Build & correctness

Every project builds from a clean checkout with one documented command, and the bugs found in the audit are
fixed. Work one toolchain at a time; inside each, P0 first.

| Sub-phase | Scope | Exit criteria |
| --- | --- | --- |
| 3.1 Native C/C++ | Split by area: Math_Chaos, Number_Theory, Security_Algorithms, Equations_Field, Encoder_Decoder, Sorting, Mandelbrot, Sparse_Matrix | CMake build per project; zero warnings at `-Wall -Wextra`; clean ASan/UBSan smoke run |
| 3.2 Java and Go | Particle_Life (Gradle, JDK 21), Physarum (module path, dependencies) | `./gradlew build` and `go build ./... && go vet ./...` pass |
| 3.3 Python | Pinned dependencies, NumPy 2 and Python 3 compatibility, headless runs | each project installs into a fresh venv and runs with `MPLBACKEND=Agg` |
| 3.4 Browser projects | Console errors, unsafe `eval`, vendored libraries | each page loads in headless Chromium with zero console errors |

Notable correctness work in this phase:

- Runge-Kutta integrators in Lorenz-Attractor that all reduce to explicit Euler.
- The symbolic differentiator's parser and simplifier.
- Solver status codes in Sparse_Matrix.
- Bignum arithmetic and test-vector failures (AES-CMAC, HMAC) in Cryptographic_Clang.
- Parser memory safety in dnslib.
- The golden angle in LeaPHI.

## Phase 4 · Testing & validation

| Sub-phase | Approach |
| --- | --- |
| 4.1 Native C/C++ | GoogleTest or CTest per project; sanitizer builds; fuzzing for parsers such as `dnslib` |
| 4.2 Java and Go | JUnit, `go test` with table-driven cases |
| 4.3 Python | pytest, seeded randomness, benchmark-function convergence checks |
| 4.4 Browser projects | Pure functions extracted into modules and unit-tested; Playwright smoke tests |
| 4.5 Docs site | Playwright smoke tests: no 404s, no console errors, one `h1`, axe clean, no overflow at 375 px |

Validation uses known answers, not just "it runs":

- Number theory: primes, totients and modular inverses.
- Linear algebra: matrix identities and solver residuals.
- Cryptography: published test vectors (FIPS-197, RFC 4231, RFC 4493) and cipher round trips.
- Calculus: derivative rules checked against numeric differentiation.
- Dynamical systems: Lorenz fixed points and integrator convergence order.
- Fractals: membership of known points.
- Metaheuristics: convergence on sphere and Rastrigin.

## Phase 5 · CI/CD

| Sub-phase | Exit criteria |
| --- | --- |
| 5.1 Root workflow skeleton with change detection from manifests | a pull request builds only the projects it touches |
| 5.2 Build and test matrices (C/C++, Python, Gradle, Go, docs) | every project green on `ubuntu-latest` |
| 5.3 Lint and format (clang-format, ruff, gofmt, prettier, shellcheck) and pre-commit hooks | checks pass on the whole tree |
| 5.4 Static analysis (CodeQL, cppcheck), Dependabot, link checker | no new alerts on `dev` |
| 5.5 Docs: build on pull requests, preview deployments, production deployment | each pull request gets a preview URL |

## Phase 6 · Docs content

| Sub-phase | Exit criteria |
| --- | --- |
| 6.1 Site-wide content: root README, Getting Started, one taxonomy for the learning path | the README project index is generated from the manifests |
| 6.2 Project READMEs: what it is, the mathematics, build, run, controls, screenshots, origin | every README follows the template |
| 6.3 Project pages on the docs site | every claim on a page is backed by code; every page links to its source |

## Phase 7 · Docs platform

Keep Astro: its content collections, MDX and islands suit a mathematics site. Replace the Starlight
template with the project's own design system.

| Sub-phase | Deliverables |
| --- | --- |
| 7.1 Foundations | design tokens (colour, type scale, spacing, motion) for light and dark; layout shell (header, sidebar, table of contents, mobile navigation); typed content collections; dependency upgrades |
| 7.2 Component library | `Definition`, `Theorem`, `Lemma`, `Proof`, `Example`, `Algorithm` blocks; numbered equations with shared KaTeX macros; figures with captions; build-time diagrams; interactive charts (time series, phase portraits, bifurcation diagrams); source links and snippets imported from the repo |
| 7.3 Navigation, search and SEO | Pagefind search with facets (language, stage, concept); breadcrumbs, previous/next links; sitemap, canonical URLs, Open Graph images |
| 7.4 Quality budgets | axe-clean pages, responsive images and video instead of multi-MB GIFs, a page-weight budget enforced in CI |

## Phase 8 · Knowledge graph

An Obsidian-style graph that connects projects, mathematical concepts and languages, built at compile time.

```mermaid
flowchart LR
    M["project.yaml manifests"] --> G["graph.json"]
    F["page frontmatter"] --> G
    W["[[wiki-links]] in MDX"] --> G
    G --> V["/graph — full force-directed view"]
    G --> L["local graph on every page"]
    G --> B["backlinks on concept pages"]
```

- **Nodes:** projects, concepts (for example *Lorenz system*, *iterated function systems*,
  *public-key cryptography*), languages and learning-path stages.
- **Edges:** *uses*, *related to*, *prerequisite of*, *implemented in*.
- **8.1 Graph data:** a `graph.json` dataset with a schema, validated in CI.
- **8.2 Graph view:** filtering, search and click-through.
- **8.3 Concept pages:** backlinks and a local graph on every page.
- **8.4 Portfolio mode:** a presentation path through the graph.
- **8.5 Obsidian compatibility:** the content folder opens as an Obsidian vault with the same links.

## Phase 9 · New features

- **9.1 Browser ports:** native demos (Lorenz, Mandelbrot, Chaos Equations, sorting) compiled to
  WebAssembly or rewritten with WebGL so they run inside the docs pages.
- **9.2 Project enhancements:** new parameters, algorithms and visual modes, plus new projects that fill
  gaps in the graph.
