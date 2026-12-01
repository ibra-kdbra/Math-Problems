"""Catalogue of primitive descriptions.

``CATALOGUE`` maps a short name to an :class:`Entry`: the function that builds the description and
some metadata (family, kind, reference, how the description was checked). :func:`get` builds a
description once and caches it. Every entry describes one round that is meant to be iterated,
except where the summary says that it covers several rounds (then a "round" of the search is that
whole step). Short names such as ``simon`` or ``gift`` are aliases for the most common member of
a family.
"""

from __future__ import annotations

import difflib
from collections.abc import Callable
from dataclasses import dataclass
from functools import partial

from ..primitive import Primitive
from . import arx, feistel, misty, permutations, spn, stream

VECTORS = "published test vectors"
REFERENCE = "reference round function"
STRUCTURE = "structure only"
CHECKED = (VECTORS, REFERENCE, STRUCTURE)


@dataclass(frozen=True)
class Entry:
    """A catalogue entry. ``checked`` says how the description is tested: against ``VECTORS`` (the
    description, driven with a key schedule from the test, reproduces published test vectors),
    against an independent ``REFERENCE`` implementation of the round function, or only for its
    ``STRUCTURE``."""
    build: Callable[[], Primitive]
    summary: str
    family: str
    kind: str                  # "block cipher", "permutation" or "stream cipher"
    reference: str
    checked: str = VECTORS


