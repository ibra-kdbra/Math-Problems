"""Lenia: a cellular automaton with continuous states, space and time, in NumPy.

Quick start::

    from lenia import Automaton, find
    creature = find("comet")
    world = Automaton(creature.rule, (128, 128))
    world.place(creature.cells)
    world.step(200)
"""
from .analysis import Tracker, centroid, gyration_radius, mass
from .catalogue import Creature, find, read_catalogue
from .model import Automaton, Rule, convolve_direct, convolve_fft, kernel_on_torus, kernel_patch, kernel_spectrum
from .shapes import GROWTH_MAPS, KERNEL_CORES, shell

__all__ = [
    "Automaton", "Creature", "GROWTH_MAPS", "KERNEL_CORES", "Rule", "Tracker", "centroid", "convolve_direct",
    "convolve_fft", "find", "gyration_radius", "kernel_on_torus", "kernel_patch", "kernel_spectrum", "mass",
    "read_catalogue", "shell",
]
