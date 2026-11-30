"""Lorenz attractor integrated with forward Euler: a 3D view and the XY, YZ and XZ projections.

Usage: python 2D_Lorenz_Attractor.py [--save [PATH]]   (parameters are in parameters.py)
"""

import matplotlib.pyplot as plt

from chaos import euler, lorenz_rhs, parse_args, show_or_save
from parameters import beta, rho, sigma


def make_figure(s, r, b, dt=0.01, steps=10000, start=(0.0, 1.0, 1.05)):
    """Integrate the Lorenz system with forward Euler and return the figure."""
    xs, ys, zs = euler(lorenz_rhs, start, dt, steps, args=(s, r, b)).T

    fig = plt.figure(figsize=(10, 7))

    # 3D Plot
    ax1 = fig.add_subplot(2, 2, 1, projection="3d")
    ax1.plot(xs, ys, zs, lw=0.5, color="red")
    ax1.set_xlabel("X Axis")
    ax1.set_ylabel("Y Axis")
    ax1.set_zlabel("Z Axis")
    ax1.set_title("3D Plot")

    # X vs Y plot
    ax2 = fig.add_subplot(2, 2, 2)
    ax2.plot(xs, ys, lw=0.5, color="coral")
    ax2.set_xlabel("X Axis")
    ax2.set_ylabel("Y Axis")
    ax2.set_title("X vs Y")

    # Y vs Z plot
    ax3 = fig.add_subplot(2, 2, 3)
    ax3.plot(ys, zs, lw=0.5, color="springgreen")
    ax3.set_xlabel("Y Axis")
    ax3.set_ylabel("Z Axis")
    ax3.set_title("Y vs Z")

    # X vs Z plot
    ax4 = fig.add_subplot(2, 2, 4)
    ax4.plot(xs, zs, lw=0.5, color="magenta")
    ax4.set_xlabel("X Axis")
    ax4.set_ylabel("Z Axis")
    ax4.set_title("X vs Z")

    fig.tight_layout()
    return fig


def main(argv=None):
    args = parse_args(__doc__.splitlines()[0], "2d_lorenz.png", argv)
    show_or_save(make_figure(sigma, rho, beta), args.save)


if __name__ == "__main__":
    main()
