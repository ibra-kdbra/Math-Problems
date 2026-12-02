# SPDX-License-Identifier: MIT
"""Helpers shared by the test modules: running the binaries, deterministic
test images, PSNR, hand-made BMP headers and a tiny JPEG segment parser."""

from __future__ import annotations

import math
import os
import pathlib
import random
import struct
import subprocess

from PIL import Image, ImageChops, ImageDraw, ImageFilter

PROJECT = pathlib.Path(__file__).resolve().parent.parent
RELEASE = PROJECT / "bin"
SANITIZED = PROJECT / "bin" / "asan"

# Give sanitizer failures their own exit codes so they can never be mistaken
# for the codec's own "rejected input" status (1).
SANITIZER_ENV = {
    **os.environ,
    "ASAN_OPTIONS": "detect_leaks=1:exitcode=86",
    "UBSAN_OPTIONS": "print_stacktrace=1:exitcode=87",
}
SANITIZER_MARKERS = ("Sanitizer", "runtime error:")


def run(binary: pathlib.Path, *args, timeout: float = 60) -> subprocess.CompletedProcess:
    """Runs one of the codec programs and returns the completed process."""
    return subprocess.run(
        [str(binary), *map(str, args)],
        capture_output=True,
        text=True,
        timeout=timeout,
        env=SANITIZER_ENV,
        check=False,
    )


def assert_clean_failure(result: subprocess.CompletedProcess, *fragments: str) -> None:
    """A rejected input: exit status 1, an explanation on stderr, no sanitizer report."""
    assert not any(m in result.stderr for m in SANITIZER_MARKERS), result.stderr
    assert result.returncode == 1, (result.returncode, result.stderr)
    for fragment in fragments:
        assert fragment in result.stderr, result.stderr


def assert_success(result: subprocess.CompletedProcess) -> None:
    assert not any(m in result.stderr for m in SANITIZER_MARKERS), result.stderr
    assert result.returncode == 0, (result.returncode, result.stderr)


def psnr(a: Image.Image, b: Image.Image) -> float:
    """Peak signal-to-noise ratio over all RGB samples, in dB:
    10 log10(255^2 / MSE). Identical images give infinity."""
    assert a.size == b.size, (a.size, b.size)
    histogram = ImageChops.difference(a.convert("RGB"), b.convert("RGB")).histogram()
    squared_error = sum(count * (i % 256) ** 2 for i, count in enumerate(histogram))
    if squared_error == 0:
        return math.inf
    samples = a.size[0] * a.size[1] * 3
    return 10 * math.log10(255**2 * samples / squared_error)


def synthetic_image(width: int, height: int, seed: int = 0) -> Image.Image:
    """A deterministic, photo-like test image: smooth gradients in each
    channel, hard-edged shapes in random colours, fine noise and a light blur."""
    rnd = random.Random(seed)

    def channel(kind: str) -> Image.Image:
        base = Image.radial_gradient("L") if kind == "radial" else Image.linear_gradient("L")
        base = base.rotate(rnd.uniform(0, 360), resample=Image.Resampling.BILINEAR, fillcolor=rnd.randrange(256))
        return base.resize((width, height), Image.Resampling.BILINEAR)

    image = Image.merge("RGB", (channel("linear"), channel("radial"), channel("linear")))
    draw = ImageDraw.Draw(image)
    for _ in range(max(3, width * height // 600)):
        x, y = rnd.randrange(width), rnd.randrange(height)
        w, h = rnd.randrange(2, max(3, width // 2)), rnd.randrange(2, max(3, height // 2))
        colour = (rnd.randrange(256), rnd.randrange(256), rnd.randrange(256))
        shape = rnd.randrange(3)
        if shape == 0:
            draw.ellipse([x, y, x + w, y + h], fill=colour)
        elif shape == 1:
            draw.rectangle([x, y, x + w, y + h], fill=colour)
        else:
            draw.line([x, y, x + w, y + h], fill=colour, width=rnd.randrange(1, 4))
    noise = Image.frombytes("L", (width, height), rnd.randbytes(width * height)).point(lambda v: v // 16)
    image = ImageChops.add(image, Image.merge("RGB", (noise, noise, noise)), scale=1.0, offset=-8)
    return image.filter(ImageFilter.GaussianBlur(0.6))


def noise_image(width: int, height: int, seed: int = 0) -> Image.Image:
    """Uniform random noise: the hardest content for a DCT codec."""
    return Image.frombytes("RGB", (width, height), random.Random(seed).randbytes(width * height * 3))


def bmp_bytes(image: Image.Image, *, header_size: int = 40, top_down: bool = False) -> bytes:
    """Serialises a 24-bit BMP with the requested DIB header size (12, 40,
    108 or 124) and row order, independently of the code under test."""
    image = image.convert("RGB")
    width, height = image.size
    stride = (width * 3 + 3) // 4 * 4
    rows = []
    raw = image.tobytes()
    for y in range(height):
        row = bytearray()
        for x in range(width):
            r, g, b = raw[(y * width + x) * 3 : (y * width + x) * 3 + 3]
            row += bytes((b, g, r))
        row += bytes(stride - width * 3)
        rows.append(bytes(row))
    if not top_down:
        rows.reverse()
    pixels = b"".join(rows)
    if header_size == 12:
        assert not top_down, "BITMAPCOREHEADER cannot express top-down rows"
        dib = struct.pack("<IHHHH", 12, width, height, 1, 24)
    else:
        dib = struct.pack(
            "<IiiHHIIiiII", header_size, width, -height if top_down else height, 1, 24, 0, len(pixels), 2835, 2835, 0, 0
        )
        dib += bytes(header_size - len(dib))  # V4/V5 colour-space fields left zero
    offset = 14 + len(dib)
    return b"BM" + struct.pack("<IHHI", offset + len(pixels), 0, 0, offset) + dib + pixels


def segments(jpeg: bytes) -> list[tuple[int, bytes]]:
    """(marker, payload) for every marker segment from SOI up to and including
    the first SOS (whose payload is just the scan header)."""
    assert jpeg[:2] == b"\xff\xd8", "missing SOI"
    found = []
    pos = 2
    while pos + 4 <= len(jpeg):
        assert jpeg[pos] == 0xFF, f"no marker at {pos}"
        marker = jpeg[pos + 1]
        length = struct.unpack(">H", jpeg[pos + 2 : pos + 4])[0]
        found.append((marker, jpeg[pos + 4 : pos + 2 + length]))
        if marker == 0xDA:
            break
        pos += 2 + length
    return found


def find_segment(jpeg: bytes, marker: int) -> int:
    """Byte offset of the first segment with this marker (points at 0xFF)."""
    pos = 2
    while True:
        assert jpeg[pos] == 0xFF
        if jpeg[pos + 1] == marker:
            return pos
        pos += 2 + struct.unpack(">H", jpeg[pos + 2 : pos + 4])[0]


def frame_sampling(jpeg: bytes) -> list[tuple[int, int]]:
    """(H, V) sampling factors of each component in the frame header."""
    for marker, payload in segments(jpeg):
        if 0xC0 <= marker <= 0xC2:
            count = payload[5]
            return [(payload[7 + 3 * i] >> 4, payload[7 + 3 * i] & 15) for i in range(count)]
    raise AssertionError("no SOF segment")
