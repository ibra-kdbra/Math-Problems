# Gravity Particles

A raylib particle toy: 100,000 particles are pulled towards the mouse cursor, slowed by friction
and wrapped round the edges of an 800 x 800 window. Moving the mouse stirs them into streams,
swirls and a dense cloud around the cursor.

![100,000 particles gathering around the cursor](screenshot.png)

*A cloud forming around the cursor (centre) and a new one starting where the cursor moved to.*

## Behaviour and physics

Each particle has a position `p` and a velocity `v`; there is no mass and no interaction between
particles. Every frame, with the cursor at `m`:

1. **Pull** towards the cursor: `v -= k * (p - m) / (|p - m| * max(|p - m|, 0.5))`, an
   acceleration of size `k / r` pointing at the cursor. This is gravity in two dimensions, where
   the field of a point mass falls off as `1/r` (not `1/r^2` as in 3D). The distance is softened
   below 0.5 px so a particle on the cursor is not flung away. `k = 1`.
2. **Friction**: `v *= 0.99`, so particles lose energy and settle into the cloud around the
   cursor instead of orbiting forever.
3. **Move**: `p += v`, then wrap round the window edges (a torus), so particles leaving on the
   right come back on the left.

The rates are per frame at 60 frames per second. When the frame rate drops (100,000 particles
are a lot for a slow machine or a software renderer), each step is scaled by the real frame time,
`ts = 60 * GetFrameTime()`: the pull and the move are multiplied by `ts` and the friction becomes
`0.99^ts`, so the particles move at the same speed on screen at 30 and at 60 FPS. A step is capped
at 4 frames (`ts <= 4`), so below 15 FPS the simulation runs slower than real time instead of
jumping. The physics is in `particle.h` (`attract`, `doFriction`, `move`).

## Controls

| Input | Action |
| --- | --- |
| Move the mouse | moves the attractor |
| Esc or the window's close button | quit |

The frame rate is shown in the top-left corner.

## Build and run

Requirements: a C++17 compiler, [CMake](https://cmake.org) 3.25 or later, and
[Ninja](https://ninja-build.org) (used by the `default` preset). raylib 4.0 or later is used when
it is installed; otherwise CMake downloads and builds raylib 5.5 from GitHub with `FetchContent`
(most Linux distributions, Ubuntu 24.04 included, do not package raylib). On Linux that needs the
X11 and OpenGL development headers:

```bash
sudo apt-get install cmake ninja-build libx11-dev libxrandr-dev libxinerama-dev libxcursor-dev libxi-dev libgl1-mesa-dev
```

Then, in this directory:

```bash
cmake --preset=default
cmake --build --preset=default
./build/raylib-particle-toy
```

To build offline, clone raylib 5.5 somewhere and pass
`-DFETCHCONTENT_SOURCE_DIR_RAYLIB=/path/to/raylib` to the first command.

## Tests

```bash
ctest --test-dir build --output-on-failure
```

runs `tests/particle_test.cpp` (no window needed): distance and unit normal, the direction and
`1/r` size of the pull, the multiplier, the softening and the coincident-point case (no NaN),
friction, wrapping at both edges, frame-rate independence (one second at 60 and at 30 FPS ends
within 2 % of the same point), and that `particle.h` can be included from two translation units.

A headless smoke run (it is still running after 10 s, so `timeout` exits with 124):

```bash
timeout 10 xvfb-run -a ./build/raylib-particle-toy
```

## Credits

Built on [raylib](https://www.raylib.com) by Ramon Santamaria (zlib licence), which is downloaded
at build time and not stored in this repository.
