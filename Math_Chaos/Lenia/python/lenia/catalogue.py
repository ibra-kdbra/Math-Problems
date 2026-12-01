"""Creature catalogue: patterns together with the rule they live under.

File format (``creatures.json`` at the project root, shared by the Python, browser and Octave
versions)::

    {
      "format": "lenia-creatures/1",
      "creatures": [
        {
          "id": "short-slug", "name": "Display name", "kind": "glider", "family": "Plain",
          "rule": {"radius": 13, "peaks": [1.0], "mu": 0.15, "sigma": 0.015, "dt": 0.1,
                   "kernel": "polynomial", "growth": "polynomial"},
          "rows": 20, "cols": 22,
          "cells": "<base64>",
          "speed": 0.21,
          "notes": "free text",
          "discovered": {"seed": 7, "size": 96, "soup_radius": 16.0, "density": 0.6, "steps": 1500}
        }
      ]
    }

``family`` (optional) groups creatures that share a kind of rule, for example "Rings" or "Life".
``cells`` is the pattern quantised to bytes (value = byte / 255), row-major, base64 encoded.
``speed`` is in cells per unit of simulated time, measured when the creature was catalogued.
"""
from __future__ import annotations

import base64
import binascii
import json
import re
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from .model import Rule

FORMAT = "lenia-creatures/1"
PROJECT_DIR = Path(__file__).resolve().parents[2]
CATALOGUE_PATH = PROJECT_DIR / "creatures.json"
WEB_DATA_PATH = PROJECT_DIR / "web" / "js" / "creatures.js"


KINDS = ("glider", "orbiter", "rotator", "oscillator", "stationary", "unknown")
MAX_FILE_BYTES = 16 * 1024 * 1024   # larger catalogue files are refused
MAX_SIDE = 512                      # largest pattern, in cells per side
MAX_RADIUS = 64
MAX_CREATURES = 2000
_ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,47}")


def quantise(cells: np.ndarray) -> np.ndarray:
    """Round values to the 256 levels the file format can hold."""
    return np.round(np.clip(cells, 0.0, 1.0) * 255.0) / 255.0


def encode_cells(cells: np.ndarray) -> str:
    raw = np.round(np.clip(cells, 0.0, 1.0) * 255.0).astype(np.uint8)
    return base64.b64encode(raw.tobytes()).decode("ascii")


def decode_cells(text: str, rows: int, cols: int) -> np.ndarray:
    try:
        raw = np.frombuffer(base64.b64decode(text, validate=True), dtype=np.uint8)
    except (binascii.Error, ValueError) as err:
        raise ValueError(f"cells are not valid base64: {err}") from None
    if raw.size != rows * cols:
        raise ValueError(f"cells hold {raw.size} values, expected {rows} x {cols}")
    return raw.reshape(rows, cols).astype(np.float64) / 255.0


@dataclass(eq=False)
class Creature:
    id: str
    name: str
    rule: Rule
    cells: np.ndarray
    kind: str = "unknown"
    speed: float = 0.0
    notes: str = ""
    discovered: dict = field(default_factory=dict)
    family: str = ""

    def scaled(self, factor: int) -> "Creature":
        """The same creature at factor times the resolution: every cell becomes a factor x factor block
        and the kernel radius grows by the same factor, so the shape (in units of R) is unchanged."""
        if factor == 1:
            return self
        cells = np.kron(self.cells, np.ones((factor, factor)))
        return Creature(self.id, self.name, self.rule.with_(radius=self.rule.radius * factor), cells,
                        self.kind, self.speed * factor, self.notes, dict(self.discovered), self.family)

    def to_dict(self) -> dict:
        rows, cols = self.cells.shape
        entry = {"id": self.id, "name": self.name, "kind": self.kind}
        if self.family:
            entry["family"] = self.family
        entry.update(rule=self.rule.to_dict(), rows=rows, cols=cols, cells=encode_cells(self.cells),
                     speed=round(float(self.speed), 4), notes=self.notes)
        if self.discovered:
            entry["discovered"] = self.discovered
        return entry

    @classmethod
    def from_dict(cls, entry: dict) -> "Creature":
        """A creature from a catalogue entry; raises ValueError (never anything else) for malformed input."""
        validate_entry(entry)
        return cls(id=entry["id"], name=entry.get("name", entry["id"]), rule=Rule.from_dict(entry["rule"]),
                   cells=decode_cells(entry["cells"], entry["rows"], entry["cols"]),
                   kind=entry.get("kind", "unknown"), speed=float(entry.get("speed", 0.0)),
                   notes=entry.get("notes", ""), discovered=dict(entry.get("discovered", {})),
                   family=entry.get("family", ""))


def _number(value, what: str, low: float, high: float, *, integer: bool = False) -> float:
    ok = isinstance(value, int) if integer else isinstance(value, (int, float))
    if not ok or isinstance(value, bool) or not np.isfinite(value) or not low <= value <= high:
        raise ValueError(f"{what} must be {'an integer' if integer else 'a number'} in [{low:g}, {high:g}]")
    return value