def _entries() -> dict[str, Entry]:
    block, perm, stream_kind = "block cipher", "permutation", "stream cipher"
    entries = {
        "present": Entry(spn.present, "PRESENT, 64-bit SPN with a bit permutation", "SPN, bit permutation", block,
                         "Bogdanov et al., CHES 2007"),
        "gift64": Entry(partial(spn.gift, 64), "GIFT-64", "SPN, bit permutation", block, "Banik et al., CHES 2017"),
        "gift128": Entry(partial(spn.gift, 128), "GIFT-128", "SPN, bit permutation", block,
                         "Banik et al., CHES 2017"),
        "rectangle": Entry(spn.rectangle, "RECTANGLE, bit-sliced 64-bit SPN", "SPN, bit permutation", block,
                           "Zhang et al., ePrint 2014/084", REFERENCE),
        "skinny64": Entry(partial(spn.skinny, 64), "SKINNY-64, 4-bit cells", "SPN, cells", block,
                          "Beierle et al., CRYPTO 2016"),
        "skinny128": Entry(partial(spn.skinny, 128), "SKINNY-128, 8-bit cells", "SPN, cells", block,
                           "Beierle et al., CRYPTO 2016"),
        "midori64": Entry(spn.midori64, "Midori64", "SPN, cells", block, "Banik et al., ASIACRYPT 2015", REFERENCE),
        "mantis": Entry(spn.mantis_round, "MANTIS forward round", "SPN, cells", block,
                        "Beierle et al., CRYPTO 2016", REFERENCE),
        "led": Entry(spn.led, "LED, one round (the key is added every four rounds)", "SPN, cells", block,
                     "Guo et al., CHES 2011"),
        "prince": Entry(spn.prince_round, "PRINCE forward round R_i", "SPN, cells", block,
                        "Borghoff et al., ASIACRYPT 2012"),
        "aes": Entry(spn.aes, "AES round with MixColumns", "SPN, cells", block, "FIPS 197"),
        "qarma64-s0": Entry(partial(spn.qarma, 0), "QARMA-64 forward round with the S-box sigma_0", "SPN, cells",
                            block, "Avanzi, ToSC 2017"),
        "qarma64-s1": Entry(partial(spn.qarma, 1), "QARMA-64 forward round with the S-box sigma_1", "SPN, cells",
                            block, "Avanzi, ToSC 2017"),
        "qarma64-s2": Entry(partial(spn.qarma, 2), "QARMA-64 forward round with the S-box sigma_2", "SPN, cells",
                            block, "Avanzi, ToSC 2017"),
        "toy": Entry(spn.toy, "Toy, a 16-bit example SPN with four nibbles", "SPN, cells", block,
                     "this project", STRUCTURE),
        "simon32": Entry(partial(feistel.simon, 32), "Simon32", "Feistel", block, "Beaulieu et al., ePrint 2013/404"),
        "simon48": Entry(partial(feistel.simon, 48), "Simon48", "Feistel", block, "Beaulieu et al., ePrint 2013/404"),
        "simon64": Entry(partial(feistel.simon, 64), "Simon64", "Feistel", block, "Beaulieu et al., ePrint 2013/404"),
        "simon96": Entry(partial(feistel.simon, 96), "Simon96", "Feistel", block, "Beaulieu et al., ePrint 2013/404"),
        "simon128": Entry(partial(feistel.simon, 128), "Simon128", "Feistel", block,
                          "Beaulieu et al., ePrint 2013/404"),
        "simeck32": Entry(partial(feistel.simeck, 32), "Simeck32", "Feistel", block, "Yang et al., CHES 2015"),
        "simeck48": Entry(partial(feistel.simeck, 48), "Simeck48", "Feistel", block, "Yang et al., CHES 2015"),
        "simeck64": Entry(partial(feistel.simeck, 64), "Simeck64", "Feistel", block, "Yang et al., CHES 2015"),
        "twine": Entry(feistel.twine, "TWINE, generalised Feistel with 16 nibbles", "Feistel", block,
                       "Suzaki et al., SAC 2012"),
        "lblock": Entry(feistel.lblock, "LBlock", "Feistel", block, "Wu and Zhang, ACNS 2011"),
        "des": Entry(feistel.des, "DES round (without IP and FP)", "Feistel", block, "FIPS 46-3"),
        "sm4": Entry(feistel.sm4, "SM4", "Feistel", block, "GM/T 0002-2012"),
        "skipjack-a": Entry(partial(feistel.skipjack, "A"), "Skipjack round, rule A", "Feistel", block,
                            "NIST, Skipjack and KEA specification"),
        "skipjack-b": Entry(partial(feistel.skipjack, "B"), "Skipjack round, rule B", "Feistel", block,
                            "NIST, Skipjack and KEA specification"),
        "misty1": Entry(misty.misty1, "MISTY1, two rounds with the FL layer in front", "Feistel", block, "RFC 2994"),
        "misty1-fo": Entry(partial(misty.misty1, False), "MISTY1, two rounds (FO only, without FL)", "Feistel", block,
                           "RFC 2994"),
        "speck32": Entry(partial(arx.speck, 32), "Speck32", "ARX", block, "Beaulieu et al., ePrint 2013/404"),
        "speck48": Entry(partial(arx.speck, 48), "Speck48", "ARX", block, "Beaulieu et al., ePrint 2013/404"),
        "speck64": Entry(partial(arx.speck, 64), "Speck64", "ARX", block, "Beaulieu et al., ePrint 2013/404"),
        "speck96": Entry(partial(arx.speck, 96), "Speck96", "ARX", block, "Beaulieu et al., ePrint 2013/404"),
        "speck128": Entry(partial(arx.speck, 128), "Speck128", "ARX", block, "Beaulieu et al., ePrint 2013/404"),
        "lea": Entry(arx.lea, "LEA", "ARX", block, "Hong et al., WISA 2013"),
        "hight": Entry(arx.hight, "HIGHT", "ARX", block, "Hong et al., CHES 2006"),
        "belt": Entry(arx.belt, "BelT (STB 34.101.31)", "ARX", block, "STB 34.101.31"),
        "chaskey": Entry(arx.chaskey, "Chaskey permutation", "ARX", perm, "Mouha et al., SAC 2014", REFERENCE),
        "chacha": Entry(arx.chacha, "ChaCha double round (column round + diagonal round)", "ARX", perm,
                        "Bernstein, 2008; RFC 7539"),
        "salsa20": Entry(arx.salsa20, "Salsa20 double round (column round + row round)", "ARX", perm,
                         "Bernstein, 2005"),
        "norx32": Entry(partial(arx.norx, 32), "NORX32 permutation round F", "ARX", perm,
                        "Aumasson et al., CAESAR submission", REFERENCE),
        "norx64": Entry(partial(arx.norx, 64), "NORX64 permutation round F", "ARX", perm,
                        "Aumasson et al., CAESAR submission", REFERENCE),
        "ascon": Entry(permutations.ascon, "Ascon permutation", "sponge permutation", perm,
                       "Dobraunig et al., Ascon v1.2"),
        "gimli": Entry(permutations.gimli, "Gimli, four rounds (one period of the swaps)", "sponge permutation",
                       perm, "Bernstein et al., CHES 2017"),
        "trivium": Entry(stream.trivium, "Trivium, one clock", "stream cipher, shift register", stream_kind,
                         "De Canniere and Preneel, eSTREAM", REFERENCE),
        "bivium": Entry(stream.bivium, "Bivium B, one clock", "stream cipher, shift register", stream_kind,
                        "De Canniere and Preneel, eSTREAM", REFERENCE),
        "kreyvium": Entry(stream.kreyvium, "Kreyvium, one clock", "stream cipher, shift register", stream_kind,
                          "Canteaut et al., FSE 2016", REFERENCE),
        "grain128a": Entry(stream.grain128a, "Grain-128a, one initialisation clock",
                           "stream cipher, shift register", stream_kind, "Agren et al., 2011", REFERENCE),
        "acorn": Entry(stream.acorn, "ACORN v3, one step of the initialisation (ca = cb = 1)",
                       "stream cipher, shift register", stream_kind, "Wu, CAESAR submission", REFERENCE),
        "acorn-iv": Entry(stream.acorn_iv, "ACORN v3, one step that loads an IV bit from a 128-bit register",
                          "stream cipher, shift register", stream_kind, "Wu, CAESAR submission", REFERENCE),
    }
    for t in sorted(spn.PHOTON_VERSIONS):
        entries[f"photon{t}"] = Entry(partial(spn.photon, t), f"PHOTON permutation P{t}", "SPN, cells", perm,
                                      "Guo et al., CRYPTO 2011", REFERENCE)
    for b in (88, 136, 176, 240, 272):
        entries[f"spongent{b}"] = Entry(partial(spn.spongent, b), f"SPONGENT permutation pi{b}",
                                        "SPN, bit permutation", perm, "Bogdanov et al., CHES 2011", REFERENCE)
    for b in permutations.KECCAK_WIDTHS:
        entries[f"keccak{b}"] = Entry(partial(permutations.keccak, b), f"Keccak-f[{b}]", "sponge permutation", perm,
                                      "FIPS 202")
    return dict(sorted(entries.items()))


