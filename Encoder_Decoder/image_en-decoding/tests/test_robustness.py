# SPDX-License-Identifier: MIT
"""Malformed, truncated and hostile input (issue #226). These tests use the
AddressSanitizer + UndefinedBehaviorSanitizer build (bin/asan): every bad
file must be rejected with exit status 1 and a message, and no sanitizer
may report anything."""

from __future__ import annotations

import pathlib
import struct

import pytest

from support import (
    SANITIZER_MARKERS,
    assert_clean_failure,
    assert_success,
    bmp_bytes,
    find_segment,
    run,
    synthetic_image,
)

# Small images (a few hundred bytes to 2 kB) covering the decoder's code paths.
SEEDS = {
    "baseline-420-restarts": ("RGB", {"quality": 80, "restart_marker_blocks": 2}),
    "baseline-444-optimized": ("RGB", {"quality": 60, "subsampling": "4:4:4", "optimize": True}),
    "baseline-422": ("RGB", {"quality": 90, "subsampling": "4:2:2"}),
    "progressive-420": ("RGB", {"quality": 80, "progressive": True}),
    "progressive-444-restarts": (
        "RGB",
        {"quality": 85, "progressive": True, "subsampling": "4:4:4", "restart_marker_blocks": 1},
    ),
    "grey-baseline": ("L", {"quality": 75}),
    "grey-progressive": ("L", {"quality": 75, "progressive": True}),
}


@pytest.fixture(scope="module")
def seeds(tmp_path_factory) -> dict[str, pathlib.Path]:
    directory = tmp_path_factory.mktemp("seeds")
    paths = {}
    for index, (name, (mode, options)) in enumerate(SEEDS.items()):
        paths[name] = directory / f"{name}.jpg"
        synthetic_image(40, 28, seed=100 + index).convert(mode).save(paths[name], **options)
    return paths


# --- truncation ----------------------------------------------------------------


