"""Render options: compile-time settings of the ray marching shader.

Every field becomes a ``#define`` in the fragment shader, so changing one means compiling the
shader again (``Renderer.build``).  Expensive features are switched off by a zero value.
"""

from __future__ import annotations

from dataclasses import dataclass, field, fields, replace

from .glsl import literal

PROJECTIONS = ("perspective", "orthographic", "ods")
TONE_MAPPINGS = ("none", "reinhard", "aces")


@dataclass
class RenderOptions:
    # --- sampling and marching
    samples: int = 1                 # anti-aliasing: samples x samples rays per pixel (1-4)
    max_steps: int = 300             # marching steps per ray before giving up (100-1000)
    max_distance: float = 60.0       # rays stop (background) beyond this distance
    min_distance: float = 1e-4       # surface threshold close to the camera
    detail: float = 0.5              # threshold far away, in pixel footprints (0 = min_distance only)
    step_scale: float = 1.0          # fraction of the estimate to step (< 1 for inexact estimators)

    # --- projection
    projection: str = "perspective"  # "perspective", "orthographic" or "ods"
    field_of_view: float = 60.0      # vertical field of view in degrees (perspective)
    ortho_height: float = 10.0       # height of the view in world units (orthographic)
    eye_separation: float = 0.065    # distance between the eyes ("ods": omni-directional stereo,
                                     # left eye in the top half, right eye in the bottom half)

    # --- lighting
    light_direction: tuple[float, float, float] = (0.5, 0.8, 0.35)  # towards the sun
    light_colour: tuple[float, float, float] = (1.0, 0.95, 0.85)
    ambient: float = 0.3             # ambient light level (0-1)
    diffuse: bool = True             # Lambert shading from the sun
    specular: float = 0.25           # Blinn-Phong highlight strength (0 = off)
    shininess: float = 40.0          # Blinn-Phong exponent (5-200)
    shadows: float = 0.0             # soft shadows: penumbra sharpness, 0 = off (4-64)
    occlusion: float = 0.015         # ambient occlusion from the marching step count (0 = off)
    occlusion_colour: tuple[float, float, float] = (0.0, 0.0, 0.0)  # colour of occluded light
    contact_shadows: float = 0.0     # ambient occlusion from 5 distance samples along the normal
                                     # (0 = off, 0.5-1 typical); crisper than the step-count occlusion
    contact_radius: float = 0.25     # reach of contact_shadows in world units
    reflections: int = 0             # number of mirror bounces (0-3)
    reflectivity: float = 0.25       # fraction of light reflected at each bounce

    # --- atmosphere and background
    background: tuple[float, float, float] = (0.55, 0.7, 0.9)  # sky colour at the horizon
    zenith: tuple[float, float, float] = (0.25, 0.45, 0.8)     # sky colour straight up
    sun_strength: float = 1.0        # brightness of the sun disc in the sky (0 = no sun)
    sun_sharpness: float = 600.0     # exponent of the sun's falloff (bigger = smaller sun)
    fog: float = 0.0                 # exponential fog density (0 = off, 0.01-0.2)
    glow: float = 0.0                # glow around near misses (0 = off, 0.1-1)
    glow_colour: tuple[float, float, float] = (1.0, 0.8, 0.5)
    glow_width: float = 0.02         # angular width of the glow (radians)

    # --- camera effects
    exposure: float = 1.0            # brightness multiplier before tone mapping
    tone_mapping: str = "none"       # "none" (clamp), "reinhard" or "aces": roll highlights off softly
    gamma: float = 1.0               # output gamma (1 = none, 2.2 for linear lighting)
    vignette: float = 0.0            # darkening towards the corners (0-1)
    aperture: float = 0.0            # depth of field: lens radius, 0 = pinhole (0.001-0.1)
    focus_distance: float = 5.0      # distance that is in focus with depth of field
    motion_blur: float = 0.0         # shutter: fraction of the motion since the last frame (0-1)

    extra: dict[str, str] = field(default_factory=dict)  # additional raw #defines

    def with_(self, **changes) -> RenderOptions:
        """A copy with some fields changed."""
        return replace(self, **changes)

    def defines(self) -> list[str]:
        """The options as GLSL ``#define`` lines (names in upper case)."""
        if self.projection not in PROJECTIONS:
            raise ValueError(f"projection must be one of {PROJECTIONS}, not {self.projection!r}")
        if self.tone_mapping not in TONE_MAPPINGS:
            raise ValueError(f"tone_mapping must be one of {TONE_MAPPINGS}, not {self.tone_mapping!r}")
        if self.samples < 1 or self.max_steps < 1 or self.reflections < 0:
            raise ValueError("samples and max_steps must be >= 1 and reflections >= 0")
        lines = []
        for f in fields(self):
            value = getattr(self, f.name)
            name = f.name.upper()
            if f.name == "extra":
                continue
            if f.name == "projection":
                lines.append(f"#define PROJECTION {PROJECTIONS.index(value)}")
            elif f.name == "tone_mapping":
                lines.append(f"#define TONE_MAPPING {TONE_MAPPINGS.index(value)}")
            elif isinstance(value, bool):
                lines.append(f"#define {name} {int(value)}")
            elif isinstance(value, int):
                lines.append(f"#define {name} {value}")
            elif isinstance(value, tuple):
                lines.append(f"#define {name} vec3({', '.join(literal(float(v)) for v in value)})")
            else:
                lines.append(f"#define {name} {literal(float(value))}")
        lines += [f"#define {k} {v}" for k, v in self.extra.items()]
        return lines


def tone_map(colour, mode: str):
    """The tone-mapping curve of the shader, in NumPy: maps exposed linear colour (before the
    final clamp to 0..1 and the gamma) with ``mode`` one of ``TONE_MAPPINGS``."""
    import numpy as np

    c = np.asarray(colour, dtype=np.float64)
    if mode == "none":
        return c
    if mode == "reinhard":  # extended Reinhard with white point 4
        return c * (1.0 + c / 16.0) / (1.0 + c)
    if mode == "aces":  # Narkowicz's fit of the ACES filmic curve
        return (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14)
    raise ValueError(f"tone_mapping must be one of {TONE_MAPPINGS}, not {mode!r}")
