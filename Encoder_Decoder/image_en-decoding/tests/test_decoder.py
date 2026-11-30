# SPDX-License-Identifier: MIT
"""Decoder tests. Images are written by Pillow (libjpeg-turbo), decoded by
bin/decoder and compared with Pillow's own decoding of the same file.

Two correct decoders of the same JPEG differ only by rounding in the IDCT,
chroma upsampling and colour conversion, so we require PSNR >= 40 dB (the
measured values are 50-70 dB; see README)."""

from __future__ import annotations

import pathlib

import pytest
from PIL import Image

from support import (
    assert_clean_failure,
    assert_success,
    find_segment,
    frame_sampling,
    noise_image,
    psnr,
    run,
    segments,
    synthetic_image,
)

MIN_PSNR_DB = 40.0
WIDTH, HEIGHT = 93, 67  # deliberately not a multiple of any MCU size


def decode(decoder: pathlib.Path, jpeg: pathlib.Path, tmp_path: pathlib.Path) -> tuple[Image.Image, str]:
    out = tmp_path / (jpeg.stem + ".bmp")
    result = run(decoder, jpeg, out)
    assert_success(result)
    with Image.open(out) as image:
        return image.convert("RGB"), result.stdout


def pillow_decode(jpeg: pathlib.Path) -> Image.Image:
    with Image.open(jpeg) as image:
        return image.convert("RGB")


def check_matches_pillow(decoder: pathlib.Path, jpeg: pathlib.Path, tmp_path: pathlib.Path) -> str:
    mine, stdout = decode(decoder, jpeg, tmp_path)
    reference = pillow_decode(jpeg)
    assert mine.size == reference.size
    value = psnr(mine, reference)
    assert value >= MIN_PSNR_DB, f"PSNR {value:.2f} dB against Pillow"
    return stdout


def _case(label: str, process: str, sampling: str, **options) -> pytest.param:
    return pytest.param(options, process, sampling, id=f"{process}-{sampling.replace(':', '')}-{label}")


COLOUR_CASES = (
    # Baseline, every subsampling Pillow supports, a range of qualities.
    [_case(f"q{q}", "baseline", s, subsampling=s, quality=q) for s in ("4:4:4", "4:2:2", "4:2:0") for q in (10, 25, 50, 75, 90, 100)]
    # Progressive (spectral selection + successive approximation).
    + [
        _case(f"q{q}", "progressive", s, subsampling=s, quality=q, progressive=True)
        for s in ("4:4:4", "4:2:2", "4:2:0")
        for q in (50, 90)
    ]
    # Restart intervals, counted in MCUs or in MCU rows.
    + [
        _case("rst1", "baseline", "4:2:0", subsampling="4:2:0", restart_marker_blocks=1),
        _case("rst3", "baseline", "4:2:2", subsampling="4:2:2", restart_marker_blocks=3),
        _case("rst7", "baseline", "4:4:4", subsampling="4:4:4", restart_marker_blocks=7),
        _case("rst-row", "baseline", "4:2:0", subsampling="4:2:0", restart_marker_rows=1),
        _case("rst2", "progressive", "4:2:0", subsampling="4:2:0", progressive=True, restart_marker_blocks=2),
        _case("rst-row", "progressive", "4:4:4", subsampling="4:4:4", progressive=True, restart_marker_rows=1),
    ]
    # Optimised (image-specific) Huffman tables.
    + [
        _case("optimized", "baseline", "4:2:0", subsampling="4:2:0", optimize=True, quality=85),
        _case("optimized", "progressive", "4:2:2", subsampling="4:2:2", optimize=True, progressive=True),
    ]
)


@pytest.mark.parametrize("options, process, sampling", COLOUR_CASES)
def test_colour_matches_pillow(decoder, tmp_path, options, process, sampling):
    jpeg = tmp_path / "in.jpg"
    synthetic_image(WIDTH, HEIGHT, seed=1).save(jpeg, **options)
    stdout = check_matches_pillow(decoder, jpeg, tmp_path)
    assert f"{WIDTH}x{HEIGHT} {process} {sampling}" in stdout
    if "restart_marker_blocks" in options or "restart_marker_rows" in options:
        assert "restart interval" in stdout


@pytest.mark.parametrize("subsampling", ["4:4:4", "4:2:0"])
@pytest.mark.parametrize("progressive", [False, True])
def test_noise_matches_pillow(decoder, tmp_path, subsampling, progressive):
    # Random noise keeps almost every coefficient non-zero: long Huffman
    # codes, large magnitude categories, many refinement bits.
    jpeg = tmp_path / "noise.jpg"
    noise_image(64, 48, seed=2).save(jpeg, quality=95, subsampling=subsampling, progressive=progressive)
    check_matches_pillow(decoder, jpeg, tmp_path)


