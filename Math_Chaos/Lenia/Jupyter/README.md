# Lenia in a Jupyter notebook

`Lenia.ipynb` is a short, non-interactive demonstration of Lenia, the continuous cellular
automaton by Bert Wang-Chak Chan (first described in the preprint *Lenia: Biology of Artificial
Life*, arXiv:1812.05433, December 2018; published in Complex Systems 28(3), 2019). The model code
lives in [`lenia.py`](lenia.py), which the notebook imports; both are adapted from the upstream
[Chakazul/Lenia](https://github.com/Chakazul/Lenia) notebook (MIT licence, see
[`../LICENSE.md`](../LICENSE.md)).

## Run it

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt jupyterlab
.venv/bin/jupyter lab Lenia.ipynb
```

`requirements.txt` holds NumPy, Matplotlib, IPython and ipywidgets for the notebook, plus pytest,
nbclient, nbformat and ipykernel for the tests. The notebook is stored without outputs. `LENIA_FRAMES`
in the environment sets the number of frames per animation (default 100).

## The model

The world `A` is a `SIZE x SIZE` grid (256 x 256 by default) of values in [0, 1] that wraps round
at the edges. One step of `Lenia.calc_once()`:

```python
world_FFT = np.fft.fft2(self.world)
self.potential = np.roll(np.real(np.fft.ifft2(self.kernel_FFT * world_FFT)), self.mid, (0, 1))  # U = K * A
self.delta = self.delta_func(self.potential)                                                    # G(U)
if is_update:
    self.world = np.maximum(0, np.minimum(1, self.world + self.delta * self.dt))                # clip(A + dt G(U), 0, 1)
```

The pieces, all methods of the `Lenia` class in `lenia.py`:

| Function | What it computes |
| --- | --- |
| `set_params(R, peaks, mu, sigma, dt, kernel_type, delta_type)` | the parameters below |
| `kernel_core(r)` | one ring profile on r in [0, 1]: `(4 r (1 - r))^4` (kernel_type 0, quad4) or `exp(4 - 1 / (r (1 - r)))` (1, bump4); 1 at r = 1/2, 0 at the ends |
| `kernel_shell(r)` | the kernel at distance r (in units of R): `len(peaks)` concentric rings, ring i scaled by `peaks[i]`, zero for r >= 1 |
| `delta_func(n)` | the growth function G: `2 max(0, 1 - (n - mu)^2 / (9 sigma^2))^4 - 1` (delta_type 0) or `2 exp(-(n - mu)^2 / (2 sigma^2)) - 1` (1); +1 at n = mu, -1 far from it |
| `calc_kernel()` | the kernel on the grid, normalised to sum 1, and its FFT `kernel_FFT` |
| `calc_once()` | one time step (above) |
| `load_cells(id)`, `multiply_cells(n)`, `add_cells()` | load a preset creature, scale it up n times (R grows with it), place it in the middle |

| Parameter | Meaning |
| --- | --- |
| `R` | kernel radius in cells: the spatial resolution |
| `peaks` | heights of the kernel's rings, e.g. `[1]` or `[1/2, 2/3, 1]` |
| `mu`, `sigma` | the neighbourhood density that makes cells grow, and the tolerance around it |
| `dt` | time step (`1/T`); smaller steps approach continuous time |

Presets: 0 is *Orbium bicaudatus* (`R=13, mu=0.15, sigma=0.014, dt=0.1`), a glider; 1 is
*Rotorbium* (`R=13, mu=0.156, sigma=0.0224, dt=0.1`), a rotator. The notebook shows a three-ring
kernel (`R=52, peaks=[1/2, 2/3, 1], mu=0.3, sigma=0.03`), then animates Orbium scaled up 4 times
(`R=52`), and ends with a widget to choose a creature.

## Tests

```bash
.venv/bin/python -m pytest
```

runs `tests/test_lenia.py`: the kernel core and shell values, the growth function, the kernel
normalisation, clipping, that Orbium keeps its mass within 10 % over 200 steps while moving, and a
headless execution of the notebook with `LENIA_FRAMES=10` (a few seconds; the final `interact`
cell occasionally keeps nbclient waiting for its 30 s cell timeout).
