"""The instant preview of a moved or zoomed picture."""

import numpy as np
from PIL import Image
from preview import preview_image
from render import View


def gradient(width=60, height=40):
    array = np.zeros((height, width, 3), dtype=np.uint8)
    array[..., 0] = np.arange(width) * 4
    array[..., 1] = (np.arange(height) * 6)[:, None]
    array[..., 2] = 77
    return Image.fromarray(array, "RGB"), array


def test_same_view_changes_nothing():
    image, array = gradient()
    view = View(width=60, height=40)
    assert np.array_equal(np.asarray(preview_image(image, view, view)), array)


def test_drag_shifts_the_pixels():
    image, array = gradient()
    old = View(width=60, height=40)
    new = old.panned(10, 5)  # the picture moves 10 right and 5 down
    out = np.asarray(preview_image(image, old, new))
    assert np.array_equal(out[5:, 10:], array[:-5, :-10])
    assert (out[:5] == 0).all() and (out[:, :10] == 0).all()  # newly uncovered parts are black


def test_zoom_in_enlarges_the_middle():
    image, array = gradient()
    old = View(width=60, height=40)
    new = old.zoomed_in(30, 20, 2.0)
    out = np.asarray(preview_image(image, old, new))
    for x, y in [(30, 20), (10, 10), (50, 30), (0, 0), (59, 39)]:
        sx, sy = int((x + 0.5 - 30) / 2 + 30), int((y + 0.5 - 20) / 2 + 20)
        assert np.array_equal(out[y, x], array[sy, sx]), (x, y)


def test_zoom_out_shrinks_the_picture_with_a_black_border():
    image, array = gradient()
    old = View(width=60, height=40)
    new = old.zoomed_out(30, 20, 2.0)
    out = np.asarray(preview_image(image, old, new))
    assert (out[0] == 0).all() and (out[:, 0] == 0).all()
    assert np.array_equal(out[20, 30], array[21, 31])  # new pixel centre (30.5, 20.5) is old (31, 21)
    assert not (out[10:30, 15:45] == 0).all()
