"""Test functions for the Firefly Algorithm demo and tests.

Each takes a 1-D NumPy array ``x`` and returns a float.
"""

import numpy as np


def quadratic(x):
    """The README example: minimum -19/3 at x = (-8/3, -10/3)."""
    x1, x2 = x[0], x[1]
    return x1**2 - x1 * x2 + x2**2 + 2 * x1 + 4 * x2 + 3


def sphere(x):
    """sum x_i^2; minimum 0 at the origin."""
    x = np.asarray(x, dtype=float)
    return float(np.dot(x, x))


def rastrigin(x):
    """10 D + sum (x_i^2 - 10 cos(2 pi x_i)); minimum 0 at the origin."""
    x = np.asarray(x, dtype=float)
    return float(10 * x.size + np.sum(x**2 - 10 * np.cos(2 * np.pi * x)))


def styblinski_tang(x):
    """(1/2) sum (x_i^4 - 16 x_i^2 + 5 x_i); minimum -39.16617 D at x_i = -2.903534."""
    x = np.asarray(x, dtype=float)
    return float(0.5 * np.sum(x**4 - 16 * x**2 + 5 * x))
