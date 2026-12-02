"""``Camera``: upper-case option names for the render settings."""

import pytest

from pyspace import Camera, RenderOptions
from pyspace import camera as camera_module
from pyspace.camera import NAMES


def test_documented_option_names():
    # the names that the module documents (first column of its table) are exactly the renamed
    # and switch names; every field name in upper case works too
    documented = {line.split("``")[1] for line in camera_module.__doc__.splitlines()
                  if line.startswith("``") and line.count("``") >= 4}
    assert documented <= set(NAMES)
    assert {"ANTIALIASING_SAMPLES", "MAX_MARCHES", "MAX_DIST", "MIN_DIST"} <= documented
    assert {"SAMPLES", "MAX_STEPS", "FIELD_OF_VIEW", "TONE_MAPPING"} <= set(NAMES)


def test_a_new_camera_is_the_default_options():
    assert Camera().to_options() == RenderOptions()
    assert isinstance(Camera(), dict)


@pytest.mark.parametrize("name, value, field", [
    ("ANTIALIASING_SAMPLES", 3, "samples"),
    ("MAX_MARCHES", 450, "max_steps"),
    ("MAX_DIST", 120.0, "max_distance"),
    ("MIN_DIST", 1e-5, "min_distance"),
    ("LOD_MULTIPLIER", 0.25, "detail"),
    ("FIELD_OF_VIEW", 75.0, "field_of_view"),
    ("ORTHOGONAL_SIZE", 8.0, "ortho_height"),
    ("ODS_EYE_DISTANCE", 0.07, "eye_separation"),
    ("LIGHT_COLOR", (1.0, 0.5, 0.25), "light_colour"),
    ("LIGHT_DIRECTION", (0.0, 1.0, 0.0), "light_direction"),
    ("AMBIENT_LIGHT", 0.5, "ambient"),
    ("DIFFUSE_ENABLED", False, "diffuse"),
    ("SPECULAR_STRENGTH", 0.0, "specular"),
    ("SPECULAR_SHININESS", 80.0, "shininess"),
    ("SHADOW_SHARPNESS", 8.0, "shadows"),
    ("AMBIENT_OCCLUSION_STRENGTH", 0.05, "occlusion"),
    ("AMBIENT_OCCLUSION_COLOR", (0.1, 0.0, 0.0), "occlusion_colour"),
    ("CONTACT_SHADOWS", 0.7, "contact_shadows"),
    ("REFLECTIONS", 2, "reflections"),
    ("REFLECTIVITY", 0.4, "reflectivity"),
    ("BACKGROUND_COLOR", (0.0, 0.0, 0.0), "background"),
    ("ZENITH_COLOR", (0.1, 0.1, 0.1), "zenith"),
    ("SUN_STRENGTH", 0.0, "sun_strength"),
    ("SUN_SHARPNESS", 200.0, "sun_sharpness"),
    ("FOG_STRENGTH", 0.05, "fog"),
    ("GLOW_STRENGTH", 0.3, "glow"),
    ("GLOW_COLOR", (1.0, 0.0, 0.0), "glow_colour"),
    ("GLOW_WIDTH", 0.1, "glow_width"),
    ("EXPOSURE", 1.5, "exposure"),
    ("TONE_MAPPING", "aces", "tone_mapping"),
    ("GAMMA", 2.2, "gamma"),
    ("VIGNETTE_STRENGTH", 0.4, "vignette"),
    ("DEPTH_OF_FIELD_STRENGTH", 0.02, "aperture"),
    ("DEPTH_OF_FIELD_DISTANCE", 7.0, "focus_distance"),
    ("MOTION_BLUR_STRENGTH", 0.5, "motion_blur"),
    ("STEP_SCALE", 0.8, "step_scale"),
])
def test_each_name_sets_its_field(name, value, field):
    camera = Camera()
    camera[name] = value
    options = camera.to_options()
    assert getattr(options, field) == value
    # nothing else changed
    changed = {f for f in vars(options) if getattr(options, f) != getattr(RenderOptions(), f)}
    assert changed <= {field}


def test_field_names_in_upper_case_are_accepted():
    camera = Camera(SAMPLES=2, MAX_STEPS=500, PROJECTION="orthographic")
    options = camera.to_options()
    assert (options.samples, options.max_steps, options.projection) == (2, 500, "orthographic")


