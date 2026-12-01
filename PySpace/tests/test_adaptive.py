"""The adaptive render scale and the tone-mapping reference curves."""

import math

import numpy as np
import pytest

from pyspace.adaptive import ScaleController
from pyspace.options import TONE_MAPPINGS, RenderOptions, tone_map


def run(controller, cost_ms_at_full, frames, moving=True):
    """Frames of a scene that costs ``cost_ms_at_full`` ms at scale 1 and ``scale**2`` of that otherwise."""
    for _ in range(frames):
        controller.update(cost_ms_at_full * controller.scale ** 2, moving)
    return controller.scale


def test_a_fast_scene_stays_at_full_resolution():
    assert run(ScaleController(target_ms=33.0), 10.0, 60) == 1.0


def test_a_slow_scene_is_rendered_smaller_while_moving():
    scale = run(ScaleController(target_ms=33.0), 120.0, 60)
    assert scale == pytest.approx(math.sqrt(33.0 / 120.0), abs=0.06)   # about 0.52
    # and the frames now take about the target time
    assert 120.0 * scale ** 2 == pytest.approx(33.0, rel=0.25)


def test_the_scale_never_drops_below_the_minimum():
    c = ScaleController(target_ms=33.0, min_scale=0.3)
    assert run(c, 5000.0, 60) == pytest.approx(0.3)


def test_standing_still_restores_full_resolution_after_a_delay():
    c = ScaleController(target_ms=33.0, settle_frames=10)
    assert run(c, 120.0, 40) < 0.7
    for _ in range(9):
        c.update(20.0, moving=False)
        assert c.scale < 1.0               # not yet
    c.update(20.0, moving=False)
    assert c.scale == 1.0
    # moving again brings the reduced scale back at once (the cost estimate is remembered)
    c.update(120.0, moving=True)
    assert c.scale < 1.0


def test_a_single_slow_frame_does_not_collapse_the_resolution():
    c = ScaleController(target_ms=33.0)
    run(c, 20.0, 30)
    c.update(300.0, moving=True)           # a hiccup, e.g. a shader recompile
    assert c.scale >= 0.55


def test_the_scale_changes_in_steps_not_every_frame():
    c = ScaleController(target_ms=33.0)
    seen = set()
    for i in range(200):
        c.update(60.0 * c.scale ** 2 * (1 + 0.02 * math.sin(i)), True)   # a little noise on the frame time
        seen.add(round(c.scale, 2))
    assert len(seen) <= 4                   # settles, instead of wandering over many values


def test_reset_forgets_the_estimate():
    c = ScaleController()
    run(c, 300.0, 30)
    assert c.scale < 1.0
    c.reset()
    assert c.scale == 1.0 and c.full_ms is None


def test_bad_arguments():
    with pytest.raises(ValueError):
        ScaleController(target_ms=0.0)
    with pytest.raises(ValueError):
        ScaleController(min_scale=0.0)
    with pytest.raises(ValueError):
        ScaleController(min_scale=0.8, max_scale=0.5)


def test_tone_mapping_curves():
    x = np.linspace(0.0, 8.0, 801)
    assert np.array_equal(tone_map(x, "none"), x)
    for mode in ("reinhard", "aces"):
        y = tone_map(x, mode)
        assert np.all(np.diff(y) > 0), mode                 # monotonic: brighter stays brighter
        assert y[0] == pytest.approx(0.0, abs=0.2 if mode == "aces" else 1e-12)
        assert np.all(y >= 0.0)
    # extended Reinhard: white point 4 maps to 1, small values are nearly unchanged
    assert tone_map(4.0, "reinhard") == pytest.approx(1.0)
    assert tone_map(0.05, "reinhard") == pytest.approx(0.05 * (1 + 0.05 / 16) / 1.05)
    # ACES (Narkowicz): known values of the fit
    assert tone_map(1.0, "aces") == pytest.approx(0.8038, abs=1e-3)
    assert tone_map(0.5, "aces") == pytest.approx(0.6167, abs=1e-3)
    assert float(tone_map(100.0, "aces")) == pytest.approx(1.0, abs=0.05)
    with pytest.raises(ValueError):
        tone_map(1.0, "filmic")


def test_tone_mapping_option():
    assert TONE_MAPPINGS == ("none", "reinhard", "aces")
    for index, mode in enumerate(TONE_MAPPINGS):
        assert f"#define TONE_MAPPING {index}" in RenderOptions(tone_mapping=mode).defines()
    with pytest.raises(ValueError, match="tone_mapping"):
        RenderOptions(tone_mapping="sepia").defines()


def test_contact_shadow_options_become_defines():
    lines = RenderOptions(contact_shadows=0.75, contact_radius=0.5).defines()
    assert "#define CONTACT_SHADOWS 0.75" in lines
    assert "#define CONTACT_RADIUS 0.5" in lines
    assert "#define CONTACT_SHADOWS 0.0" in RenderOptions().defines()
