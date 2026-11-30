# 🦠 Particle Life App

A GUI for the [Particle Life Framework](https://github.com/tom-mohr/particle-life).

- [Download](https://particle-life.com)
- [Documentation](https://particle-life.com/docs)

![Screenshot of the App](./images/demo.png)

## Overview

Thousands of coloured particles move in a square world. Every colour (type) is attracted to or repelled by
every other colour with its own strength, and the rules need not be mutual: red may chase green while green
flees from red. From these few numbers, cell-like clusters, membranes, chains and "creatures" that move
and rotate emerge. Everything can be changed while the simulation runs.

The physics runs in the [particle-life](https://github.com/tom-mohr/particle-life) backend (v0.2.0); this
app draws the particles with OpenGL through [LWJGL](https://www.lwjgl.org/) (GLSL vertex, geometry and
fragment shaders) and builds the control panel with Dear ImGui ([imgui-java](https://github.com/SpaiR/imgui-java)).

## Model

Positions live in the square [-1, 1] x [-1, 1]. With **wrap** on (the default) the square is a torus:
particles leaving one side enter on the other and interact across the border; with wrap off they are
clamped to the edges.

The rules are an n x n **matrix** for n types. Entry `a = M[i][j]`, between -1 and 1 for a random matrix, is
how strongly a particle of type i is pulled towards a particle of type j (negative values push it away).

Only pairs closer than **rmax** interact. For such a pair, let `d` be their distance divided by rmax
(0 < d <= 1). The default accelerator, "particle life" (`AcceleratorProvider.java`), uses `rmin = 0.3` and

```
f(d) = d / rmin - 1                                      for d < rmin   (repulsion, whatever a is)
f(d) = a * (1 - |1 + rmin - 2 d| / (1 - rmin))           for rmin <= d <= 1
```

The first part keeps particles from overlapping: it is -1 at contact and 0 at `rmin`. The second part is a
triangle that is 0 at `rmin`, reaches `a` at `d = (1 + rmin) / 2 = 0.65` and is back to 0 at `rmax`. The
acceleration points along the line between the two particles. Each time step `dt` the backend then updates
every particle (semi-implicit Euler):

```
v <- v * 0.5^(dt / velocity half life) + rmax * force scaling * dt * (sum of the accelerations)
x <- x + v * dt
```

**Velocity half life** is friction: the time after which a particle has lost half of its speed. A shorter
half life means more friction and calmer, more static structures; a longer one gives more energetic,
chaotic motion. By default `dt` is the real time between physics steps ("auto time"); in the advanced GUI it
can be fixed instead.

Other accelerators (advanced GUI, or `v`/`V`): "particle life / r" and "particle life / r^2" divide the same
force by d or d²; "rotator 90deg" pushes sideways (perpendicular to the connection) with strength
`a * (1 - d)`; "rotator attr" pulls with strength `1 - d` in a direction turned by `a * 180` degrees from
the other particle; "planets" ignores the
matrix and attracts with `0.01 / d²` (works best with the velocity half life at its maximum of 1 s).

Defaults: 10,000 particles, 6 types, rmax 0.04, velocity half life 43 ms, force scaling 1.

## Build and run

Requirements: a JDK from 17 to 24 (17 is needed by the Gradle plugins, 24 is the newest JDK that the
Gradle 8.14 wrapper runs on; tested with 21) and a graphics driver with OpenGL 4.1 (core profile). The Gradle wrapper
downloads everything else; the physics backend is fetched from [JitPack](https://jitpack.io).

```sh
./gradlew run          # build and start the app
./gradlew test         # unit tests
./gradlew build        # compile, test, and build the JARs and distributions
```

`./gradlew build` produces `build/libs/Particle_Life-all.jar`, a single JAR with all libraries for the
current operating system, and `build/distributions/Particle_Life-*.zip`, which contain start scripts. The
shaders and palettes are packed into the JARs, so both work from any directory:

```sh
java -jar build/libs/Particle_Life-all.jar          # on macOS: java -XstartOnFirstThread -jar ...
./gradlew installDist && build/install/Particle_Life/bin/Particle_Life
```

On Windows, `./gradlew zipApp` builds `build/zipApp/particle-life-app.zip` with `Particle_Life.exe`, a
bundled JRE, and the shaders and palettes as editable files in `resources/`.

A headless smoke test (used by CI; needs `xvfb`) starts the app on a virtual display and counts exit status
124, "still running when the timeout expired", as success:

```sh
./gradlew installDist
timeout 20 xvfb-run -a build/install/Particle_Life/bin/Particle_Life; test $? -eq 124
```

## Controls

The panel on the left (hide it with `h`) shows the frame rates and these controls:

- **Particles**: particle count, number of types, and the matrix. Click a matrix cell to change it: left
  button +0.2, right button -0.2, middle button 0 (hover to see the value). Below it, choose a matrix
  generator ("fully random", "symmetry", "chains", "snakes", "zero", ...) and press **matrix [m]** to create a
  new matrix; choose a position setter ("uniform", "centered", "ring", "spiral", ...) and press
  **positions [p]**; choose a type setter and press **types [t]** to recolour particles without moving them.
- **Physics**: pause, wrap, rmax, velocity half life, force scaling; in the advanced GUI also the accelerator,
  the number of physics threads and the time step.
- **Graphics**: shader (`src/main/resources/shaders/shaders.yaml`), palette (`src/main/resources/palettes/*.map`),
  particle size, and "clear screen" (off leaves traces).
- **Cursor** (advanced GUI): what left-dragging does (move particles, brush new ones, delete), the cursor
  shape (circle, square, infinity = everything) and size.

Press `a` for the advanced GUI (type histogram, clipboard copy/paste of the matrix as text, cursor settings
and more). Main > Settings has camera speed, zoom step and GUI opacity; Help > Shortcuts lists the keys.

| Input                       | Action                                           |
| --------------------------- | ------------------------------------------------ |
| Left drag                   | Apply the cursor action (default: move particles) |
| Middle drag, arrow keys     | Move the camera                                  |
| Scroll, `+`/`=`, `-`        | Zoom                                             |
| `z` / `Z`                   | Reset zoom / zoom to fit the window              |
| Ctrl + scroll               | Particle size                                    |
| Shift + scroll              | Cursor size                                      |
| Space                       | Pause or resume the physics                      |
| `m` / `p` / `t`             | New matrix / reset positions / reset types       |
| `r` / `R`, `x` / `X`        | Next / previous matrix generator, position setter |
| `v` / `V`                   | Next / previous accelerator                      |
| `s` / `S`, `l` / `L`        | Next / previous shader, palette                  |
| `w`                         | Toggle wrapping                                  |
| `c`                         | Toggle "clear screen" (traces)                   |
| `a`                         | Toggle the advanced GUI                          |
| `h`                         | Hide or show the GUI                             |
| F11, Alt+F4                 | Full screen, quit                                |

## Origin and licence

This app is [tom-mohr/particle-life-app](https://github.com/tom-mohr/particle-life-app) by Tom Mohr, at tag
`v1.2.0` (commit `4b49898`). It is licensed under the GNU General Public License v3.0, included in
[`LICENSE.md`](LICENSE.md), which applies to this directory and takes precedence over the repository's
root licence. The physics backend [tom-mohr/particle-life](https://github.com/tom-mohr/particle-life) (v0.2.0,
GPL-3.0) is a build dependency. Local changes: added Javadoc in `utils/MathUtils.java`; the shaders and
palettes are packed into the JARs (the built JARs and distributions crashed without them) with a clear error
when a resource is missing; updated LWJGL (3.3.6), imgui-java (1.86.12), JOML and the Gradle plugins;
`MatrixParser.parseMatrix` rejects text whose number count is not a square; unit tests.
