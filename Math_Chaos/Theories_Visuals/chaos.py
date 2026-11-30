"""Shared maths and command-line handling for the Theories_Visuals scripts.

Importing this module has no side effects; the plotting scripts and the tests use it.
"""

import argparse
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
OUTPUT_DIR = HERE / "output"  # default for --save (ignored by git); assets/ holds the README images


# --- Lorenz system -----------------------------------------------------------------------------


def lorenz_rhs(t, state, sigma, rho, beta):
    """Right-hand side of the Lorenz system: (dx/dt, dy/dt, dz/dt) at `state` = (x, y, z).

    `t` is unused (the system is autonomous); it is there so the function can be passed to
    scipy's solve_ivp (signature f(t, y, *args)).
    """
    x, y, z = state
    return np.array([sigma * (y - x), x * (rho - z) - y, x * y - beta * z])


def lorenz_fixed_points(sigma, rho, beta):
    """The equilibria of the Lorenz system: the origin and, for rho > 1, C+ and C-."""
    points = [np.zeros(3)]
    if rho > 1:
        c = np.sqrt(beta * (rho - 1))
        points += [np.array([c, c, rho - 1]), np.array([-c, -c, rho - 1])]
    return points


def euler(f, y0, dt, steps, args=()):
    """Forward Euler: y[i+1] = y[i] + dt * f(t_i, y[i], *args). Returns an array of steps + 1 rows."""
    ys = np.empty((steps + 1, len(y0)))
    ys[0] = y0
    for i in range(steps):
        ys[i + 1] = ys[i] + dt * np.asarray(f(i * dt, ys[i], *args))
    return ys


# --- Logistic map ------------------------------------------------------------------------------


def logistic_orbit(r, x0, n):
    """The first n + 1 points x_0 .. x_n of x_{k+1} = r x_k (1 - x_k)."""
    xs = np.empty(n + 1)
    xs[0] = x0
    for k in range(n):
        xs[k + 1] = r * xs[k] * (1 - xs[k])
    return xs


def logistic_fixed_point(r):
    """The non-zero fixed point 1 - 1/r (attracting for 1 < r < 3)."""
    return 1 - 1 / r


def logistic_period2(r):
    """The 2-cycle (r + 1 -/+ sqrt((r + 1)(r - 3))) / (2r), which exists for r > 3."""
    root = np.sqrt((r + 1) * (r - 3))
    return ((r + 1 - root) / (2 * r), (r + 1 + root) / (2 * r))


def bifurcation(r_values, x0, iterations, keep):
    """Iterate the logistic map for every r at once from the same x0 and return the last `keep`
    iterates: an array of shape (keep, len(r_values))."""
    r = np.asarray(r_values, dtype=float)
    x = np.full_like(r, x0)
    tail = np.empty((keep, r.size))
    for k in range(iterations):
        x = r * x * (1 - x)
        if k >= iterations - keep:
            tail[k - (iterations - keep)] = x
    return tail


# --- Command line ------------------------------------------------------------------------------


def parse_args(description, default_name, argv=None):
    """Parse `--save [PATH]`. Without it the figure opens in a window; `--save` alone writes
    output/<default_name> next to the scripts; `--save PATH` writes PATH (relative to the
    current directory)."""
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument(
        "--save",
        nargs="?",
        const=str(OUTPUT_DIR / default_name),
        metavar="PATH",
        help=f"write the figure to PATH (default: output/{default_name}) instead of showing it",
    )
    return parser.parse_args(argv)


def show_or_save(fig, save):
    """Show the figure, or write it to `save` (creating the folder) and print where."""
    import matplotlib.pyplot as plt

    if save:
        path = Path(save)
        path.parent.mkdir(parents=True, exist_ok=True)
        fig.savefig(path)
        print(f"Saved {path}")
        plt.close(fig)
    else:
        plt.show()