def test_switches_choose_the_projection_and_shadows():
    assert Camera(ORTHOGONAL_PROJECTION=True).to_options().projection == "orthographic"
    assert Camera(ODS_MODE=True).to_options().projection == "ods"
    assert Camera(ORTHOGONAL_PROJECTION=False).to_options().projection == "perspective"
    with pytest.raises(ValueError, match="cannot both"):
        Camera(ORTHOGONAL_PROJECTION=True, ODS_MODE=True).to_options()
    assert Camera(SHADOWS_ENABLED=True).to_options().shadows == 16.0
    assert Camera(SHADOWS_ENABLED=True, SHADOW_SHARPNESS=4.0).to_options().shadows == 4.0
    assert Camera(SHADOWS_ENABLED=False, SHADOW_SHARPNESS=4.0).to_options().shadows == 0.0
    with pytest.raises(ValueError, match="switch"):
        Camera(ODS_MODE="yes")


def test_unknown_names_are_refused_with_suggestions():
    camera = Camera()
    with pytest.raises(KeyError, match="ANTIALIASING_SAMPLES"):
        camera["ANTIALIASING_SAMPLE"] = 2
    with pytest.raises(KeyError, match="unknown camera option"):
        camera["NO_SUCH_THING"] = 1
    with pytest.raises(KeyError):
        camera["samples"] = 2          # lower case is not a camera name
    assert "ANTIALIASING_SAMPLE" not in camera


def test_wrong_values_are_refused():
    camera = Camera()
    for name, value in [("ANTIALIASING_SAMPLES", 1.5), ("ANTIALIASING_SAMPLES", "2"), ("MAX_DIST", "far"),
                        ("FOG_STRENGTH", True), ("LIGHT_COLOR", (1, 2)), ("LIGHT_COLOR", "red"),
                        ("DIFFUSE_ENABLED", "no"), ("REFLECTIONS", 1.2)]:
        with pytest.raises(ValueError, match=name):
            camera[name] = value
    assert len(camera) == 0
    with pytest.raises(ValueError, match="tone_mapping"):
        Camera(TONE_MAPPING="sepia").to_options().defines()


def test_values_are_converted():
    camera = Camera(ANTIALIASING_SAMPLES=2.0, MAX_DIST=50, LIGHT_COLOR=[1, 0, 0], DIFFUSE_ENABLED=1)
    assert camera["ANTIALIASING_SAMPLES"] == 2 and isinstance(camera["ANTIALIASING_SAMPLES"], int)
    assert isinstance(camera["MAX_DIST"], float)
    assert camera["LIGHT_COLOR"] == (1.0, 0.0, 0.0)
    assert camera["DIFFUSE_ENABLED"] is True


def test_dictionary_methods_validate_too():
    camera = Camera()
    camera.update({"FOG_STRENGTH": 0.1}, GLOW_STRENGTH=0.2)
    assert camera.to_options().fog == 0.1 and camera.to_options().glow == 0.2
    assert camera.setdefault("EXPOSURE", 2.0) == 2.0
    assert camera.setdefault("EXPOSURE", 3.0) == 2.0
    with pytest.raises(KeyError):
        camera.update(BOGUS=1)
    with pytest.raises(KeyError):
        camera.setdefault("BOGUS", 1)


def test_round_trip_through_render_options():
    options = RenderOptions(samples=3, fog=0.1, projection="ods", tone_mapping="reinhard", specular=0.0)
    assert Camera.from_options(options).to_options() == options


def test_camera_options_produce_a_shader():
    from pyspace.compiler import fragment_shader
    from pyspace.examples import EXAMPLES

    camera = Camera(ANTIALIASING_SAMPLES=2, MAX_MARCHES=123, TONE_MAPPING="aces", CONTACT_SHADOWS=0.5)
    source, _ = fragment_shader(EXAMPLES["menger"].build(), camera.to_options())
    assert "#define SAMPLES 2" in source
    assert "#define MAX_STEPS 123" in source
    assert "#define TONE_MAPPING 2" in source
    assert "#define CONTACT_SHADOWS 0.5" in source
