"""Test functions for the Flower Pollination demo and tests.

Each takes a 1-D sequence ``x`` and returns a float.
"""

import numpy as np


def sphere(x):
    """sum x_i^2; minimum 0 at the origin."""
    x = np.asarray(x, dtype=float)
    return float(np.dot(x, x))


def rastrigin(x):
    """10 D + sum (x_i^2 - 10 cos(2 pi x_i)); minimum 0 at the origin."""
    x = np.asarray(x, dtype=float)
    return float(10 * x.size + np.sum(x**2 - 10 * np.cos(2 * np.pi * x)))


def rosenbrock(x):
    """sum_{i=1}^{D-1} [100 (x_{i+1} - x_i^2)^2 + (1 - x_i)^2]; minimum 0 at (1, ..., 1).

    Valid for any D >= 2.
    """
    x = np.asarray(x, dtype=float)
    head, tail = x[:-1], x[1:]
    return float(np.sum(100.0 * (tail - head**2) ** 2 + (1.0 - head) ** 2))


def six_hump_camel(x):
    """(4 - 2.1 x^2 + x^4 / 3) x^2 + x y + (-4 + 4 y^2) y^2.

    Two global minima f = -1.0316285 at (0.0898, -0.7126) and (-0.0898, 0.7126);
    usually searched on [-3, 3] x [-2, 2].
    """
    x1, x2 = float(x[0]), float(x[1])
    return (4 - 2.1 * x1**2 + x1**4 / 3) * x1**2 + x1 * x2 + (-4 + 4 * x2**2) * x2**2