@pytest.mark.parametrize(
    "options",
    [
        pytest.param({"quality": 80}, id="baseline"),
        pytest.param({"quality": 80, "progressive": True}, id="progressive"),
        pytest.param({"quality": 30, "restart_marker_blocks": 2}, id="restarts"),
    ],
)
def test_greyscale_matches_pillow(decoder, tmp_path, options):
    jpeg = tmp_path / "grey.jpg"
    synthetic_image(WIDTH, HEIGHT, seed=3).convert("L").save(jpeg, **options)
    stdout = check_matches_pillow(decoder, jpeg, tmp_path)
    assert "greyscale" in stdout


ODD_SIZES = [(1, 1), (17, 9), (33, 65), (2, 3), (3, 3), (4, 4), (5, 2), (8, 8), (16, 16)]
ODD_VARIANTS = {
    "444": {"subsampling": "4:4:4"},
    "422": {"subsampling": "4:2:2"},
    "420": {"subsampling": "4:2:0"},
    "420-progressive": {"subsampling": "4:2:0", "progressive": True},
    "grey": {},
}


@pytest.mark.parametrize("size", ODD_SIZES, ids=lambda s: f"{s[0]}x{s[1]}")
@pytest.mark.parametrize("variant", list(ODD_VARIANTS))
def test_odd_sizes_match_pillow(decoder, tmp_path, size, variant):
    image = synthetic_image(*size, seed=4)
    if variant == "grey":
        image = image.convert("L")
    jpeg = tmp_path / "odd.jpg"
    image.save(jpeg, quality=90, **ODD_VARIANTS[variant])
    check_matches_pillow(decoder, jpeg, tmp_path)


def test_application_and_comment_segments_are_skipped(decoder, tmp_path):
    image = synthetic_image(WIDTH, HEIGHT, seed=5)
    plain = tmp_path / "plain.jpg"
    rich = tmp_path / "rich.jpg"
    image.save(plain, quality=80)
    # EXIF (APP1), an ICC profile split over two APP2 segments, a comment
    # (COM) and JFIF density: the entropy-coded data stays the same.
    image.save(
        rich,
        quality=80,
        exif=b"Exif\x00\x00II*\x00\x08\x00\x00\x00\x00\x00",
        icc_profile=bytes(range(256)) * 300,
        comment=b"made by the test suite",
        dpi=(300, 300),
    )
    markers = [m for m, _ in segments(rich.read_bytes())]
    assert {0xE1, 0xE2, 0xFE} <= set(markers)
    assert markers.count(0xE2) == 2

    # Hand-inserted extras: an APP15 and a COM segment and 0xFF fill bytes
    # in front of a marker (allowed by T.81 B.1.1.2).
    data = plain.read_bytes()
    at = find_segment(data, 0xDB)
    extra = b"\xff\xef\x00\x06abcd" + b"\xff\xfe\x00\x05xyz" + b"\xff\xff\xff"
    padded = tmp_path / "padded.jpg"
    padded.write_bytes(data[:at] + extra + data[at:])

    reference, _ = decode(decoder, plain, tmp_path)
    for variant in (rich, padded):
        decoded, _ = decode(decoder, variant, tmp_path)
        assert decoded.tobytes() == reference.tobytes()


def test_sof1_marker_decodes_like_baseline(decoder, tmp_path):
    baseline = tmp_path / "sof0.jpg"
    synthetic_image(WIDTH, HEIGHT, seed=6).save(baseline, quality=75)
    data = bytearray(baseline.read_bytes())
    data[find_segment(bytes(data), 0xC0) + 1] = 0xC1
    extended = tmp_path / "sof1.jpg"
    extended.write_bytes(bytes(data))
    a, _ = decode(decoder, baseline, tmp_path)
    b, stdout = decode(decoder, extended, tmp_path)
    assert a.tobytes() == b.tobytes()
    assert "extended sequential" in stdout


def test_sixteen_bit_quantisation_tables(decoder, tmp_path):
    # Entries above 255 force 16-bit DQT entries, and libjpeg then labels the
    # frame SOF1 (extended sequential) because it is no longer baseline.
    table = [min(400, 2 + 7 * i) for i in range(64)]
    jpeg = tmp_path / "q16.jpg"
    synthetic_image(WIDTH, HEIGHT, seed=7).save(jpeg, qtables=[table, table], subsampling="4:4:4")
    found = segments(jpeg.read_bytes())
    assert any(m == 0xDB and payload[0] >> 4 == 1 for m, payload in found), "expected a 16-bit DQT"
    assert any(m == 0xC1 for m, _ in found)
    assert "extended sequential" in check_matches_pillow(decoder, jpeg, tmp_path)


