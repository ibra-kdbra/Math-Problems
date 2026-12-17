# Roadmap

What comes next for the repository. Today it holds 33 projects (fractals, chaos, number theory,
cryptography, numerical linear algebra, metaheuristics and artificial life) in C, C++, Java, Go, Python and
JavaScript. Every project builds and passes its tests in CI, and every one can be explored in the browser on
the [docs site](https://docs-math.vercel.app), where a concept graph links them. Each explorer can be shared
as a link that keeps its settings, or embedded on its own in slides and course pages. Three
[guided tracks](https://docs-math.vercel.app/tracks/) walk through the projects in short steps.

## Next

1. **Downloadable apps.** Tagging a version builds 19 programs for Windows, macOS and Linux and attaches them
   to a GitHub release with a changelog; the first release comes with the `v1.0.0` tag. Still to come: LeaPHI
   and the two Qt programs on macOS; Lorenz, the Differentiator and the two cryptography tools on Windows;
   dnslib beyond Linux.
2. **New projects** for areas the graph does not cover yet:
   - Fourier epicycles: draw a shape and watch rotating circles rebuild it.
   - Newton fractals and domain colouring: complex functions made visible.
   - Double pendulum: chaos in mechanics, next to the Lorenz system.
   - Random walks and the central limit theorem.
   - Linear maps: the plane transformed, with its eigenvectors in view.
   - L-systems: plants grown from rewriting rules, next to phyllotaxis.
3. **More guided tracks**, for the domains that have none yet: fractals, complex systems, numerical methods and
   symbolic computation.
4. **A second language** for the docs site.

## How changes land

- A change is done when it builds from a clean checkout, its tests pass and CI is green. A bug fix comes
  with a test that failed before the fix.
- Work happens on `dev`; `main` receives merges from `dev` through pull requests.
- Commits follow Conventional Commits and are signed.

## Suggest something

Open an issue with the [enhancement form](https://github.com/ibra-kdbra/Math-Problems/issues/new?template=enhancement.yml)
or the [new project form](https://github.com/ibra-kdbra/Math-Problems/issues/new?template=new-project.yml).
To add a project yourself, follow [Adding a new project](CONTRIBUTING.md#-adding-a-new-project).
