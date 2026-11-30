# SPDX-License-Identifier: MIT
"""Encoder tests. BMPs are encoded by bin/encoder and the JPEGs are decoded
by Pillow (libjpeg-turbo), the reference decoder."""

from __future__ import annotations

import pathlib
import shutil
import subprocess

import pytest
from PIL import Image

from support import (
    assert_clean_failure,
    assert_success,
    bmp_bytes,
    frame_sampling,
    psnr,
    run,
    segments,
    synthetic_image,
)

# Measured on synthetic_image(160, 120, seed=1) - hard-edged shapes in
# saturated colours plus noise, so chroma subsampling costs a lot:
#   q90 4:2:0 27.91 dB   q90 4:4:4 35.38 dB   q50 4:2:0 24.64 dB   q50 4:4:4 28.84 dB
# Pillow's encoder at the same settings scores within 0.05 dB of these.
MIN_PSNR_DB = {
    (90, "4:2:0"): 27.5,
    (90, "4:4:4"): 35.0,
    (50, "4:2:0"): 24.2,
    (50, "4:4:4"): 28.4,
}
MAX_PSNR_DEFICIT_VS_PILLOW_DB = 0.25
SIZE_RATIO_VS_PILLOW = (0.95, 1.05)


def encode(encoder: pathlib.Path, image: Image.Image, tmp_path: pathlib.Path, *options: str) -> pathlib.Path:
    bmp = tmp_path / "source.bmp"
    image.save(bmp)
    jpeg = tmp_path / "encoded.jpg"
    assert_success(run(encoder, bmp, jpeg, *options))
    return jpeg


def pillow_decode(jpeg: pathlib.Path) -> Image.Image:
    with Image.open(jpeg) as image:
        assert image.format == "JPEG"
        return image.convert("RGB")


@pytest.mark.parametrize("quality, sampling", list(MIN_PSNR_DB))
def test_quality_against_source_and_pillow(encoder, tmp_path, quality, sampling):
    source = synthetic_image(160, 120, seed=1)
    jpeg = encode(encoder, source, tmp_path, "--quality", str(quality), "--sampling", sampling)
    ours = psnr(source, pillow_decode(jpeg))
    assert ours >= MIN_PSNR_DB[(quality, sampling)], f"{ours:.2f} dB"

    # Same tables, same quality: the result should be as good as libjpeg's.
    reference = tmp_path / "pillow.jpg"
    source.save(reference, quality=quality, subsampling=sampling)
    theirs = psnr(source, pillow_decode(reference))
    assert ours >= theirs - MAX_PSNR_DEFICIT_VS_PILLOW_DB, f"ours {ours:.2f} dB, Pillow {theirs:.2f} dB"
    ratio = jpeg.stat().st_size / reference.stat().st_size
    assert SIZE_RATIO_VS_PILLOW[0] <= ratio <= SIZE_RATIO_VS_PILLOW[1], ratio


def test_quality_is_monotonic(encoder, tmp_path):
    source = synthetic_image(96, 64, seed=2)
    results = []
    for quality in (5, 25, 50, 75, 90, 100):
        jpeg = encode(encoder, source, tmp_path, "-q", str(quality), "--444")
        results.append((jpeg.stat().st_size, psnr(source, pillow_decode(jpeg))))
    sizes, qualities = zip(*results)
    assert list(sizes) == sorted(sizes)
    assert list(qualities) == sorted(qualities)
    assert qualities[-1] > 45  # quality 100: all-ones tables, only rounding error left


@pytest.mark.parametrize("quality", [1, 10, 25, 50, 75, 90, 100])
def test_quantisation_tables_match_libjpeg_scaling(encoder, tmp_path, quality):
    source = synthetic_image(16, 16, seed=3)
    jpeg = encode(encoder, source, tmp_path, "--quality", str(quality))
    reference = tmp_path / "pillow.jpg"
    source.save(reference, quality=quality)
    with Image.open(jpeg) as ours, Image.open(reference) as theirs:
        assert ours.quantization == theirs.quantization