CATALOGUE: dict[str, Entry] = _entries()

# Short and alternative names accepted wherever a primitive is named.
ALIASES: dict[str, str] = {
    "gift": "gift64", "midori": "midori64", "skinny": "skinny64", "qarma": "qarma64-s1", "qarma64": "qarma64-s1",
    "simon": "simon32", "simeck": "simeck32", "speck": "speck32", "skipjack": "skipjack-a",
    "norx": "norx64", "photon": "photon100", "spongent": "spongent88", "keccak": "keccak1600",
    "grain": "grain128a", "testcipher": "toy",
}
_built: dict[str, Primitive] = {}


def names() -> list[str]:
    return list(CATALOGUE)


def resolve(name: str) -> str:
    """The catalogue name for ``name`` (case-insensitive, aliases allowed); KeyError with a hint
    when there is none."""
    key = str(name).strip().lower().replace("_", "-")
    key = ALIASES.get(key, key)
    if key in CATALOGUE:
        return key
    close = difflib.get_close_matches(key, [*CATALOGUE, *ALIASES], n=3)
    hint = f"; did you mean {', '.join(close)}?" if close else ""
    raise KeyError(f"unknown primitive {name!r}{hint} (run 'list' for the catalogue)")


def get(name: str) -> Primitive:
    """The description called ``name`` (built on first use)."""
    key = resolve(name)
    if key not in _built:
        _built[key] = CATALOGUE[key].build()
    return _built[key]
