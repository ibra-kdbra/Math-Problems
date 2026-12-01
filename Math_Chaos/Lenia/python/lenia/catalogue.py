"""Creature catalogue: patterns together with the rule they live under.

File format (``creatures.json`` at the project root, shared by the Python, browser and Octave
versions)::

    {
      "format": "lenia-creatures/1",
      "creatures": [
        {
          "id": "short-slug", "name": "Display name", "kind": "glider",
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

``cells`` is the pattern quantised to bytes (value = byte / 255), row-major, base64 encoded.
``speed`` is in cells per unit of simulated time, measured when the creature was catalogued.
"""
from __future__ import annotations

import base64
import json
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from .model import Rule

FORMAT = "lenia-creatures/1"
PROJECT_DIR = Path(__file__).resolve().parents[2]
CATALOGUE_PATH = PROJECT_DIR / "creatures.json"
WEB_DATA_PATH = PROJECT_DIR / "web" / "js" / "creatures.js"


def quantise(cells: np.ndarray) -> np.ndarray:
    """Round values to the 256 levels the file format can hold."""
    return np.round(np.clip(cells, 0.0, 1.0) * 255.0) / 255.0


def encode_cells(cells: np.ndarray) -> str:
    raw = np.round(np.clip(cells, 0.0, 1.0) * 255.0).astype(np.uint8)
    return base64.b64encode(raw.tobytes()).decode("ascii")


def decode_cells(text: str, rows: int, cols: int) -> np.ndarray:
    raw = np.frombuffer(base64.b64decode(text), dtype=np.uint8)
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

    def scaled(self, factor: int) -> "Creature":
        """The same creature at factor times the resolution: every cell becomes a factor x factor block
        and the kernel radius grows by the same factor, so the shape (in units of R) is unchanged."""
        if factor == 1:
            return self
        cells = np.kron(self.cells, np.ones((factor, factor)))
        return Creature(self.id, self.name, self.rule.with_(radius=self.rule.radius * factor), cells,
                        self.kind, self.speed * factor, self.notes, dict(self.discovered))

    def to_dict(self) -> dict:
        rows, cols = self.cells.shape
        entry = {"id": self.id, "name": self.name, "kind": self.kind, "rule": self.rule.to_dict(),
                 "rows": rows, "cols": cols, "cells": encode_cells(self.cells),
                 "speed": round(float(self.speed), 4), "notes": self.notes}
        if self.discovered:
            entry["discovered"] = self.discovered
        return entry

    @classmethod
    def from_dict(cls, entry: dict) -> "Creature":
        return cls(id=entry["id"], name=entry.get("name", entry["id"]), rule=Rule.from_dict(entry["rule"]),
                   cells=decode_cells(entry["cells"], entry["rows"], entry["cols"]),
                   kind=entry.get("kind", "unknown"), speed=float(entry.get("speed", 0.0)),
                   notes=entry.get("notes", ""), discovered=dict(entry.get("discovered", {})))


def read_catalogue(path: Path | str = CATALOGUE_PATH) -> list[Creature]:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if data.get("format") != FORMAT:
        raise ValueError(f"{path}: not a {FORMAT} file")
    return [Creature.from_dict(e) for e in data["creatures"]]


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
