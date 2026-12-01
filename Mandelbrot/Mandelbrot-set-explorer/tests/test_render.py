"""Escape counts, views and the renderers (render.py has no GUI code)."""

import math
import time
from itertools import pairwise

import numpy as np
import pytest
from render import (
    INSIDE,
    Renderer,
    View,
    escape_time,
    escape_times,
    known_inside,
    row_bands,
)


@pytest.mark.parametrize("c", [0, -1, -2, 0.25, 1j, -1j, -0.1 + 0.1j, -1.75, -0.12 + 0.75j])
def test_points_of_the_set_never_escape(c):
    assert escape_time(c.real, c.imag, 2000) == INSIDE


@pytest.mark.parametrize("c, n", [(2, 2), (1, 3), (-2.1, 1), (3j, 1), (0.5, 5), (1 + 1j, 2)])
def test_escape_counts(c, n):
    # z_0 = 0, z_1 = c, ...; n is the first index with |z_n| > 2
    assert escape_time(c.real, c.imag, 200) == n


def test_escape_count_against_complex_arithmetic():
    # an independent loop over Python complex numbers; abs() and the squared test can only
    # disagree for points exactly on |z| = 2, which these samples avoid
    rng = np.random.default_rng(1)
    for c in rng.uniform(-2.2, 1.0, 300) + 1j * rng.uniform(-1.3, 1.3, 300):
        z, expected = 0j, INSIDE
        for n in range(1, 301):
            z = z * z + c
            if abs(z) > 2:
                expected = n
                break
        assert escape_time(c.real, c.imag, 300) == expected, c


def test_cardioid_cusp_and_its_neighbour():
    assert escape_time(0.25, 0, 5000) == INSIDE
    assert 1 < escape_time(0.26, 0, 200) < 200


def test_known_inside_regions():
    # points just inside the cardioid c = w/2 - w^2/4 (|w| <= 1) and the disc |c + 1| <= 1/4
    w = 0.999 * np.exp(1j * np.linspace(0, 2 * np.pi, 50))
    cardioid = w / 2 - w * w / 4
    disc = -1 + 0.25 * w
    for c in [0, -0.5, -1, *cardioid, *disc]:
        assert known_inside(np.array([c.real]), np.array([c.imag]))[0], c
    for c in [0.3, 0.26 + 0.0001j, 0.4 + 0.1j, -0.75 + 0.05j, -1.3, 1j, -2]:
        assert not known_inside(np.array([c.real]), np.array([c.imag]))[0], c


def test_view_mapping():
    view = View(x=-0.5, y=0.25, radius=1.0, width=300, height=200)
    assert view.step == pytest.approx(0.01)
    assert view.point(150, 100) == (-0.5, 0.25)
    left, right, bottom, top = view.bounds()
    assert (left, right, bottom, top) == pytest.approx((-2.0, 1.0, -0.75, 1.25))
    assert view.point(0, 0) == pytest.approx((left, top))  # row 0 is the top: largest imaginary part


def test_zoom_in_then_out_at_the_centre_restores_the_view():
    view = View(x=-0.5, y=0.25, radius=1.2, width=300, height=200)
    deeper = view.zoomed_in(150, 100)
    assert deeper.radius == pytest.approx(0.12)
    assert (deeper.x, deeper.y) == (view.x, view.y)
    back = deeper.zoomed_out(150, 100)
    assert back.bounds() == pytest.approx(view.bounds(), abs=1e-12)


def test_clicks_above_the_middle_move_to_larger_imaginary_parts():
    view = View(x=0, y=0, radius=1, width=100, height=100)
    assert view.zoomed_in(50, 10).y > 0
    assert view.centred_on(90, 50).x > 0
    assert view.centred_on(90, 50).radius == view.radius


def test_vectorised_renderer_matches_the_point_loop():
    for view in [View(x=-0.7436, y=0.1318, radius=0.02, width=48, height=36, iterations=400),
                 View(width=40, height=30, iterations=150)]:  # the whole set, cardioid included
        counts = escape_times(view)
        reference = np.array([[escape_time(*view.point(px + 0.5, py + 0.5), view.iterations)
                               for px in range(view.width)] for py in range(view.height)])
        assert counts.shape == (view.height, view.width)
        assert counts.dtype == np.int32
        assert np.array_equal(counts, reference)
        assert (counts == INSIDE).any() and (counts != INSIDE).any()


