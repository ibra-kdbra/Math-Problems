"""Tests for lenia.py and a headless run of Lenia.ipynb. Run with: python -m pytest"""

import os
import time
from pathlib import Path

import numpy as np
import pytest

from lenia import PRESETS, Lenia

HERE = Path(__file__).resolve().parent.parent


def model(kernel_type=0, delta_type=0, size=64, R=13, peaks=(1,), mu=0.15, sigma=0.014, dt=0.1):
    m = Lenia(size)
    m.set_params(R=R, peaks=np.array(peaks), mu=mu, sigma=sigma, dt=dt,
                 kernel_type=kernel_type, delta_type=delta_type)
    return m


@pytest.mark.parametrize("kernel_type", [0, 1])
def test_kernel_core_peaks_at_one_half_and_vanishes_at_the_ends(kernel_type):
    m = model(kernel_type=kernel_type)
    assert m.kernel_core(np.array(0.5)) == pytest.approx(1.0)
    assert m.kernel_core(np.array(0.0)) == pytest.approx(0.0)
    assert m.kernel_core(np.array(1.0)) == pytest.approx(0.0)
    r = np.linspace(0, 1, 101)
    k = m.kernel_core(r)
    assert np.all((k >= 0) & (k <= 1))
    np.testing.assert_allclose(k, k[::-1], atol=1e-12)  # symmetric about r = 1/2


def test_kernel_core_formulas():
    r = np.array([0.1, 0.3, 0.7])
    np.testing.assert_allclose(model(0).kernel_core(r), (4 * r * (1 - r)) ** 4)
    np.testing.assert_allclose(model(1).kernel_core(r), np.exp(4 - 1 / (r * (1 - r))))


def test_kernel_shell_has_one_ring_per_peak():
    m = model(peaks=(0.5, 2 / 3, 1))
    # Ring i covers r in [i/3, (i+1)/3) and peaks at its middle with height peaks[i]
    np.testing.assert_allclose(m.kernel_shell(np.array([1 / 6, 1 / 2, 5 / 6])), [0.5, 2 / 3, 1])
    assert m.kernel_shell(np.array(1.0)) == 0
    assert m.kernel_shell(np.array(1.5)) == 0


def test_growth_function():
    m = model(delta_type=0, mu=0.15, sigma=0.014)
    assert m.delta_func(np.array(0.15)) == pytest.approx(1.0)
    assert m.delta_func(np.array(0.15 + 3 * 0.014)) == pytest.approx(-1.0)
    assert m.delta_func(np.array(0.15 - 3 * 0.014)) == pytest.approx(-1.0)
    assert m.delta_func(np.array(0.9)) == pytest.approx(-1.0)
    g = model(delta_type=1, mu=0.15, sigma=0.014)
    assert g.delta_func(np.array(0.15)) == pytest.approx(1.0)
    assert g.delta_func(np.array(0.15 + 0.014)) == pytest.approx(2 * np.exp(-0.5) - 1)


@pytest.mark.parametrize("peaks", [(1,), (0.5, 2 / 3, 1)])
def test_normalised_kernel_sums_to_one(peaks):
    m = model(peaks=peaks, size=128, R=26)
    m.calc_kernel()
    assert m.kernel_sum > 0
    # The FFT of the normalised kernel at frequency 0 is its sum
    assert m.kernel_FFT[0, 0].real == pytest.approx(1.0)
    assert np.sum(m.kernel / m.kernel_sum) == pytest.approx(1.0)


def test_uniform_world_has_uniform_potential():
    m = model()
    m.calc_kernel()
    m.world = np.full((64, 64), 0.15)
    m.calc_once(is_update=False)
    np.testing.assert_allclose(m.potential, 0.15, atol=1e-12)
    np.testing.assert_allclose(m.delta, 1.0, atol=1e-9)


def test_update_is_clipped_to_the_unit_interval():
    m = model(mu=0.5, sigma=0.01, dt=0.5)
    m.calc_kernel()
    m.world = np.random.default_rng(0).random((64, 64))
    for _ in range(5):
        m.calc_once()
        assert m.world.min() >= 0 and m.world.max() <= 1


def test_presets_load():
    for i, (name, params, cells) in enumerate(PRESETS):
        m = Lenia(64)
        m.load_cells(i)
        assert m.name == name and m.R == params["R"] and m.mu == params["mu"]
        assert m.cells.shape == np.array(cells).shape


def test_orbium_is_a_glider_that_keeps_its_mass():
    m = Lenia(64)
    m.clear_world()
    m.load_cells(0)  # Orbium: R = 13, mu = 0.15, sigma = 0.014, dt = 0.1
    m.calc_kernel()
    m.add_cells()
    m0 = m.world.sum()

    def centroid(world):
        # Circular mean, because the world wraps round
        angles = 2 * np.pi * np.arange(world.shape[0]) / world.shape[0]
        cy = np.angle(np.sum(world.sum(axis=1) * np.exp(1j * angles)))
        cx = np.angle(np.sum(world.sum(axis=0) * np.exp(1j * angles)))
        return np.array([cx, cy]) * world.shape[0] / (2 * np.pi)

    c0 = centroid(m.world)
    for _ in range(200):
        m.calc_once()
    assert abs(m.world.sum() / m0 - 1) < 0.10  # mass within 10 %
    shift = (centroid(m.world) - c0 + 32) % 64 - 32
    assert np.hypot(*shift) > 2  # it moved: not a static pattern


def test_notebook_runs_headless():
    nbformat = pytest.importorskip("nbformat")
    nbclient = pytest.importorskip("nbclient")
    nb = nbformat.read(HERE / "Lenia.ipynb", as_version=4)
    os.environ["LENIA_FRAMES"] = "10"
    try:
        start = time.monotonic()
        # A short per-cell timeout: headless, the last cell (an ipywidgets `interact`) sometimes keeps
        # nbclient waiting until the timeout before it moves on, without an error.
        nbclient.NotebookClient(nb, timeout=30, kernel_name="python3", resources={"metadata": {"path": str(HERE)}}).execute()
        elapsed = time.monotonic() - start
    finally:
        del os.environ["LENIA_FRAMES"]
    errors = [o for c in nb.cells if c.cell_type == "code" for o in c.outputs if o.output_type == "error"]
    assert errors == []
    assert elapsed < 120
