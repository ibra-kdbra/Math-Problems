"""Catalogue of primitive descriptions.

``CATALOGUE`` maps a short name to a function that builds the description; :func:`get` builds
it once and caches it. Every entry describes one round that is meant to be iterated, except
where the summary says that it covers several rounds (then a "round" of the search is that
whole step).
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import partial
from typing import Callable

from ..primitive import Primitive
from . import arx, feistel, permutations, spn, stream


@dataclass(frozen=True)
class Entry:
    build: Callable[[], Primitive]
    summary: str


def _entries() -> dict[str, Entry]:
    entries = {
        "present": Entry(spn.present, "PRESENT, 64-bit SPN with a bit permutation"),
        "gift64": Entry(partial(spn.gift, 64), "GIFT-64"),
        "gift128": Entry(partial(spn.gift, 128), "GIFT-128"),
        "rectangle": Entry(spn.rectangle, "RECTANGLE, bit-sliced 64-bit SPN"),
        "skinny64": Entry(partial(spn.skinny, 64), "SKINNY-64, 4-bit cells"),
        "skinny128": Entry(partial(spn.skinny, 128), "SKINNY-128, 8-bit cells"),
        "midori64": Entry(spn.midori64, "Midori64"),
        "mantis": Entry(spn.mantis_round, "MANTIS forward round"),
        "led": Entry(spn.led, "LED, one round (the key is added every four rounds)"),
        "prince": Entry(spn.prince_round, "PRINCE forward round R_i"),
        "aes": Entry(spn.aes, "AES round with MixColumns"),
        "simon32": Entry(partial(feistel.simon, 32), "Simon32"),
        "simon48": Entry(partial(feistel.simon, 48), "Simon48"),
        "simon64": Entry(partial(feistel.simon, 64), "Simon64"),
        "simon96": Entry(partial(feistel.simon, 96), "Simon96"),
        "simon128": Entry(partial(feistel.simon, 128), "Simon128"),
        "simeck32": Entry(partial(feistel.simeck, 32), "Simeck32"),
        "simeck48": Entry(partial(feistel.simeck, 48), "Simeck48"),
        "simeck64": Entry(partial(feistel.simeck, 64), "Simeck64"),
        "twine": Entry(feistel.twine, "TWINE, generalised Feistel with 16 nibbles"),
        "lblock": Entry(feistel.lblock, "LBlock"),
        "des": Entry(feistel.des, "DES round (without IP and FP)"),
        "sm4": Entry(feistel.sm4, "SM4"),
        "skipjack-a": Entry(partial(feistel.skipjack, "A"), "Skipjack round, rule A"),
        "skipjack-b": Entry(partial(feistel.skipjack, "B"), "Skipjack round, rule B"),
        "speck32": Entry(partial(arx.speck, 32), "Speck32"),
        "speck48": Entry(partial(arx.speck, 48), "Speck48"),
        "speck64": Entry(partial(arx.speck, 64), "Speck64"),
        "speck96": Entry(partial(arx.speck, 96), "Speck96"),
        "speck128": Entry(partial(arx.speck, 128), "Speck128"),
        "lea": Entry(arx.lea, "LEA"),
        "hight": Entry(arx.hight, "HIGHT"),
        "belt": Entry(arx.belt, "BelT (STB 34.101.31)"),
        "chaskey": Entry(arx.chaskey, "Chaskey permutation"),
        "chacha": Entry(arx.chacha, "ChaCha double round (column round + diagonal round)"),
        "salsa20": Entry(arx.salsa20, "Salsa20 double round (column round + row round)"),
        "norx32": Entry(partial(arx.norx, 32), "NORX32 permutation round F"),
        "norx64": Entry(partial(arx.norx, 64), "NORX64 permutation round F"),
        "ascon": Entry(permutations.ascon, "Ascon permutation"),
        "gimli": Entry(permutations.gimli, "Gimli, four rounds (one period of the swaps)"),
        "trivium": Entry(stream.trivium, "Trivium, one clock"),
        "bivium": Entry(stream.bivium, "Bivium B, one clock"),
        "kreyvium": Entry(stream.kreyvium, "Kreyvium, one clock"),
        "grain128a": Entry(stream.grain128a, "Grain-128a, one initialisation clock"),
    }
    for t in sorted(spn.PHOTON_VERSIONS):
        entries[f"photon{t}"] = Entry(partial(spn.photon, t), f"PHOTON permutation P{t}")
    for b in (88, 136, 176, 240, 272):
        entries[f"spongent{b}"] = Entry(partial(spn.spongent, b), f"SPONGENT permutation pi{b}")
    for b in permutations.KECCAK_WIDTHS:
        entries[f"keccak{b}"] = Entry(partial(permutations.keccak, b), f"Keccak-f[{b}]")
    return dict(sorted(entries.items()))


CATALOGUE: dict[str, Entry] = _entries()
_built: dict[str, Primitive] = {}


def names() -> list[str]:
    return list(CATALOGUE)


def get(name: str) -> Primitive:
    """The description called ``name`` (built on first use)."""
    key = name.lower()
    if key not in CATALOGUE:
        raise KeyError(f"unknown primitive {name!r}; known: {', '.join(CATALOGUE)}")
    if key not in _built:
        _built[key] = CATALOGUE[key].build()
    return _built[key]