def test_rows_of_a_band_match_the_full_image():
    view = View(width=30, height=25, iterations=100)
    assert np.array_equal(escape_times(view, 7, 19), escape_times(view)[7:19])


def test_area_of_the_set():
    # The area of the Mandelbrot set is about 1.50659 (Ewing and Schober; Thorsen). Counting
    # pixels that survive a finite iteration limit overestimates it slightly.
    view = View(x=-0.75, y=0.0, radius=1.25, width=500, height=500, iterations=1000)
    counts = escape_times(view)
    area = np.count_nonzero(counts == INSIDE) * view.step ** 2
    assert 1.505 < area < 1.52, area


def test_row_bands_cover_every_row_once():
    for height in (1, 7, 600, 601):
        for parts in range(1, 70):
            bands = row_bands(height, parts)
            rows = [r for start, stop in bands for r in range(start, stop)]
            assert rows == list(range(height))
            sizes = [stop - start for start, stop in bands]
            assert max(sizes) - min(sizes) <= 1
            assert len(bands) == min(parts, height)


def test_parallel_and_single_process_renderers_agree():
    view = View(width=64, height=48, iterations=120)
    with Renderer(parallel=False) as single, Renderer(parallel=True, workers=3) as pool:
        assert np.array_equal(pool.render(view), single.render(view))
        deeper = view.zoomed_in(20, 10)
        assert np.array_equal(pool.render(deeper), single.render(deeper))
        assert pool._pool is not None  # the pool is created once and reused


def test_escape_count_bound():
    # once |z| > 2 the orbit grows: |z_{n+1}| >= |z_n|^2 - |c| > |z_n| for |c| <= 2 < |z_n|
    for c in (-1.9 + 0.1j, 0.3 + 0.6j, -0.75 + 0.1j, 0.2501):
        n = escape_time(c.real, c.imag, 5000)
        assert n != INSIDE, c
        z = 0j
        for _ in range(n):
            z = z * z + c
        growth = [abs(z)]
        for _ in range(4):
            z = z * z + c
            growth.append(abs(z))
        assert all(b > a for a, b in pairwise(growth)), c
        assert math.isfinite(growth[0])


def test_inside_is_minus_one():
    # the documented value for points that did not escape
    assert INSIDE == -1


def test_cycle_test_and_cardioid_test_never_change_an_answer():
    # a grid across the boundary regions, with the scalar reference loop (no shortcuts) as the judge
    for view in [View(x=-0.7436, y=0.1318, radius=0.004, width=60, height=60, iterations=2500),
                 View(x=-1.7685, y=0.0, radius=0.002, width=60, height=40, iterations=3000),
                 View(x=0.25, y=0.0, radius=0.001, width=60, height=40, iterations=3000),
                 View(x=-0.1, y=0.65, radius=0.05, width=60, height=60, iterations=2000)]:
        counts = escape_times(view)
        reference = np.array([[escape_time(*view.point(px + 0.5, py + 0.5), view.iterations)
                               for px in range(view.width)] for py in range(view.height)])
        assert np.array_equal(counts, reference), view


def test_smooth_counts():
    from render import smooth_escape_times

    view = View(x=-0.7436, y=0.1318, radius=0.02, width=64, height=48, iterations=400)
    counts = escape_times(view)
    nu = smooth_escape_times(view)
    assert nu.dtype == np.float32 and nu.shape == counts.shape
    inside = counts == INSIDE
    assert (nu[inside] == INSIDE).all() and (nu[~inside] >= 0).all()
    assert (nu[~inside] <= view.iterations - 1).all()
    gap = nu[~inside] - counts[~inside]
    assert gap.min() > -1.5 and gap.max() < 5.5 and abs(gap.mean()) < 1.0


