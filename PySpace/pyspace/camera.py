"""``Camera``: render settings as a dictionary with upper-case option names.

A camera is the dictionary form of :class:`~pyspace.options.RenderOptions`::

    camera = Camera()
    camera["ANTIALIASING_SAMPLES"] = 2      # 2 x 2 rays per pixel
    camera["MAX_MARCHES"] = 400
    camera["FOG_STRENGTH"] = 0.05
    shader = Shader(scene, camera)          # see pyspace.shader

Only the options you set differ from the defaults. Setting an unknown name raises ``KeyError``
and names the closest valid ones; a value of the wrong kind raises ``ValueError``.

The names below are the ones the camera accepts. The field names of ``RenderOptions`` in upper
case (``SAMPLES``, ``MAX_STEPS``, ``FIELD_OF_VIEW``, ...) are accepted as well.

=============================  =================  ==========================================
name                           ``RenderOptions``  meaning
=============================  =================  ==========================================
``ANTIALIASING_SAMPLES``       ``samples``        rays per pixel along each axis (1 to 4)
``MAX_MARCHES``                ``max_steps``      marching steps before a ray gives up
``MAX_DIST``                   ``max_distance``   rays stop beyond this distance
``MIN_DIST``                   ``min_distance``   hit threshold close to the camera
``LOD_MULTIPLIER``             ``detail``         hit threshold far away, in pixel footprints
``FIELD_OF_VIEW``              ``field_of_view``  vertical field of view in degrees
``ORTHOGONAL_PROJECTION``      ``projection``     ``True`` selects the orthographic projection
``ORTHOGONAL_SIZE``            ``ortho_height``   height of the orthographic view
``ODS_MODE``                   ``projection``     ``True`` selects omni-directional stereo
``ODS_EYE_DISTANCE``           ``eye_separation`` distance between the eyes in ODS
``LIGHT_DIRECTION``            ``light_direction``  direction towards the sun
``LIGHT_COLOR``                ``light_colour``   colour of the sun light
``AMBIENT_LIGHT``              ``ambient``        ambient light level
``DIFFUSE_ENABLED``            ``diffuse``        Lambert shading on or off
``SPECULAR_STRENGTH``          ``specular``       highlight strength (0 = off)
``SPECULAR_SHININESS``         ``shininess``      highlight exponent
``SHADOWS_ENABLED``            ``shadows``        ``True`` turns soft shadows on (sharpness 16)
``SHADOW_SHARPNESS``           ``shadows``        penumbra sharpness (0 = off)
``AMBIENT_OCCLUSION_STRENGTH`` ``occlusion``      occlusion from the step count (0 = off)
``AMBIENT_OCCLUSION_COLOR``    ``occlusion_colour``  colour of occluded light
``CONTACT_SHADOWS``            ``contact_shadows``   occlusion from distance samples
``REFLECTIONS``                ``reflections``    number of mirror bounces
``REFLECTIVITY``               ``reflectivity``   fraction reflected at each bounce
``BACKGROUND_COLOR``           ``background``     sky colour at the horizon
``ZENITH_COLOR``               ``zenith``         sky colour straight up
``SUN_STRENGTH``               ``sun_strength``   brightness of the sun disc (0 = none)
``SUN_SHARPNESS``              ``sun_sharpness``  how small the sun disc is
``FOG_STRENGTH``               ``fog``            fog density (0 = off)
``GLOW_STRENGTH``              ``glow``           glow around near misses (0 = off)
``GLOW_COLOR``                 ``glow_colour``    colour of the glow
``GLOW_WIDTH``                 ``glow_width``     angular width of the glow
``EXPOSURE``                   ``exposure``       brightness multiplier
``TONE_MAPPING``               ``tone_mapping``   ``"none"``, ``"reinhard"`` or ``"aces"``
``GAMMA``                      ``gamma``          output gamma
``VIGNETTE_STRENGTH``          ``vignette``       darkening towards the corners
``DEPTH_OF_FIELD_STRENGTH``    ``aperture``       lens radius (0 = pinhole)
``DEPTH_OF_FIELD_DISTANCE``    ``focus_distance`` distance that is in focus
``MOTION_BLUR_STRENGTH``       ``motion_blur``    shutter as a fraction of the frame motion
=============================  =================  ==========================================
"""

from __future__ import annotations

import difflib
from dataclasses import fields
from typing import Any

from .options import RenderOptions

__all__ = ["Camera", "NAMES"]

