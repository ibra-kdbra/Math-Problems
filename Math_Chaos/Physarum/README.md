# Physarum Transport Networks

![Example](./images/black_gold.png)

This is a particle-based simulation inspired by the _Physarum polycephalum_
slime mold.

Details about the algorithm can be found on Sage Jenson's excellent [webpage](https://sagejenson.com/physarum)

The algorithm is surprisingly simple given how complex its outputs appear.
That's the magic of generative algorithms!

## How it works

Each particle (agent) has a position, a heading and a species. Every species has its own trail map, a
grid of floats the size of the image. One step of the model (`pkg/physarum/model.go`) does:

1. **Combine**: for each species, the map it senses is a weighted sum of all trail maps, using a row of the
   attraction table. A species is attracted to its own trail and repelled by the others.
2. **Sense**: each particle reads that map at three points `SensorDistance` ahead of it: straight ahead
   and `SensorAngle` to the left and to the right.
3. **Rotate**: it keeps its heading if the centre reading is the strongest, turns by `RotationAngle` towards
   the stronger side otherwise, and turns randomly left or right if the centre is the weakest.
4. **Move**: it steps `StepDistance` forward. The world wraps around at the edges (a torus).
5. **Deposit**: it adds `DepositionAmount` to its species' trail map.
6. **Diffuse and decay**: each trail map is box-blurred and multiplied by `DecayFactor`.

Each new model picks 2 to 5 species. Their parameters are drawn uniformly from the ranges at the top of
`pkg/physarum/config.go` (sensor and rotation angles 0-120 degrees, sensor distance 0-64 px, step 0.2-2 px).
The attraction table has entries drawn from a normal distribution with mean 1 and standard deviation 0.25
on the diagonal (own species) and mean -1, standard deviation 0.25 elsewhere. Particles are split evenly
between the species. The final image gives each species a colour from a random palette and adds them up.

## Requirements

- Go 1.22 or newer.
- For the interactive viewer, and for `go build ./...` and `go test ./...` (which compile it): cgo with a
  C compiler and the OpenGL and X11 headers. On Debian or Ubuntu:

      sudo apt-get install gcc libgl1-mesa-dev xorg-dev

  The simulation package alone (`go test ./pkg/...`) and the headless renderer need neither.

## Usage

Run the commands from this directory.

### Headless renderer

    go run ./cmd/physarum

This renders random models one after another, forever, until you stop it with Ctrl-C. Each model has
4,194,304 particles (`1 << 22`) on a 1024x1024 grid and runs for 400 iterations; the result is written to
`out<timestamp>.png` in the current directory. The file name is printed when a model starts, followed by
its configurations, attraction table and a parameter summary; the elapsed time is printed when the image
has been written. One image takes about two to three minutes on four cores, and nothing is written before
then. If the current directory is not writable, or an image cannot be saved, the program prints the error
and exits with status 1. The sizes and the iteration count are constants at the top of
`pkg/physarum/run.go`.

### Interactive viewer

    go run ./cmd/viewer
    go run ./cmd/viewer -preset dunes

The viewer opens a 512x512 window and runs a model with 1,048,576 particles (`1 << 20`), showing every
step. It prints each new model's configurations to the terminal. With `-preset NAME` it starts from one of
the hand-picked parameter sets in `cmd/viewer/presets.go` (`cool`, `cyclones`, `dot-grid`, `dunes`,
`untitled`) instead of random species; `go run ./cmd/viewer -h` lists them.

| Key   | Action                                                                                  |
| ----- | --------------------------------------------------------------------------------------- |
| Space | New model: new random species (or the same preset again) and a new palette              |
| R     | Restart the current model from random particle positions                                |
| P     | New random palette                                                                      |
| O     | Shuffle the colours of the current palette between the species                          |
| A     | Auto-level: rescale each species' brightness to the 0.1 and 99.9 percentiles of its map |

Close the window to quit.

### Tests

    go test ./...         # needs the cgo prerequisites above
    go test ./pkg/...     # simulation package only

## Examples

Sample renders from the headless renderer, each with a different random set of species and palette:

![Fourteen sample renders](./images/gallery.jpg)

The full-resolution originals (1024x1024 PNG) were removed from the working tree to keep the repository
small; they remain in the git history under `Math_Chaos/Physarum/images/`.

## Origin and licence

The code in this directory is [fogleman/physarum](https://github.com/fogleman/physarum) by Michael Fogleman
(commit `704dda7`, December 2020). It is included under the MIT licence in [`LICENSE.md`](LICENSE.md),
which applies to this directory. Local changes: the Go module path, maintained dependencies, error
reporting for failed image writes, named viewer presets, and tests.

The model follows Sage Jenson's [Physarum write-up](https://sagejenson.com/physarum), which builds on
Jeff Jones, *Characteristics of Pattern Formation and Evolution in Approximations of Physarum Transport
Networks*, Artificial Life 16(2), 2010.
