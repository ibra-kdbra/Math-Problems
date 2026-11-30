"""Tests for chaos.py and the plotting scripts. Run with: python -m pytest (from this folder or the repo root)."""

import importlib.util
import os
import subprocess
import sys
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pytest
from scipy.integrate import solve_ivp

import chaos

HERE = Path(__file__).resolve().parent.parent
SIGMA, RHO, BETA = 10.0, 28.0, 8.0 / 3.0


# --- Lorenz system -----------------------------------------------------------------------------


def test_lorenz_rhs_vanishes_at_the_fixed_points():
    points = chaos.lorenz_fixed_points(SIGMA, RHO, BETA)
    assert len(points) == 3
    np.testing.assert_allclose(points[1], [8.48528137, 8.48528137, 27.0], rtol=1e-8)
    np.testing.assert_allclose(points[2], [-8.48528137, -8.48528137, 27.0], rtol=1e-8)
    for p in points:
        np.testing.assert_allclose(chaos.lorenz_rhs(0.0, p, SIGMA, RHO, BETA), 0.0, atol=1e-12)


def test_lorenz_rhs_values():
    np.testing.assert_allclose(chaos.lorenz_rhs(0.0, (1.0, 2.0, 3.0), SIGMA, RHO, BETA), [10.0, 23.0, 2.0 - 8.0])


def test_only_the_origin_is_fixed_below_rho_1():
    assert len(chaos.lorenz_fixed_points(SIGMA, 0.5, BETA)) == 1


def euler_error(dt, t_end=0.5, y0=(0.0, 1.0, 1.05)):
    """Largest difference between forward Euler and a tight RK45 solution on [0, t_end]."""
    steps = int(round(t_end / dt))
    ys = chaos.euler(chaos.lorenz_rhs, y0, dt, steps, args=(SIGMA, RHO, BETA))
    times = np.arange(steps + 1) * dt
    ref = solve_ivp(chaos.lorenz_rhs, (0, t_end), y0, args=(SIGMA, RHO, BETA), t_eval=times, rtol=1e-10, atol=1e-12)
    return np.max(np.abs(ys - ref.y.T)), np.max(np.abs(ref.y))


def test_euler_matches_rk45_for_short_times():
    # The trajectory grows to |z| ~ 42 by t = 0.5, so compare relative to its size.
    error, scale = euler_error(1e-5)
    assert error / scale < 1e-3


def test_euler_is_first_order():
    coarse, _ = euler_error(1e-3)
    fine, _ = euler_error(1e-4)
    assert 8 < coarse / fine < 12  # ten times smaller steps, about ten times smaller error


def test_euler_with_the_scripts_step_reproduces_the_original_loop():
    dt, steps, y0 = 0.01, 200, (0.0, 1.0, 1.05)
    ys = chaos.euler(chaos.lorenz_rhs, y0, dt, steps, args=(SIGMA, RHO, BETA))
    x, y, z = y0
    for i in range(steps):
        x, y, z = (x + SIGMA * (y - x) * dt, y + (RHO * x - y - x * z) * dt, z + (x * y - BETA * z) * dt)
    np.testing.assert_allclose(ys[-1], [x, y, z], rtol=1e-12)


# --- Logistic map ------------------------------------------------------------------------------


def test_logistic_map_converges_to_the_fixed_point():
    xs = chaos.logistic_orbit(2.5, 0.3, 1000)
    assert chaos.logistic_fixed_point(2.5) == pytest.approx(0.6)
    assert xs[-1] == pytest.approx(0.6, abs=1e-12)


def test_logistic_map_converges_to_the_period_2_cycle():
    low, high = chaos.logistic_period2(3.2)
    assert (low, high) == pytest.approx((0.5130445, 0.7994555), abs=1e-6)
    xs = chaos.logistic_orbit(3.2, 0.3, 1000)
    assert sorted(xs[-2:]) == pytest.approx([low, high], abs=1e-9)
    # A 2-cycle: f(low) = high and f(high) = low
    assert 3.2 * low * (1 - low) == pytest.approx(high)
    assert 3.2 * high * (1 - high) == pytest.approx(low)


def test_logistic_map_at_r_4_stays_in_the_unit_interval():
    xs = chaos.logistic_orbit(4.0, 0.3, 10000)
    assert np.all((xs >= 0) & (xs <= 1))


def test_bifurcation_matches_single_orbits():
    r_values = np.array([2.5, 3.2, 3.5])
    tail = chaos.bifurcation(r_values, 0.3, 599, 200)
    assert tail.shape == (200, 3)
    for j, r in enumerate(r_values):
        np.testing.assert_allclose(tail[:, j], chaos.logistic_orbit(r, 0.3, 599)[400:], rtol=1e-12)
    assert np.allclose(tail[:, 0], 0.6)
    assert len(np.unique(np.round(tail[:, 2], 6))) == 4  # period 4 at r = 3.5


# --- Scripts -----------------------------------------------------------------------------------

SCRIPTS = ["2D_Lorenz_Attractor.py", "3D_Lorenz_Attractor.py", "logisticmap.py"]


def load(name):
    spec = importlib.util.spec_from_file_location(name.removesuffix(".py"), HERE / name)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize("name", SCRIPTS)
def test_scripts_import_without_side_effects(name, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    plt.close("all")
    module = load(name)
    assert callable(module.main) and callable(module.make_figure)
    assert plt.get_fignums() == []
    assert list(tmp_path.iterdir()) == []


def test_without_save_the_figure_is_shown(monkeypatch):
    shown = []
    monkeypatch.setattr(plt, "show", lambda *a, **k: shown.append(True))
    load("2D_Lorenz_Attractor.py").main([])
    assert shown == [True]
    plt.close("all")


def test_save_works_from_another_directory_and_leaves_assets_alone(tmp_path):
    before = {p.name: p.stat().st_mtime_ns for p in (HERE / "assets").iterdir()}
    out = tmp_path / "x.png"
    env = dict(os.environ, MPLBACKEND="Agg")
    result = subprocess.run(
        [sys.executable, str(HERE / "2D_Lorenz_Attractor.py"), "--save", str(out)],
        cwd=tmp_path, env=env, capture_output=True, text=True, timeout=120,
    )
    assert result.returncode == 0, result.stderr
    assert out.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
    after = {p.name: p.stat().st_mtime_ns for p in (HERE / "assets").iterdir()}
    assert after == before


def test_save_without_a_path_writes_to_the_output_folder():
    args = chaos.parse_args("x", "LogisticMap.png", ["--save"])
    assert Path(args.save) == chaos.OUTPUT_DIR / "LogisticMap.png"
    assert chaos.parse_args("x", "LogisticMap.png", []).save is None
