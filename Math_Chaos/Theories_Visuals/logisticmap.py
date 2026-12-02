"""Bifurcation diagram of the logistic map x_{n+1} = r x_n (1 - x_n).

Usage: python logisticmap.py [--save [PATH]]   (the r range is in parameters.py)
"""

import matplotlib.pyplot as plt
import numpy as np

from chaos import bifurcation, parse_args, show_or_save
from parameters import endv, inv


def make_figure(r_start, r_end, r_step=0.0001, iterations=599, keep=200, x0=None):
    """Plot the last `keep` of `iterations` iterates for every r in [r_start, r_end) and return the figure."""
    if x0 is None:
        x0 = np.random.rand()  # one random start, shared by every r
    r_values = np.arange(r_start, r_end, r_step)
    tail = bifurcation(r_values, x0, iterations, keep)
    fig, ax = plt.subplots()
    fig.set_size_inches(16, 9)
    ax.plot(np.broadcast_to(r_values, tail.shape).ravel(), tail.ravel(), "b.", markersize=0.02)
    ax.set(xlabel="r", ylabel="x (population)", title="Logistic Map")
    return fig


def main(argv=None):
    args = parse_args(__doc__.splitlines()[0], "LogisticMap.png", argv)
    show_or_save(make_figure(inv, endv), args.save)


if __name__ == "__main__":
    main()
