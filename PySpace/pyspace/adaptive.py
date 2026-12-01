"""Adaptive render scale: keep the frame rate up while the camera moves.

Ray marching cost grows with the number of pixels. While you fly (keys or mouse in use), the
frame is rendered at a fraction ``scale`` of the window size and stretched to fit; as soon as
the camera has been still for ``settle_frames`` frames the scale goes back to 1 and the picture
sharpens. Cost per frame is taken as proportional to ``scale ** 2``, so the scale that meets the
target frame time is ``sqrt(target_ms / full_ms)`` where ``full_ms`` is the cost at scale 1,
estimated from the frames just drawn. The controller is a plain object with no OpenGL in it.
"""

from __future__ import annotations

import math


class ScaleController:
    def __init__(self, target_ms: float = 33.0, min_scale: float = 0.25, max_scale: float = 1.0,
                 settle_frames: int = 20, step: float = 0.05, smoothing: float = 0.3):
        if not 0.0 < min_scale <= max_scale <= 1.0:
            raise ValueError("need 0 < min_scale <= max_scale <= 1")
        if target_ms <= 0.0:
            raise ValueError("target_ms must be positive")
        self.target_ms = target_ms
        self.min_scale = min_scale
        self.max_scale = max_scale
        self.settle_frames = settle_frames
        self.step = step
        self.smoothing = smoothing
        self.scale = max_scale
        self.full_ms: float | None = None  # smoothed estimate of the frame time at scale 1
        self._still = 0

    def update(self, frame_ms: float, moving: bool) -> float:
        """Report the time the last frame took (at ``self.scale``) and whether the camera is
        moving; returns the scale for the next frame."""
        estimate = max(frame_ms, 1e-3) / (self.scale * self.scale)
        if self.full_ms is None:
            self.full_ms = estimate
        else:
            self.full_ms += self.smoothing * (estimate - self.full_ms)

        if moving:
            self._still = 0
            wanted = math.sqrt(self.target_ms / self.full_ms)
            wanted = min(self.max_scale, max(self.min_scale, wanted))
            wanted = round(wanted / self.step) * self.step
            wanted = min(self.max_scale, max(self.min_scale, wanted))
            # a change of less than one step is noise: keep the picture stable
            if abs(wanted - self.scale) >= self.step * 0.99:
                self.scale = wanted
        else:
            self._still += 1
            if self._still >= self.settle_frames:
                self.scale = self.max_scale
        return self.scale

    def reset(self) -> None:
        """Forget the cost estimate (after the scene or the quality settings changed)."""
        self.scale = self.max_scale
        self.full_ms = None
        self._still = 0