def validate_entry(entry) -> None:
    """Check one catalogue entry from an untrusted source: types, ranges and sizes. Raises ValueError."""
    if not isinstance(entry, dict):
        raise ValueError("a creature must be a JSON object")
    ident = entry.get("id")
    if not isinstance(ident, str) or not _ID.fullmatch(ident):
        raise ValueError("id must be 1-48 characters of a-z, 0-9, '-' and '_'")
    for key, limit in (("name", 80), ("family", 40), ("notes", 600)):
        if key in entry and not (isinstance(entry[key], str) and len(entry[key]) <= limit):
            raise ValueError(f"{key} must be text of at most {limit} characters")
    if entry.get("kind", "unknown") not in KINDS:
        raise ValueError(f"kind must be one of {', '.join(KINDS)}")
    rows = _number(entry.get("rows"), "rows", 1, MAX_SIDE, integer=True)
    cols = _number(entry.get("cols"), "cols", 1, MAX_SIDE, integer=True)
    if not isinstance(entry.get("cells"), str) or len(entry["cells"]) > 4 * rows * cols // 3 + 8:
        raise ValueError("cells must be a base64 string of rows x cols bytes")
    decode_cells(entry["cells"], rows, cols)   # valid base64 of exactly rows x cols bytes
    if "speed" in entry:
        _number(entry["speed"], "speed", 0, 1000)
    rule = entry.get("rule")
    if not isinstance(rule, dict):
        raise ValueError("rule must be an object")
    peaks = rule.get("peaks", [1.0])
    if not isinstance(peaks, list) or not 1 <= len(peaks) <= 8:
        raise ValueError("rule.peaks must be a list of 1 to 8 numbers")
    for p in peaks:
        _number(p, "a ring peak", 0, 1)
    if "radius" in rule:
        _number(rule["radius"], "rule.radius", 1, MAX_RADIUS, integer=True)
    for key, low, high in (("mu", 0, 1), ("sigma", 1e-6, 1), ("dt", 1e-6, 1)):
        if key in rule:
            _number(rule[key], f"rule.{key}", low, high)
    for key in ("kernel", "growth"):
        if key in rule and not isinstance(rule[key], str):
            raise ValueError(f"rule.{key} must be text")
    Rule.from_dict(rule)   # names and the remaining constraints


def parse_catalogue(text: str, source: str = "catalogue") -> list[Creature]:
    """Creatures from the text of a catalogue file (also validates every entry)."""
    try:
        data = json.loads(text)
    except json.JSONDecodeError as err:
        raise ValueError(f"{source}: not JSON ({err})") from None
    if not isinstance(data, dict) or data.get("format") != FORMAT:
        raise ValueError(f"{source}: not a {FORMAT} file")
    entries = data.get("creatures")
    if not isinstance(entries, list) or len(entries) > MAX_CREATURES:
        raise ValueError(f"{source}: creatures must be a list of at most {MAX_CREATURES} entries")
    creatures = []
    for number, entry in enumerate(entries):
        try:
            creatures.append(Creature.from_dict(entry))
        except ValueError as err:
            raise ValueError(f"{source}: creature {number}: {err}") from None
    ids = [c.id for c in creatures]
    if len(set(ids)) != len(ids):
        raise ValueError(f"{source}: duplicate creature ids")
    return creatures


def read_catalogue(path: Path | str = CATALOGUE_PATH) -> list[Creature]:
    path = Path(path)
    if path.stat().st_size > MAX_FILE_BYTES:
        raise ValueError(f"{path}: larger than {MAX_FILE_BYTES >> 20} MB")
    return parse_catalogue(path.read_text(encoding="utf-8"), str(path))


def catalogue_json(creatures: list[Creature]) -> str:
    """The catalogue as JSON text: one creature per block, readable in a diff."""
    body = ",\n".join("    " + json.dumps(c.to_dict(), separators=(", ", ": ")) for c in creatures)
    return '{\n  "format": "%s",\n  "creatures": [\n%s\n  ]\n}\n' % (FORMAT, body)


def write_catalogue(creatures: list[Creature], path: Path | str = CATALOGUE_PATH) -> None:
    Path(path).write_text(catalogue_json(creatures), encoding="utf-8")


def find(name: str, creatures: list[Creature] | None = None) -> Creature:
    """A creature by id or (case-insensitive) display name."""
    creatures = read_catalogue() if creatures is None else creatures
    key = name.strip().lower()
    for c in creatures:
        if key in (c.id.lower(), c.name.lower()):
            return c
    raise KeyError(f"no creature named {name!r}; known: {', '.join(c.id for c in creatures)}")


def web_data_js(catalogue_path: Path | str = CATALOGUE_PATH) -> str:
    """The catalogue wrapped as a classic script, so the browser app also works from file://."""
    text = Path(catalogue_path).read_text(encoding="utf-8").rstrip("\n")
    return ("// Generated from creatures.json by `python -m lenia export-js`. Do not edit by hand.\n"
            "(function (root) {\n"
            "  'use strict';\n"
            f"  const catalogue = {text};\n"
            "  if (typeof module === 'object' && module.exports) module.exports = catalogue;\n"
            "  else root.LeniaCreatures = catalogue;\n"
            "})(typeof self !== 'undefined' ? self : this);\n")