def test_huffman_tables_are_the_annex_k_tables(encoder, tmp_path):
    # libjpeg uses the T.81 Annex K tables unless asked to optimise.
    source = synthetic_image(16, 16, seed=4)
    jpeg = encode(encoder, source, tmp_path)
    reference = tmp_path / "pillow.jpg"
    source.save(reference, optimize=False)

    def tables(path: pathlib.Path) -> dict[int, bytes]:
        found = {}
        for marker, payload in segments(path.read_bytes()):
            if marker != 0xC4:
                continue
            pos = 0
            while pos < len(payload):
                count = sum(payload[pos + 1 : pos + 17])
                found[payload[pos]] = payload[pos + 1 : pos + 17 + count]
                pos += 17 + count
        return found

    assert tables(jpeg) == tables(reference)
    assert set(tables(jpeg)) == {0x00, 0x01, 0x10, 0x11}


@pytest.mark.parametrize(
    "options, factors",
    [
        ((), [(2, 2), (1, 1), (1, 1)]),  # default 4:2:0
        (("--444",), [(1, 1), (1, 1), (1, 1)]),
        (("--sampling", "4:2:2"), [(2, 1), (1, 1), (1, 1)]),
        (("--sampling=4:1:1",), [(4, 1), (1, 1), (1, 1)]),
        (("--sampling", "4:4:0"), [(1, 2), (1, 1), (1, 1)]),
    ],
)
def test_stream_structure(encoder, tmp_path, options, factors):
    jpeg = encode(encoder, synthetic_image(40, 30, seed=5), tmp_path, *options)
    data = jpeg.read_bytes()
    markers = [m for m, _ in segments(data)]
    assert markers == [0xE0, 0xDB, 0xC0, 0xC4, 0xDA]  # JFIF, DQT, SOF0, DHT, SOS
    assert segments(data)[0][1].startswith(b"JFIF\x00")
    assert frame_sampling(data) == factors
    assert data.endswith(b"\xff\xd9")


def test_default_quality_is_90(encoder, tmp_path):
    source = synthetic_image(16, 16, seed=6)
    jpeg = encode(encoder, source, tmp_path)
    reference = tmp_path / "pillow.jpg"
    source.save(reference, quality=90)
    with Image.open(jpeg) as ours, Image.open(reference) as theirs:
        assert ours.quantization == theirs.quantization


@pytest.mark.parametrize("size", [(1, 1), (17, 9), (33, 65), (7, 3), (16, 16)], ids=lambda s: f"{s[0]}x{s[1]}")
@pytest.mark.parametrize("sampling", ["4:2:0", "4:4:4", "4:2:2", "4:1:1", "4:4:0"])
def test_odd_sizes(encoder, decoder, tmp_path, size, sampling):
    source = synthetic_image(*size, seed=7)
    jpeg = encode(encoder, source, tmp_path, "--quality", "90", "--sampling", sampling)
    reference = pillow_decode(jpeg)
    assert reference.size == size
    # Our decoder agrees with Pillow on our own files as well.
    ours = tmp_path / "ours.bmp"
    assert_success(run(decoder, jpeg, ours))
    with Image.open(ours) as image:
        assert psnr(image, reference) >= 40.0


@pytest.mark.parametrize("size", [(17, 9), (33, 65), (5, 21)], ids=lambda s: f"{s[0]}x{s[1]}")
@pytest.mark.parametrize("sampling", ["4:2:0", "4:1:1"])
def test_partial_mcus_are_padded_by_edge_replication(encoder, tmp_path, size, sampling):
    # A flat image stays flat only if the padding added to complete the last
    # MCU row/column repeats the edge; padding with zeros would leave dark
    # ringing in the right-most columns and bottom rows.
    colour = (200, 120, 40)
    source = Image.new("RGB", size, colour)
    jpeg = encode(encoder, source, tmp_path, "--quality", "50", "--sampling", sampling)
    decoded = pillow_decode(jpeg)
    samples = decoded.tobytes()
    worst = max(abs(samples[i] - colour[i % 3]) for i in range(len(samples)))
    assert worst <= 3


@pytest.mark.parametrize(
    "header_size, top_down",
    [(12, False), (40, False), (40, True), (108, False), (124, True), (124, False)],
    ids=["core12", "info40-bottom-up", "info40-top-down", "v4-108", "v5-124-top-down", "v5-124"],
)
def test_bmp_header_variants(encoder, tmp_path, header_size, top_down):
    # Issue #388: every common 24-bit BMP flavour must be accepted, and the
    # row order must not matter.
    source = synthetic_image(37, 23, seed=8)
    reference_bmp = tmp_path / "pillow.bmp"
    source.save(reference_bmp)  # Pillow: BITMAPINFOHEADER, bottom-up
    reference_jpeg = tmp_path / "pillow.jpg"
    assert_success(run(encoder, reference_bmp, reference_jpeg))

    variant = tmp_path / "variant.bmp"
    variant.write_bytes(bmp_bytes(source, header_size=header_size, top_down=top_down))
    jpeg = tmp_path / "variant.jpg"
    assert_success(run(encoder, variant, jpeg))
    assert jpeg.read_bytes() == reference_jpeg.read_bytes()
    assert pillow_decode(jpeg).size == source.size


