"""The GPU's tone mapping against pyspace.options.tone_map: python3 tests/tone_check.py

The camera looks at the sky, away from the scene, where the picture is the horizon colour times
the exposure, so the colour of the centre pixel is known: tone_map(background * exposure), then
the clamp and the gamma.  Each mode is compared to within two grey levels.
"""

import os
import sys

os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import numpy as np  # noqa: E402
import pygame  # noqa: E402

from pyspace.examples import EXAMPLES  # noqa: E402
from pyspace.flight import look_at  # noqa: E402
from pyspace.options import TONE_MAPPINGS, RenderOptions, tone_map  # noqa: E402
from pyspace.renderer import Renderer, read_pixels  # noqa: E402

SIZE = (32, 24)
EXPOSURE = 2.4
GAMMA = 2.2


def main() -> int:
    pygame.display.init()
    pygame.display.set_mode(SIZE, pygame.OPENGL | pygame.DOUBLEBUF)
    failures = 0
    # at the origin looking along +z, away from every example, so only the sky is visible
    pose = look_at((0.0, 0.0, 0.0), (0.0, 0.0, 10.0))
    for mode in TONE_MAPPINGS:
        options = RenderOptions(tone_mapping=mode, exposure=EXPOSURE, gamma=GAMMA, sun_strength=0.0,
                                background=(0.55, 0.3, 0.1), zenith=(0.55, 0.3, 0.1)).with_(shadows=0.0)
        renderer = Renderer(EXAMPLES["menger"].build(), options)
        renderer.build()
        renderer.draw(SIZE, pose, {})
        pixel = read_pixels(SIZE)[SIZE[1] // 2, SIZE[0] // 2].astype(float)
        expected = np.clip(tone_map(np.array(options.background) * EXPOSURE, mode), 0.0, 1.0) ** (1.0 / GAMMA) * 255.0
        good = np.all(np.abs(pixel - expected) <= 2.0)
        print(f"{mode}: GPU {pixel.astype(int).tolist()}, reference {np.round(expected).astype(int).tolist()}"
              f"{' ok' if good else ' DIFFERS'}")
        failures += not good
    pygame.quit()
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
