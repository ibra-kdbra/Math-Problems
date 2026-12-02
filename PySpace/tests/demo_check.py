"""Run ray_marcher_demo.py with scripted key presses: python3 tests/demo_check.py KEY...

Each KEY (a pygame key name such as p, c, escape) is pressed on its own frame, one
after the other, starting with the third frame. Run it in a scratch folder under a
display (e.g. xvfb-run): the demo writes screenshot.png and recordings to the
current folder.
"""

import os
import runpy
import sys

os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

import pygame  # noqa: E402

if __name__ == "__main__":
    # K_c, K_p, K_r ... and K_ESCAPE (pygame.key.key_code would need pygame.init())
    presses = [getattr(pygame, f"K_{name}", None) or getattr(pygame, f"K_{name.upper()}")
               for name in sys.argv[1:]]
    names = sys.argv[1:]
    real_get = pygame.event.get
    frame = [0]

    def scripted_get(*args, **kwargs):
        events = real_get(*args, **kwargs)
        frame[0] += 1
        step = frame[0] - 3
        if 0 <= step < len(presses):
            print(f"pressing {names[step]}", flush=True)
            events.append(pygame.event.Event(pygame.KEYDOWN, key=presses[step], mod=0, unicode="",
                                             scancode=0))
        return events

    pygame.event.get = scripted_get
    sys.argv = [os.path.join(HERE, "ray_marcher_demo.py")]
    runpy.run_path(sys.argv[0], run_name="__main__")
