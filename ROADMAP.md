# Roadmap

This repository is a collection of computational-mathematics projects written over several years in
C, C++, Java, Go, Python and JavaScript, plus a documentation site in `docs/`. This roadmap takes it
from "a folder of experiments" to a validated, continuously tested body of work with a documentation
site that presents it properly.

The work is split the way a divide-and-conquer algorithm splits a problem: each phase is broken into
sub-phases small enough to finish and verify on their own, and nothing moves to the next phase until
its exit criteria are met.

```mermaid
flowchart LR
    P0[0 · Groundwork] --> P1[1 · Audit & backlog]
    P1 --> P2[2 · Foundation]
    P2 --> P3[3 · Build & correctness]
    P3 --> P4[4 · Testing & validation]
    P2 --> P5[5 · CI/CD]
    P4 --> P5
    P3 --> P6[6 · Docs content]
    P5 --> P7[7 · Docs platform]
    P6 --> P7
    P7 --> P8[8 · Knowledge graph]
    P8 --> P9[9 · New features]
```

Every phase from 2 onwards is a GitHub milestone, and every task in it is an issue carrying `type:`,
`area:`, `priority:` and `size:` labels. Each phase has one `epic` issue that tracks its sub-phases.

## Working rules

- **Nothing lands unverified.** A change is done when it builds from a clean checkout, its tests pass,
  and (once Phase 5 lands) CI is green. Bug fixes come with a test that failed before the fix.
- **One issue, one pull request.** Commits follow Conventional Commits (`fix(lorenz): ...`).
- **Branches:** work happens on `dev`; `main` only receives reviewed merges from `dev`.
- **Signed commits** under the maintainer's identity.

---

## Phase 0 · Groundwork

| Step | Exit criteria |
| --- | --- |
| 0.1 Sync `dev` with `main` | `dev` contains every commit on `main` |
| 0.2 Toolchains for every language in the repo | gcc/clang, CMake, SFML, Qt 6, GLFW, Java 21, Go, Python 3, Node 22 available |

## Phase 1 · Audit & backlog

| Step | Exit criteria |
| --- | --- |
| 1.1 Build and run every sub-project out of tree | build status recorded per project |
| 1.2 Read every project for correctness, memory safety, security, licensing and docs accuracy | findings carry file/line evidence |
| 1.3 Label taxonomy and phase milestones | labels and milestones exist on GitHub |
| 1.4 Open one issue per finding, plus one epic per phase | backlog is complete and deduplicated |

## Phase 2 · Foundation & hygiene

Clean the ground before building on it.

- **2.1 Legal & attribution.** Several projects are derived from third-party open-source work. Each gets
  its upstream licence file and a credit line; anything that cannot be redistributed (for example
  commercial audio) is removed. A root `THIRD_PARTY_NOTICES.md` lists them all.
- **2.2 Repository layout.** Consistent, path-safe directory names (no spaces or parentheses; fix the
  `Mandlebrot` misspelling), and every reference updated in the same change.
- **2.3 Weight loss.** Committed executables and build outputs removed; duplicated media stored once;
  oversized GIFs converted to video or compressed.
- **2.4 Scaffolding.** `.editorconfig`, `.gitattributes`, issue and pull-request templates,
  `SECURITY.md`, `CODEOWNERS`.
- **2.5 Project manifests.** Every sub-project gets a `project.yaml` (name, languages, build, run, test
  commands, dependencies, math concepts, related projects). CI, the docs site and the knowledge graph
  all read this one file, so the three can never drift apart.

## Phase 3 · Build & correctness

Every project builds from a clean checkout with one documented command.

- **3.1 Native C/C++.** CMake for every native project, warnings on (`-Wall -Wextra`), one root
  superbuild that builds them all.
- **3.2 JVM and Go.** Gradle wrapper and Go module updated to supported versions.
- **3.3 Python.** `pyproject.toml` or pinned `requirements.txt` per project; scripts runnable headless.
- **3.4 Web apps.** Load without console errors; vendored libraries pinned or replaced.
- **3.5 Correctness and safety fixes.** The `type: bug` and `type: security` issues from the audit,
  highest priority first.

## Phase 4 · Testing & validation

- **4.1 Test harnesses.** GoogleTest for C/C++, pytest, `go test`, JUnit.
- **4.2 Mathematical validation.** Known values and invariants: primes and totients, matrix identities,
  cipher round-trips and published test vectors, derivative rules, Lyapunov behaviour and attractor
  bounds, fractal membership of known points, optimiser convergence on standard benchmark functions.
- **4.3 Sanitizers and fuzzing.** ASan/UBSan runs for native code; fuzzing for parsers such as `dnslib`.

## Phase 5 · CI/CD

- **5.1 Lint and format** (clang-format, ruff, gofmt, prettier) with pre-commit hooks.
- **5.2 Build and test matrix** generated from the `project.yaml` manifests.
- **5.3 Static analysis** (CodeQL, cppcheck) and Dependabot.
- **5.4 Docs pipeline:** build, link check and preview deployment on every pull request.

## Phase 6 · Docs content

- **6.1 Content model.** Typed frontmatter for project pages and concept pages.
- **6.2 Project pages.** Each covers what it is, the mathematics (definitions, theorems, derivations),
  the algorithm and its complexity, how to build and run it, a gallery, and references. Every claim
  matches the code.
- **6.3 Concept pages.** Shared ideas such as dynamical systems, iterated function systems, cellular
  automata, metaheuristics, number theory and public-key cryptography, each linking to the projects
  that use them.

## Phase 7 · Docs platform

Keep Astro, whose content collections, MDX and islands suit this site well, and replace the Starlight
template with the project's own design system.

- **7.1 Design tokens and layout shell.** Typography tuned for mathematics, light and dark themes,
  responsive layout.
- **7.2 Component library.** `Definition`, `Theorem`, `Proof`, numbered equations, figures with captions,
  diagrams rendered at build time, interactive charts, source links, code tabs.
- **7.3 Navigation and search.** Static search index, breadcrumbs, previous and next links.
- **7.4 Quality budgets.** Accessibility checks, image optimisation and a performance budget enforced
  in CI.

## Phase 8 · Knowledge graph

An Obsidian-style graph that connects projects, mathematical concepts and languages.

- **8.1 Graph data.** Built at compile time from the manifests, frontmatter and `[[wiki-links]]` in pages.
- **8.2 Graph view.** A full-site force-directed graph with filters, plus a local graph on every page.
- **8.3 Portfolio mode.** A presentation view for showing the work.
- **8.4 Obsidian compatibility.** The content folder opens as an Obsidian vault with the same links.

## Phase 9 · New features

- Browser ports of native demos (WebAssembly or WebGL) so they run inside the docs.
- New projects that fill gaps in the graph.
