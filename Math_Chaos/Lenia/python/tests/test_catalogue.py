"""The creature catalogue: file format, the browser copy, and that every creature lives."""
import json

import numpy as np
import pytest

from lenia import analysis
from lenia.catalogue import (CATALOGUE_PATH, FORMAT, WEB_DATA_PATH, Creature, catalogue_json, decode_cells,
                             encode_cells, find, quantise, read_catalogue, web_data_js)
from lenia.discover import confirm, survey
from lenia.model import Automaton

CREATURES = read_catalogue()
LENIA_CREATURES = [c for c in CREATURES if c.rule.kernel != "life"]
LIFE_CREATURES = [c for c in CREATURES if c.rule.kernel == "life"]


def test_file_format():
    data = json.loads(CATALOGUE_PATH.read_text(encoding="utf-8"))
    assert data["format"] == FORMAT
    ids = [c["id"] for c in data["creatures"]]
    assert len(ids) == len(set(ids)) >= 60
    for entry in data["creatures"]:
        assert entry["kind"] in {"glider", "orbiter", "rotator", "oscillator", "stationary"}
        assert set(entry["rule"]) == {"radius", "peaks", "mu", "sigma", "dt", "kernel", "growth"}
        assert entry["family"] in {"Plain", "Smooth", "Sharp", "Rings", "Wide", "Life"}
        assert len(decode_cells(entry["cells"], entry["rows"], entry["cols"]).ravel()) == entry["rows"] * entry["cols"]
    # Writing the catalogue back reproduces the file exactly.
    assert catalogue_json(CREATURES) == CATALOGUE_PATH.read_text(encoding="utf-8")


def test_browser_copy_is_up_to_date():
    assert WEB_DATA_PATH.read_text(encoding="utf-8") == web_data_js(), \
        "regenerate it with: python -m lenia export-js"


def test_cell_encoding_round_trip():
    cells = np.random.default_rng(1).random((7, 5))
    back = decode_cells(encode_cells(cells), 7, 5)
    np.testing.assert_allclose(back, cells, atol=0.5 / 255)
    np.testing.assert_array_equal(back, quantise(cells))
    with pytest.raises(ValueError):
        decode_cells(encode_cells(cells), 5, 5)


def test_find_and_scale():
    first = CREATURES[0]
    assert find(first.id.upper()).id == first.id
    assert find(first.name).id == first.id
    with pytest.raises(KeyError):
        find("no such creature")
    big = first.scaled(2)
    assert big.rule.radius == 2 * first.rule.radius
    assert big.cells.shape == (2 * first.cells.shape[0], 2 * first.cells.shape[1])
    assert big.cells.sum() == pytest.approx(4 * first.cells.sum())


@pytest.mark.parametrize("creature", LENIA_CREATURES, ids=[c.id for c in LENIA_CREATURES])
def test_every_creature_survives_alone(creature: Creature):
    """Run each creature for 1500 steps and check it is still the creature the catalogue says."""
    verdict = confirm(creature.cells, creature.rule, steps=1500)
    assert verdict.alive, verdict.reason
    assert verdict.kind == creature.kind
    if creature.kind == "glider":
        assert verdict.speed == pytest.approx(creature.speed, rel=0.15)


def test_a_glider_keeps_its_mass_and_moves():
    glider = next(c for c in LENIA_CREATURES if c.kind == "glider")
    world = Automaton(glider.rule, (128, 128))
    world.place(glider.cells)
    world.step(50)  # let the quantised pattern settle
    tracker = analysis.Tracker()
    tracker.record(world)
    for _ in range(20):
        world.step(10)
        tracker.record(world)
    mass = tracker.column("mass")
    assert np.ptp(mass) / mass.mean() < 0.10
    distance = tracker.column("speed")[1:].sum() * 10 * glider.rule.dt
    assert distance > glider.rule.radius
    headings = tracker.column("heading")[1:]
    spread = np.abs(analysis.wrap_delta(headings - headings[0], 360.0))
    assert spread.max() < 20  # it moves in a straight line


