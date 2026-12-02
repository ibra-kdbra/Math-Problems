"""Show the old picture moved to a new view at once, while the real one is computed.

The picture of a view is resampled so that every pixel of the new view takes the colour of the
pixel of the old picture that shows the same point of the plane (black where the old picture did
not reach). This is what makes dragging and zooming feel immediate.
"""

from __future__ import annotations

from PIL import Image
from render import View


def preview_image(image: Image.Image, old: View, new: View) -> Image.Image:
    """`image` (the picture of `old`) as it would look under `new`, nearest-neighbour sampled.
    Both views must have the image's size."""
    width, height = image.size
    scale = new.step / old.step
    # old pixel = half + (new pixel - half) * scale + (shift_x, -shift_y), with the centre shift in old pixels
    shift_x = (new.x - old.x) / old.step
    shift_y = (new.y - old.y) / old.step
    half_x, half_y = width / 2, height / 2
    offset_x = half_x + shift_x - half_x * scale
    offset_y = half_y - shift_y - half_y * scale
    return image.transform((width, height), Image.Transform.AFFINE,
                           (scale, 0.0, offset_x, 0.0, scale, offset_y),
                           resample=Image.Resampling.NEAREST, fillcolor=(0, 0, 0))