@pytest.mark.parametrize("name", list(SEEDS))
def test_truncated_files_exit_nonzero(asan_decoder, seeds, tmp_path, name):
    # The fuzzer below checks every prefix in-process; here a sample of cut
    # points goes through the command-line program, including the
    # interesting ones: inside the headers, inside the scan data, between
    # progressive scans and right before EOI.
    data = seeds[name].read_bytes()
    cuts = set(range(0, len(data), max(1, len(data) // 25))) | {1, 2, 3, len(data) - 1}
    # Right in front of every marker: before each segment and scan, each
    # restart marker and the final EOI.
    cuts |= {i for i in range(2, len(data) - 1) if data[i] == 0xFF and data[i + 1] not in (0x00, 0xFF)}
    out = tmp_path / "out.bmp"
    for cut in sorted(cuts):
        truncated = tmp_path / "cut.jpg"
        truncated.write_bytes(data[:cut])
        result = run(asan_decoder, truncated, out)
        assert_clean_failure(result)
        assert "JPEG" in result.stderr, (cut, result.stderr)
        assert not out.exists()


# --- structural corruption -------------------------------------------------------


def _segment_bounds(data: bytes, marker: int) -> tuple[int, int]:
    start = find_segment(data, marker)
    return start, start + 2 + struct.unpack(">H", data[start + 2 : start + 4])[0]


def _replace_segment(data: bytes, marker: int, payload: bytes) -> bytes:
    start, end = _segment_bounds(data, marker)
    return data[:start] + bytes((0xFF, marker)) + struct.pack(">H", len(payload) + 2) + payload + data[end:]


def _without(marker: int):
    """Drops every header segment with this marker (those before the first SOS)."""

    def edit(data: bytes) -> bytes:
        kept = bytearray(data[:2])
        pos = 2
        while data[pos + 1] != 0xDA:
            end = pos + 2 + struct.unpack(">H", data[pos + 2 : pos + 4])[0]
            if data[pos + 1] != marker:
                kept += data[pos:end]
            pos = end
        return bytes(kept + data[pos:])

    return edit


def _segment_payload(data: bytes, marker: int) -> bytearray:
    start, end = _segment_bounds(data, marker)
    return bytearray(data[start + 4 : end])


def _edit_payload(marker: int, index: int, value: int):
    def edit(data: bytes) -> bytes:
        payload = _segment_payload(data, marker)
        payload[index] = value
        return _replace_segment(data, marker, bytes(payload))

    return edit


def _insert_before(marker: int, extra: bytes):
    def edit(data: bytes) -> bytes:
        at = find_segment(data, marker)
        return data[:at] + extra + data[at:]

    return edit


def _entropy_start(data: bytes) -> int:
    return _segment_bounds(data, 0xDA)[1]


def _wrong_restart_marker(data: bytes) -> bytes:
    at = data.index(b"\xff\xd0", _entropy_start(data))
    return data[:at] + b"\xff\xd3" + data[at + 2 :]


def _drop_restart_marker(data: bytes) -> bytes:
    at = data.index(b"\xff\xd0", _entropy_start(data))
    return data[:at] + data[at + 2 :]


def _invalid_huffman_code(data: bytes) -> bytes:
    at = _entropy_start(data)
    return data[:at] + b"\xff\x00" * 4 + data[at + 8 :]


def _half_scan_then_eoi(data: bytes) -> bytes:
    at = _entropy_start(data)
    return data[: at + (len(data) - at) // 2] + b"\xff\xd9"


def _marker_inside_scan(data: bytes) -> bytes:
    at = _entropy_start(data) + 40
    return data[:at] + b"\xff\xd9" + data[at:]


def _size(width: int, height: int):
    def edit(data: bytes) -> bytes:
        payload = _segment_payload(data, 0xC0)
        payload[1:5] = struct.pack(">HH", height, width)
        return _replace_segment(data, 0xC0, bytes(payload))

    return edit


def _sos_component(index: int, component_id: int):
    return _edit_payload(0xDA, 1 + 2 * index, component_id)


BASE = "baseline-420-restarts"
PLAIN = "baseline-422"  # no restart markers: scan damage is reported as such
CORRUPTIONS = [
    # (id, seed, edit, expected fragment of the message)
    ("empty", BASE, lambda d: b"", "missing SOI"),
    ("png-signature", BASE, lambda d: b"\x89PNG\r\n\x1a\n" + d, "missing SOI"),
    ("soi-only", BASE, lambda d: d[:2], "before the EOI"),
    ("soi-eoi", BASE, lambda d: b"\xff\xd8\xff\xd9", "no frame header"),
    ("second-soi", BASE, _insert_before(0xDB, b"\xff\xd8"), "second SOI"),
    ("dqt-index", BASE, _edit_payload(0xDB, 0, 0x05), "quantization table index"),
    ("dqt-precision", BASE, _edit_payload(0xDB, 0, 0x20), "precision"),
    ("dqt-short", BASE, lambda d: _replace_segment(d, 0xDB, _segment_payload(d, 0xDB)[:40]), "DQT segment is too short"),
    ("dht-oversubscribed", BASE, lambda d: _replace_segment(d, 0xC4, bytes([0x00, 2] + [0] * 15 + [0, 1])), "too many codes"),
    ("dht-257-symbols", BASE, lambda d: _replace_segment(d, 0xC4, bytes([0x00] + [17] * 16) + bytes(272)), "more than 256"),
    ("dht-class", BASE, _edit_payload(0xC4, 0, 0x20), "Huffman table class"),
    ("sof-zero-width", BASE, _size(0, 28), "width is zero"),
    ("sof-too-large", BASE, _size(65535, 65535), "image too large"),
    ("sof-sampling-0", BASE, _edit_payload(0xC0, 7, 0x02), "sampling factor"),
    ("sof-sampling-5", BASE, _edit_payload(0xC0, 7, 0x52), "sampling factor"),
    ("sof-two-components", BASE, _edit_payload(0xC0, 5, 2), "2 colour components"),
    ("sof-duplicate-id", BASE, _edit_payload(0xC0, 9, 1), "share the identifier"),
    ("sof-quant-index", BASE, _edit_payload(0xC0, 8, 7), "quantization table index"),
    ("two-frames", BASE, lambda d: _insert_before(0xDA, bytes(d[slice(*_segment_bounds(d, 0xC0))]))(d), "more than one frame"),
    ("sos-before-sof", BASE, _without(0xC0), "before the frame header"),
    ("sos-unknown-component", BASE, _sos_component(1, 9), "unknown component"),
    ("sos-repeated-component", BASE, _sos_component(1, 1), "appears twice"),
    ("sos-table-index", BASE, _edit_payload(0xDA, 2, 0x44), "Huffman table index"),
    ("sos-spectral", BASE, _edit_payload(0xDA, 8, 62), "sequential scan"),
    ("sos-length", BASE, _edit_payload(0xDA, 0, 2), "malformed scan header"),
    ("no-huffman-tables", BASE, _without(0xC4), "undefined DC Huffman table"),
    ("no-quantisation-tables", BASE, _without(0xDB), "is not defined"),
    ("segment-past-eof", BASE, lambda d: d[:4] + b"\xff\xff" + d[6:], "runs past the end"),
    ("segment-length-1", BASE, lambda d: d[:4] + b"\x00\x01" + d[6:], "less than 2"),
    ("invalid-marker", BASE, _insert_before(0xDB, b"\xff\x02"), "invalid marker"),
    ("stuffing-outside-scan", BASE, _insert_before(0xDB, b"\xff\x00"), "outside entropy-coded data"),
    ("garbage-between-segments", BASE, _insert_before(0xDB, b"\x12"), "expected a marker"),
    ("dri-length", BASE, lambda d: _replace_segment(d, 0xDD, b"\x00\x02\x00"), "DRI segment"),
    ("wrong-restart-marker", BASE, _wrong_restart_marker, "expected restart marker RST0"),
    ("missing-restart-marker", BASE, _drop_restart_marker, "corrupt JPEG"),
    ("invalid-huffman-code", PLAIN, _invalid_huffman_code, "invalid Huffman code"),
    ("scan-cut-short", PLAIN, _half_scan_then_eoi, "ends too early"),
    ("marker-inside-scan", PLAIN, _marker_inside_scan, "ends too early"),
    ("progressive-ah-al", "progressive-420", _edit_payload(0xDA, 9, 0x30), "successive approximation"),
    ("progressive-dc-with-ac", "progressive-420", _edit_payload(0xDA, 8, 5), "mixes DC and AC"),
]


@pytest.mark.parametrize("seed, edit, message", [pytest.param(*c[1:], id=c[0]) for c in CORRUPTIONS])
def test_corrupt_files_are_rejected(asan_decoder, seeds, tmp_path, seed, edit, message):
    bad = tmp_path / "bad.jpg"
    bad.write_bytes(edit(seeds[seed].read_bytes()))
    out = tmp_path / "out.bmp"
    assert_clean_failure(run(asan_decoder, bad, out), message)
    assert not out.exists()


# --- sanitizer builds agree with the release build ----------------------------------


def test_sanitized_decoder_matches_release(decoder, asan_decoder, seeds, tmp_path):
    # Every seed covers a different code path (baseline, progressive,
    # 4:2:0 / 4:2:2 / 4:4:4, greyscale, restarts, optimised tables). The
    # instrumented build must decode them without a report and produce
    # exactly the same pixels as the optimised build.
    for name, jpeg in seeds.items():
        release_out, asan_out = tmp_path / f"{name}.bmp", tmp_path / f"{name}.asan.bmp"
        assert_success(run(decoder, jpeg, release_out))
        assert_success(run(asan_decoder, jpeg, asan_out))
        assert release_out.read_bytes() == asan_out.read_bytes(), name


@pytest.mark.parametrize("sampling", ["4:2:0", "4:4:4", "4:1:1"])
def test_sanitized_encoder_matches_release(encoder, asan_encoder, tmp_path, sampling):
    bmp = tmp_path / "in.bmp"
    synthetic_image(45, 31, seed=13).save(bmp)
    a, b = tmp_path / "release.jpg", tmp_path / "asan.jpg"
    assert_success(run(encoder, bmp, a, "--sampling", sampling, "-q", "70"))
    assert_success(run(asan_encoder, bmp, b, "--sampling", sampling, "-q", "70"))
    assert a.read_bytes() == b.read_bytes()


# --- mutation fuzzing ----------------------------------------------------------------


def test_fuzz_decoder(fuzzer, seeds):
    # 20 000 mutated JPEGs plus every truncated prefix of every seed,
    # decoded in-process by the ASan/UBSan build. Deterministic (--seed).
    result = run(fuzzer, "--iterations", "20000", "--seed", "1", *seeds.values(), timeout=600)
    assert not any(m in result.stderr for m in SANITIZER_MARKERS), result.stderr
    assert result.returncode == 0, result.stderr
    assert "rejected cleanly" in result.stdout
    print(result.stdout)


def test_fuzz_bmp_reader_and_encoder(fuzzer, tmp_path):
    # Mutated BMPs: whatever read_bmp accepts must encode, and the encoder's
    # output must decode again.
    paths = []
    for size, kwargs in (((13, 7), {}), ((8, 8), {"header_size": 124, "top_down": True})):
        path = tmp_path / f"seed{len(paths)}.bmp"
        path.write_bytes(bmp_bytes(synthetic_image(*size, seed=14), **kwargs))
        paths.append(path)
    result = run(fuzzer, "--iterations", "5000", "--seed", "2", *paths, timeout=600)
    assert not any(m in result.stderr for m in SANITIZER_MARKERS), result.stderr
    assert result.returncode == 0, result.stderr
    print(result.stdout)