def test_rediscovery_from_the_recorded_seed():
    """The search run recorded for a creature finds a pattern that settles into the same creature."""
    creature = next(c for c in LENIA_CREATURES if c.discovered.get("size", 999) <= 96 and c.rule.radius <= 13)
    d = creature.discovered
    trial = survey(creature.rule, [d["seed"]], size=d["size"], steps=d["steps"], soup_radius=d["soup_radius"],
                   density=d["density"])[0]
    assert trial.verdict == "kept"
    found = confirm(trial.pieces[d.get("piece", 0)], creature.rule)
    stored = confirm(creature.cells, creature.rule)
    assert found.alive and found.kind == stored.kind == creature.kind
    assert found.mass == pytest.approx(stored.mass, rel=0.03)


def test_catalogue_is_varied():
    kinds = {c.kind for c in CREATURES}
    assert kinds == {"glider", "orbiter", "rotator", "oscillator", "stationary"}
    for family in ("Plain", "Smooth", "Sharp", "Rings", "Wide", "Life"):
        assert sum(c.family == family for c in CREATURES) >= 5, family
    assert len({json.dumps(c.rule.to_dict(), sort_keys=True) for c in LENIA_CREATURES}) >= 25
    assert len({c.name.lower() for c in CREATURES}) == len(CREATURES)
    assert all(c.notes for c in CREATURES)


@pytest.mark.parametrize("creature", LIFE_CREATURES, ids=[c.id for c in LIFE_CREATURES])
def test_life_family_behaves_like_life(creature: Creature):
    from lenia.life import life_step

    world = Automaton(creature.rule, (40, 40))
    world.place(creature.cells)
    grid = world.state.copy()
    for _ in range(30):
        grid = life_step(grid)
    world.step(30)
    np.testing.assert_array_equal(world.state, grid)
    assert world.state.sum() > 0
    if creature.kind == "glider":
        assert creature.speed > 0.3
    else:
        assert creature.speed < 0.05


def test_life_family_is_regenerated_exactly():
    from lenia.life import life_creatures

    fresh = {c.id: c for c in life_creatures()}
    assert set(fresh) == {c.id for c in LIFE_CREATURES}
    for c in LIFE_CREATURES:
        assert fresh[c.id].to_dict() == c.to_dict()


# --- files from outside are validated -----------------------------------------------------------

def good_entry():
    return CREATURES[0].to_dict()


@pytest.mark.parametrize("change, message", [
    (lambda e: e.update(id="Bad Id"), "id"),
    (lambda e: e.update(id="../x"), "id"),
    (lambda e: e.update(name="x" * 81), "name"),
    (lambda e: e.update(kind="dragon"), "kind"),
    (lambda e: e.update(rows=100000), "rows"),
    (lambda e: e.update(rows=1.5), "rows"),
    (lambda e: e.update(cells="!!!"), "cells"),
    (lambda e: e.update(cells="AAAA"), "cells"),
    (lambda e: e["rule"].update(peaks=[1, "a"]), "peak"),
    (lambda e: e["rule"].update(peaks=[1] * 9), "peaks"),
    (lambda e: e["rule"].update(radius=1000), "radius"),
    (lambda e: e["rule"].update(mu=float("nan")), "mu"),
    (lambda e: e["rule"].update(kernel="constructor"), "kernel"),
    (lambda e: e.update(rule=5), "rule"),
    (lambda e: e.update(speed=float("inf")), "speed"),
])
def test_bad_entries_are_refused(change, message):
    from lenia.catalogue import validate_entry

    entry = good_entry()
    change(entry)
    with pytest.raises(ValueError, match=message):
        validate_entry(entry)
    with pytest.raises(ValueError):
        Creature.from_dict(entry)


def test_bad_files_are_refused(tmp_path):
    from lenia.catalogue import parse_catalogue

    with pytest.raises(ValueError, match="not JSON"):
        parse_catalogue("{")
    with pytest.raises(ValueError, match="not a"):
        parse_catalogue("[]")
    with pytest.raises(ValueError, match="duplicate"):
        parse_catalogue(json.dumps({"format": FORMAT, "creatures": [good_entry(), good_entry()]}))
    with pytest.raises(ValueError, match="creature 0"):
        parse_catalogue(json.dumps({"format": FORMAT, "creatures": [{}]}))
    big = tmp_path / "big.json"
    big.write_bytes(b" " * (16 * 1024 * 1024 + 1))
    with pytest.raises(ValueError, match="larger"):
        read_catalogue(big)