@pytest.mark.skipif(shutil.which("convert") is None, reason="ImageMagick not installed")
@pytest.mark.parametrize("flavour", ["BMP3", "BMP"])  # BITMAPINFOHEADER / ImageMagick's default (V5)
def test_imagemagick_bmp(encoder, tmp_path, flavour):
    source = synthetic_image(30, 20, seed=9)
    png = tmp_path / "source.png"
    source.save(png)
    bmp = tmp_path / "magick.bmp"
    subprocess.run(["convert", str(png), "-type", "TrueColor", f"{flavour}:{bmp}"], check=True)
    jpeg = tmp_path / "magick.jpg"
    assert_success(run(encoder, bmp, jpeg))
    # Same pixels as the Pillow-written BMP, so the same JPEG.
    assert jpeg.read_bytes() == encode(encoder, source, tmp_path).read_bytes()


def _bmp_with(source: Image.Image, **fields) -> bytes:
    data = bytearray(bmp_bytes(source))
    offsets = {"bits": (28, 2), "compression": (30, 4), "width": (18, 4), "planes": (26, 2), "dib": (14, 4)}
    for name, value in fields.items():
        at, size = offsets[name]
        data[at : at + size] = value.to_bytes(size, "little", signed=value < 0)
    return bytes(data)


@pytest.mark.parametrize(
    "make, message",
    [
        pytest.param(lambda s: _bmp_with(s, bits=32), "32 bits per pixel", id="32-bit"),
        pytest.param(lambda s: _bmp_with(s, compression=1), "compression method 1", id="rle8"),
        pytest.param(lambda s: _bmp_with(s, width=0), "zero or negative", id="zero-width"),
        pytest.param(lambda s: _bmp_with(s, planes=2), "plane", id="planes"),
        pytest.param(lambda s: _bmp_with(s, dib=20), "DIB header size", id="unknown-header"),
        pytest.param(lambda s: bmp_bytes(s)[:-7], "truncated", id="truncated-pixels"),
        pytest.param(lambda s: bmp_bytes(s)[:30], "truncated", id="truncated-header"),
        pytest.param(lambda s: b"PK\x03\x04" + bytes(60), "not a BMP", id="not-bmp"),
        pytest.param(lambda s: b"", "not a BMP", id="empty"),
    ],
)
def test_bad_bmps_are_rejected(asan_encoder, tmp_path, make, message):
    bmp = tmp_path / "bad.bmp"
    bmp.write_bytes(make(synthetic_image(9, 7, seed=10)))
    out = tmp_path / "bad.jpg"
    assert_clean_failure(run(asan_encoder, bmp, out), message)
    assert not out.exists()


def test_paletted_bmp_is_rejected(asan_encoder, tmp_path):
    bmp = tmp_path / "palette.bmp"
    synthetic_image(9, 7, seed=11).convert("P").save(bmp)
    assert_clean_failure(run(asan_encoder, bmp, tmp_path / "out.jpg"), "8 bits per pixel")


def test_cli(encoder, tmp_path):
    bmp = tmp_path / "picture.bmp"
    synthetic_image(12, 8, seed=12).save(bmp)
    assert_success(run(encoder, bmp))  # default output name
    assert (tmp_path / "picture.jpg").exists()
    for good in (["--quality=75"], ["-q", "1"], ["--quality", "100"], ["--sampling=4:4:4"]):
        assert_success(run(encoder, bmp, tmp_path / "x.jpg", *good))
    for bad in (["--quality", "0"], ["--quality", "101"], ["--quality", "high"], ["-q"], ["--sampling", "4:3:3"],
                ["--fast"], [tmp_path / "x.jpg", tmp_path / "y.jpg"]):
        result = run(encoder, bmp, *bad)
        assert result.returncode == 2, (bad, result.stderr)
        assert "usage: encoder" in result.stderr
    assert run(encoder).returncode == 2
    assert run(encoder, "--help").returncode == 0
    assert_clean_failure(run(encoder, tmp_path / "missing.bmp"), "cannot open")