def test_smooth_counts_have_no_jumps():
    from render import smooth_escape_times

    # along the real axis outside the set, neighbouring pixels differ by little where the
    # integer counts jump by whole steps
    view = View(x=0.7, y=0.0003, radius=1e-4, width=2000, height=1, iterations=3000)  # step 2e-4
    row = smooth_escape_times(view)[0]
    counts = escape_times(view)[0]
    ok = (row >= 0) & (np.roll(row, 1) >= 0)
    ok[0] = False
    assert np.abs(np.diff(row))[ok[1:]].max() < 0.2
    assert np.abs(np.diff(counts.astype(float)))[ok[1:]].max() >= 1


def test_zoom_about_a_point_keeps_it_fixed():
    view = View(x=-0.5, y=0.25, radius=1.2, width=300, height=200)
    for factor in (2.0, 0.5, 1.5):
        zoomed = view.zoomed_at(70, 30, factor)
        assert zoomed.radius == pytest.approx(view.radius / factor)
        assert zoomed.point(70, 30) == pytest.approx(view.point(70, 30))


def test_drag_moves_the_picture_with_the_pointer():
    view = View(x=-0.5, y=0.25, radius=1.2, width=300, height=200)
    grabbed = view.point(100, 80)
    dragged = view.panned(40, -25)
    assert dragged.point(140, 55) == pytest.approx(grabbed)
    assert dragged.radius == view.radius


def test_box_zoom_shows_the_whole_box():
    view = View(x=-0.5, y=0.25, radius=1.2, width=300, height=200)
    box = view.boxed(60, 50, 160, 90)  # 100 x 40 pixels
    assert box.point(150, 100) == pytest.approx(view.point(110, 70))
    left, right, bottom, top = view.bounds()
    for px, py in [(60, 50), (160, 90)]:
        x, y = view.point(px, py)
        b_left, b_right, b_bottom, b_top = box.bounds()
        assert b_left <= x <= b_right and b_bottom <= y <= b_top
    # the width of the box fills the width of the window (it is the wider side relative to the window)
    assert box.bounds()[1] - box.bounds()[0] == pytest.approx(100 * view.step, rel=1e-9)
    assert box.boxed(0, 0, 300, 200).radius == pytest.approx(box.radius)
    # a box given in any corner order is the same box
    assert view.boxed(160, 90, 60, 50) == box


def test_sized_and_valid():
    view = View()
    assert view.sized(100, 50) == View(width=100, height=50)
    assert view.valid()
    for bad in [View(radius=0), View(radius=float("nan")), View(x=float("inf")), View(width=0),
                View(width=100000, height=100000), View(iterations=0)]:
        assert not bad.valid(), bad


def test_background_jobs_deliver_every_band_and_match_the_direct_render():
    view = View(width=120, height=90, iterations=150)
    for parallel in (False, True):
        with Renderer(parallel=parallel, workers=3) as renderer:
            for smooth in (False, True):
                job = renderer.submit(view, smooth=smooth, coarse=True)
                pieces = []
                while not job.done:
                    pieces += job.poll()
                    time.sleep(0.005)
                pieces += job.poll()
                kinds = [p[0] for p in pieces]
                assert kinds.count("coarse") == 1
                rows = [r for kind, *rest in pieces if kind == "band" for r in range(*rest[0])]
                assert sorted(rows) == list(range(view.height))
                coarse = next(p[1] for p in pieces if p[0] == "coarse")
                assert coarse.shape == (view.height // 4, view.width // 4)
                image = np.zeros((view.height, view.width), dtype=np.float32 if smooth else np.int32)
                for kind, *rest in pieces:
                    if kind == "band":
                        image[rest[0][0]:rest[0][1]] = rest[1]
                direct = renderer.render(view, smooth=smooth)
                assert np.array_equal(image, direct)
                assert np.array_equal(job.result(), direct)


def test_cancelling_a_job_drops_what_has_not_started():
    view = View(x=-0.7436, y=0.1318, radius=1e-3, width=300, height=300, iterations=6000)
    with Renderer(parallel=False) as renderer:
        job = renderer.submit(view, coarse=False)
        job.cancel()
        deadline = time.time() + 60
        while not job.done and time.time() < deadline:
            time.sleep(0.01)
        assert job.done and job.cancelled
        # at most the band that was already running arrives
        assert len([p for p in job.poll() if p[0] == "band"]) <= 1
