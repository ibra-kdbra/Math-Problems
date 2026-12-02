"""Kernel cores, kernel shells and growth maps against their defining formulas."""
import numpy as np
import pytest

from lenia.shapes import GROWTH_MAPS, KERNEL_CORES, shell


@pytest.mark.parametrize("name", sorted(KERNEL_CORES))
def test_core_is_a_unit_bump_on_the_unit_interval(name):
    core = KERNEL_CORES[name]
    assert core(0.5) == pytest.approx(1.0)
    assert core(0.0) == 0.0 and core(1.0) == 0.0
    assert core(-0.2) == 0.0 and core(1.3) == 0.0
    r = np.linspace(0, 1, 201)
    values = core(r)
    assert np.all((values >= 0) & (values <= 1))
    np.testing.assert_allclose(values, values[::-1], atol=1e-12)  # symmetric about r = 1/2


def test_core_formulas():
    r = np.array([0.1, 0.3, 0.45, 0.8])
    np.testing.assert_allclose(KERNEL_CORES["polynomial"](r), (4 * r * (1 - r)) ** 4)
    np.testing.assert_allclose(KERNEL_CORES["exponential"](r), np.exp(4 - 1 / (r * (1 - r))))
    np.testing.assert_array_equal(KERNEL_CORES["rectangle"](r), [0, 1, 1, 0])


def test_shell_has_one_scaled_ring_per_peak():
    peaks = (0.5, 2 / 3, 1.0)
    # Ring i spans [i/3, (i+1)/3) and peaks in its middle at height peaks[i].
    np.testing.assert_allclose(shell([1 / 6, 1 / 2, 5 / 6], peaks), peaks)
    # Ring boundaries are zeros of the polynomial core.
    np.testing.assert_allclose(shell([0.0, 1 / 3, 2 / 3], peaks), 0.0, atol=1e-12)
    assert shell(1.0, peaks) == 0.0 and shell(2.5, peaks) == 0.0
    # A single ring is just the core.
    r = np.linspace(0, 0.99, 50)
    np.testing.assert_allclose(shell(r, (1.0,), "exponential"), KERNEL_CORES["exponential"](r))


def test_growth_maps():
    mu, sigma = 0.15, 0.015
    g = GROWTH_MAPS["polynomial"]
    assert g(mu, mu, sigma) == pytest.approx(1.0)
    assert g(mu + 3 * sigma, mu, sigma) == pytest.approx(-1.0)
    assert g(mu - 3 * sigma, mu, sigma) == pytest.approx(-1.0)
    assert g(0.9, mu, sigma) == -1.0
    np.testing.assert_allclose(g(mu + sigma, mu, sigma), 2 * (8 / 9) ** 4 - 1)
    gauss = GROWTH_MAPS["gaussian"]
    assert gauss(mu, mu, sigma) == pytest.approx(1.0)
    assert gauss(mu + sigma, mu, sigma) == pytest.approx(2 * np.exp(-0.5) - 1)
    rect = GROWTH_MAPS["rectangle"]
    np.testing.assert_array_equal(rect(np.array([mu, mu + 0.9 * sigma, mu + 1.1 * sigma]), mu, sigma), [1, 1, -1])
    u = np.linspace(0, 1, 1001)
    for name, f in GROWTH_MAPS.items():
        values = f(u, mu, sigma)
        assert values.min() >= -1 and values.max() <= 1, name