# camera name -> RenderOptions field
_RENAMED = {
    "ANTIALIASING_SAMPLES": "samples",
    "MAX_MARCHES": "max_steps",
    "MAX_DIST": "max_distance",
    "MIN_DIST": "min_distance",
    "LOD_MULTIPLIER": "detail",
    "ORTHOGONAL_SIZE": "ortho_height",
    "ODS_EYE_DISTANCE": "eye_separation",
    "LIGHT_COLOR": "light_colour",
    "AMBIENT_LIGHT": "ambient",
    "DIFFUSE_ENABLED": "diffuse",
    "SPECULAR_STRENGTH": "specular",
    "SPECULAR_SHININESS": "shininess",
    "SHADOW_SHARPNESS": "shadows",
    "AMBIENT_OCCLUSION_STRENGTH": "occlusion",
    "AMBIENT_OCCLUSION_COLOR": "occlusion_colour",
    "BACKGROUND_COLOR": "background",
    "ZENITH_COLOR": "zenith",
    "FOG_STRENGTH": "fog",
    "GLOW_STRENGTH": "glow",
    "GLOW_COLOR": "glow_colour",
    "VIGNETTE_STRENGTH": "vignette",
    "DEPTH_OF_FIELD_STRENGTH": "aperture",
    "DEPTH_OF_FIELD_DISTANCE": "focus_distance",
    "MOTION_BLUR_STRENGTH": "motion_blur",
}
# switches that choose a value of a RenderOptions field
_SWITCHES = ("ORTHOGONAL_PROJECTION", "ODS_MODE", "SHADOWS_ENABLED")
DEFAULT_SHADOW_SHARPNESS = 16.0

_FIELDS = {f.name: f for f in fields(RenderOptions) if f.name != "extra"}
NAMES = tuple(sorted({*_RENAMED, *_SWITCHES, *(n.upper() for n in _FIELDS)}))


def _field_for(name: str) -> str | None:
    if name in _RENAMED:
        return _RENAMED[name]
    lower = name.lower()
    return lower if name == name.upper() and lower in _FIELDS else None


def _check(name: str) -> None:
    if name in _SWITCHES or _field_for(name) is not None:
        return
    close = difflib.get_close_matches(name.upper(), NAMES, n=3, cutoff=0.6)
    hint = f"; did you mean {', '.join(close)}?" if close else ""
    raise KeyError(f"unknown camera option {name!r}{hint}")


def _convert(name: str, value: Any) -> Any:
    """Check a value against the type of the option it sets."""
    if name in _SWITCHES:
        if not isinstance(value, (bool, int)):
            raise ValueError(f"{name} is a switch: give True or False, not {value!r}")
        return bool(value)
    default = getattr(RenderOptions(), _field_for(name))  # type: ignore[arg-type]
    try:
        if isinstance(default, bool):
            if not isinstance(value, (bool, int)):
                raise TypeError
            return bool(value)
        if isinstance(default, int):
            if isinstance(value, (bool, str)) or float(value) != int(value):
                raise TypeError
            return int(value)
        if isinstance(default, float):
            if isinstance(value, (bool, str)):
                raise TypeError
            return float(value)
        if isinstance(default, tuple):
            if len(value) != 3 or isinstance(value, str):
                raise TypeError
            return tuple(float(v) for v in value)
        if isinstance(value, str):
            return value
    except (TypeError, ValueError):
        pass  # reported below, with the name of the value
    raise ValueError(f"{name}: unsuitable value {value!r}")


class Camera(dict):
    """The render settings as a dictionary; see the module documentation for the names."""

    def __init__(self, *args, **kwargs):
        super().__init__()
        self.update(*args, **kwargs)

    def __setitem__(self, name: str, value: Any) -> None:
        _check(name)
        super().__setitem__(name, _convert(name, value))

    def update(self, *args, **kwargs) -> None:  # type: ignore[override]
        for name, value in dict(*args, **kwargs).items():
            self[name] = value

    def setdefault(self, name: str, default: Any = None) -> Any:
        if name not in self:
            self[name] = default
        return self[name]

    def to_options(self) -> RenderOptions:
        """The :class:`RenderOptions` this camera describes."""
        changes: dict[str, Any] = {}
        for name, value in self.items():
            if name in _SWITCHES:
                continue
            changes[_field_for(name)] = value  # type: ignore[index]
        if self.get("ORTHOGONAL_PROJECTION") and self.get("ODS_MODE"):
            raise ValueError("ORTHOGONAL_PROJECTION and ODS_MODE cannot both be on")
        if self.get("ORTHOGONAL_PROJECTION"):
            changes["projection"] = "orthographic"
        if self.get("ODS_MODE"):
            changes["projection"] = "ods"
        if "SHADOWS_ENABLED" in self and "shadows" not in changes:
            changes["shadows"] = DEFAULT_SHADOW_SHARPNESS if self["SHADOWS_ENABLED"] else 0.0
        elif self.get("SHADOWS_ENABLED") is False:
            changes["shadows"] = 0.0
        return RenderOptions().with_(**changes)

    @classmethod
    def from_options(cls, options: RenderOptions) -> Camera:
        """A camera with every setting of ``options`` (names: the field names in upper case)."""
        camera = cls()
        for name in _FIELDS:
            camera[name.upper()] = getattr(options, name)
        return camera
