# Chaos Equations

Mathematical art from random two-dimensional quadratic maps, drawn live with SFML and OpenGL.

![Chaos Equations: the equation SJZOAH at t = -0.34](screenshot.png)

## Origin and licence

This is [Chaos Equations](https://github.com/HackerPoet/Chaos-Equations) by **HackerPoet (CodeParade)**,
presented in [the original video](https://youtu.be/fDSIRXmnVvk).
It is used under the MIT licence in [`LICENSE`](LICENSE) (Copyright (c) 2019 HackerPoet). The font
`Roboto-Regular.ttf` is under the Apache License 2.0 ([`FONT_LICENSE.txt`](FONT_LICENSE.txt)).

Changes in this copy: a portable CMake build that embeds the font in the executable (the original loaded it
from a Windows resource and built only with Visual Studio), the pure functions moved to `chaos_math.cpp`
with unit tests, an optional start code on the command line, correct `x²` text on every platform, and a
fixed reverse mode (Space now slows down in the same places as forward playback).

## The math

Each equation is a pair of quadratic maps in `x`, `y` and a time parameter `t`:

    x' = a1 x² + a2 y² + a3 t² + a4 xy + a5 xt + a6 yt + a7 x + a8 y + a9 t
    y' = b1 x² + b2 y² + b3 t² + b4 xy + b5 xt + b6 yt + b7 x + b8 y + b9 t

with every coefficient in {-1, 0, 1}, so there are 3^18 (about 387 million) equations. For each value of
`t`, the point starts at `(x, y) = (t, t)` and the map is applied 800 times; iterate number `i` is drawn
as a dot in its own colour. `t` sweeps from -3 to 3. Many equations escape to infinity, but some are
chaotic and trace attractors that bend and fold as `t` changes. The time step is adaptive: where the
on-screen points move quickly, `t` advances more slowly (down to 1e-7 per step), and while every point is
off screen it jumps ahead by 0.01.

### The 6-letter code

The 18 coefficients are saved as 6 letters. Each group of three coefficients `(c0, c1, c2)` is read as
the base-3 number `a = 9(c0+1) + 3(c1+1) + (c2+1)` (0 to 26) and written as the letter
`"_ABCDEFGHIJKLMNOPQRSTUVWXYZ"[a]`. The first three letters are `x'`, the last three `y'`. All-zero
coefficients give `MMMMMM`; letters are case-insensitive. For example `SJZOAH` is

    x' = x² - y² - xt + x + y + t
    y' = y² - t² - xy - xt - x + y + t

## Build

Needs CMake 3.18+, a C++17 compiler, SFML 2.5 or newer 2.x (graphics, window, system) and OpenGL.

On Ubuntu/Debian:

```bash
sudo apt install cmake g++ libsfml-dev libgl1-mesa-dev
cmake -S . -B build
cmake --build build
ctest --test-dir build          # code format and time-step tests
```

On Windows, install SFML 2.6 for your Visual Studio version, then
`cmake -S . -B build -DSFML_DIR=C:/SFML-2.6.1/lib/cmake/SFML` and `cmake --build build --config Release`.
Copy the SFML DLLs next to `ChaosEquations.exe` (or configure with `-DSFML_STATIC_LIBRARIES=TRUE`).
On macOS, `brew install sfml@2` and pass its prefix with `-DSFML_DIR`. Only the Linux build is tested here.

## Run

```bash
./build/ChaosEquations            # random equations, a new one every sweep of t
./build/ChaosEquations SJZOAH     # start with a given code (repeat mode)
```

The console prints the controls; saved codes are appended to `saved.txt` in the working directory.

## Controls

| Key      | Action                                                            |
|----------|-------------------------------------------------------------------|
| `A`      | Automatic mode: a new random equation after each sweep of t       |
| `R`      | Repeat mode: keep the same equation                               |
| `N`      | New random equation now                                           |
| `C`      | Center and zoom on the points                                     |
| `D`      | Dot size (1, 3, 10 pixels)                                        |
| `I`      | Iteration limit: hide the first 100 iterates of every point       |
| `T`      | Trail length (short, long, permanent, none)                       |
| `P`      | Pause                                                             |
| `LShift` | Hold: slow down (x0.1)                                            |
| `RShift` | Hold: speed up (x10)                                              |
| `Space`  | Hold: play t backwards                                            |
| `S`      | Save the current code to `saved.txt`                              |
| `L`      | Load a code: the window closes, type the 6 letters in the console |
| `Esc`    | Quit                                                              |
