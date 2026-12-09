# Roadmap

What comes next for the repository. Today it holds 33 projects (fractals, chaos, number theory,
cryptography, numerical linear algebra, metaheuristics and artificial life) in C, C++, Java, Go, Python and
JavaScript. Every project builds and passes its tests in CI, and every one can be explored in the browser on
the [docs site](https://docs-math.vercel.app), where a concept graph links them.

## Next

1. **Shareable explorer links.** Every explorer keeps its settings in the page address. A Share button
   copies the link or an embed code, and an embed page shows the explorer alone, for slides and course
   sites.
2. **Downloadable apps.** Tagging a version builds the native projects for Windows, macOS and Linux and
   attaches them to a GitHub release with a changelog, so trying one no longer needs a compiler.
3. **Guided tracks.** Short courses through the concept graph. Each step is an explorer preset, a few
   paragraphs and a "try this" challenge. The first three:
   - *Iteration to chaos:* logistic map, bifurcations, the Lorenz system, strange attractors, fractals.
   - *How encryption works:* modular arithmetic, RSA, block ciphers, cryptanalysis.
   - *Searching and optimising:* sorting, path planning, swarm methods.
4. **New projects** for areas the graph does not cover yet:
   - Fourier epicycles: draw a shape and watch rotating circles rebuild it.
   - Newton fractals and domain colouring: complex functions made visible.
   - Double pendulum: chaos in mechanics, next to the Lorenz system.
   - Random walks and the central limit theorem.
   - Linear maps: the plane transformed, with its eigenvectors in view.
   - L-systems: plants grown from rewriting rules, next to phyllotaxis.
5. **A second language** for the docs site.

## How changes land

- A change is done when it builds from a clean checkout, its tests pass and CI is green. A bug fix comes
  with a test that failed before the fix.
- Work happens on `dev`; `main` receives merges from `dev` through pull requests.
- Commits follow Conventional Commits and are signed.

## Suggest something

Open an issue with the [enhancement form](https://github.com/ibra-kdbra/Math-Problems/issues/new?template=enhancement.yml)
or the [new project form](https://github.com/ibra-kdbra/Math-Problems/issues/new?template=new-project.yml).
To add a project yourself, follow [Adding a new project](CONTRIBUTING.md#-adding-a-new-project).
