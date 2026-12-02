"""Lorenz attractor three ways: scipy odeint, forward Euler and scipy solve_ivp (RK45).

Usage: python 3D_Lorenz_Attractor.py [--save [PATH]]   (parameters are in parameters.py)
"""

import matplotlib.pyplot as plt
import numpy as np
from matplotlib.collections import LineCollection
from scipy.integrate import odeint, solve_ivp

from chaos import euler, lorenz_rhs, parse_args, show_or_save
from parameters import beta, rho, sigma


def gradient_line3d(ax, xs, ys, zs, cmap, alpha=1, linewidth=1):
    """
    Plots a gradient-colored line in 3D on the given Axes3D ax.
    """
    # Normalize to [0,1]
    norm = plt.Normalize(zs.min(), zs.max())
    colors = cmap(norm(zs))
    segments = [
        np.array([[xs[i - 1], ys[i - 1]], [xs[i], ys[i]]]) for i in range(1, len(xs))
    ]

    # Create a LineCollection from the segments and set its colors
    lc = LineCollection(segments, colors=colors, alpha=alpha, linewidth=linewidth)

    # 3D position of the segments
    z_segments = np.array([zs[i - 1 : i + 1] for i in range(1, len(zs))])

    # Add the LineCollection to the axis
    ax.add_collection3d(lc, zs=z_segments.mean(axis=1))

    return lc


def make_figure(s, r, b):
    """Integrate the Lorenz system with three methods and return the figure."""
    # First subplot: scipy odeint (LSODA); odeint wants f(y, t, ...)
    t = np.linspace(0, 100, 10000)
    positions1 = odeint(lorenz_rhs, [1.0, 1.0, 1.0], t, args=(s, r, b), tfirst=True)
    positions2 = odeint(lorenz_rhs, [1.0, 1.0, -1.0], t, args=(s, r, b), tfirst=True)

    # Create a figure with 3 subplots
    fig = plt.figure(figsize=[18, 6])
    fig.suptitle("3D Lorenz Attractor", fontsize=16)

    ax1 = fig.add_subplot(131, projection="3d")
    ax1.set_xlabel("X Axis")
    ax1.set_ylabel("Y Axis")
    ax1.set_zlabel("Z Axis")
    ax1.grid(True)
    ax1.plot(
        positions1[:, 0],
        positions1[:, 1],
        positions1[:, 2],
        alpha=1,
        color="red",
        linewidth=1,
    )

    cmap1 = plt.cm.spring
    gradient_line3d(
        ax1,
        positions2[:, 0],
        positions2[:, 1],
        positions2[:, 2],
        cmap1,
        alpha=1,
        linewidth=1,
    )

    # Second subplot: forward Euler with dt = 0.01
    ax2 = fig.add_subplot(132, projection="3d")
    xs, ys, zs = euler(lorenz_rhs, (0.0, 1.0, 1.05), 0.01, 10000, args=(s, r, b)).T
    ax2.plot(xs, ys, zs, color="dodgerblue", lw=0.5)
    ax2.set_xlabel("X Axis")
    ax2.set_ylabel("Y Axis")
    ax2.set_zlabel("Z Axis")

    # Third subplot: scipy solve_ivp (RK45) with dense output
    ax3 = fig.add_subplot(133, projection="3d")
    soln = solve_ivp(lorenz_rhs, (0, 100), (0, 1, 1.05), args=(s, r, b), dense_output=True)
    t_new = np.linspace(0, 100, 10000)
    x, y, z = soln.sol(t_new)
    se = 10
    cmap = plt.cm.prism  # define colormap for third figure
    for i in range(0, 10000 - se, se):
        ax3.plot(
            x[i : i + se + 1],
            y[i : i + se + 1],
            z[i : i + se + 1],
            color=cmap(i / 10000),
            alpha=0.4,
        )
    ax3.set_xlabel("X Axis")
    ax3.set_ylabel("Y Axis")
    ax3.set_zlabel("Z Axis")

    # ! Uncomment if you wish to adjust the spacing between subplots
    # plt.subplots_adjust(hspace=0.05, wspace=0.05)  # hspace adjusts height, wspace adjusts width

    fig.tight_layout()
    return fig


def main(argv=None):
    args = parse_args(__doc__.splitlines()[0], "3d_lorenz.png", argv)
    show_or_save(make_figure(sigma, rho, beta), args.save)


if __name__ == "__main__":
    main()