def test_adobe_rgb_without_colour_transform(decoder, tmp_path):
    jpeg = tmp_path / "rgb.jpg"
    synthetic_image(WIDTH, HEIGHT, seed=8).save(jpeg, quality=85, keep_rgb=True)
    assert any(m == 0xEE and payload.startswith(b"Adobe") for m, payload in segments(jpeg.read_bytes()))
    check_matches_pillow(decoder, jpeg, tmp_path)


@pytest.mark.parametrize("sampling, factors", [("4:1:1", (4, 1)), ("4:4:0", (1, 2))])
def test_subsamplings_pillow_cannot_write(decoder, encoder, tmp_path, sampling, factors):
    # Pillow can decode but not write 4:1:1 and 4:4:0, so let our encoder
    # write them and use Pillow as the reference decoder.
    bmp = tmp_path / "in.bmp"
    synthetic_image(WIDTH, HEIGHT, seed=9).save(bmp)
    jpeg = tmp_path / "in.jpg"
    assert_success(run(encoder, bmp, jpeg, "--sampling", sampling))
    assert frame_sampling(jpeg.read_bytes()) == [factors, (1, 1), (1, 1)]
    assert sampling in check_matches_pillow(decoder, jpeg, tmp_path)


def _patched(tmp_path: pathlib.Path, edit) -> pathlib.Path:
    source = tmp_path / "source.jpg"
    synthetic_image(32, 24, seed=10).save(source, quality=75)
    data = bytearray(source.read_bytes())
    edit(data, find_segment(bytes(data), 0xC0))
    target = tmp_path / "patched.jpg"
    target.write_bytes(bytes(data))
    return target


def _set_marker(code: int):
    def edit(data: bytearray, sof: int) -> None:
        data[sof + 1] = code

    return edit


def _set_byte(offset: int, value: int):
    def edit(data: bytearray, sof: int) -> None:
        data[sof + 4 + offset] = value

    return edit


@pytest.mark.parametrize(
    "edit, message",
    [
        pytest.param(_set_marker(0xC9), "arithmetic coding", id="arithmetic-SOF9"),
        pytest.param(_set_marker(0xCA), "arithmetic coding", id="arithmetic-progressive-SOF10"),
        pytest.param(_set_marker(0xC3), "lossless", id="lossless-SOF3"),
        pytest.param(_set_marker(0xC5), "hierarchical", id="hierarchical-SOF5"),
        pytest.param(_set_byte(0, 12), "12-bit", id="12-bit-precision"),
        pytest.param(lambda d, s: d.__setitem__(slice(s + 5, s + 7), b"\x00\x00"), "DNL", id="height-from-DNL"),
    ],
)
def test_unsupported_processes_are_rejected(asan_decoder, tmp_path, edit, message):
    jpeg = _patched(tmp_path, edit)
    out = tmp_path / "out.bmp"
    assert_clean_failure(run(asan_decoder, jpeg, out), "unsupported JPEG", message)
    assert not out.exists()


def test_cmyk_is_rejected(asan_decoder, tmp_path):
    jpeg = tmp_path / "cmyk.jpg"
    synthetic_image(32, 24, seed=11).convert("CMYK").save(jpeg)
    assert_clean_failure(run(asan_decoder, jpeg, tmp_path / "out.bmp"), "four-component")


def test_cli_default_output_name_and_bmp_format(decoder, tmp_path):
    jpeg = tmp_path / "photo.jpg"
    synthetic_image(20, 10, seed=12).save(jpeg)
    assert_success(run(decoder, jpeg))
    bmp = (tmp_path / "photo.bmp").read_bytes()
    # A standard BMP: 'BM', 54-byte headers, 40-byte BITMAPINFOHEADER, 24 bpp, bottom-up.
    assert bmp[:2] == b"BM"
    assert int.from_bytes(bmp[10:14], "little") == 54
    assert int.from_bytes(bmp[14:18], "little") == 40
    assert int.from_bytes(bmp[22:26], "little", signed=True) == 10
    assert int.from_bytes(bmp[28:30], "little") == 24
    assert len(bmp) == 54 + 10 * 60  # 20 px * 3 bytes = 60, already a multiple of 4


def test_cli_usage_errors(decoder, tmp_path):
    assert run(decoder).returncode == 2
    assert run(decoder, "a.jpg", "b.bmp", "c.bmp").returncode == 2
    assert run(decoder, "--frobnicate", "a.jpg").returncode == 2
    help_text = run(decoder, "--help")
    assert help_text.returncode == 0 and "usage: decoder" in help_text.stdout
    assert_clean_failure(run(decoder, tmp_path / "missing.jpg"), "cannot open")
