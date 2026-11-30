# SPDX-License-Identifier: MIT
"""Fixtures giving the test modules the paths of the built programs.

`make test` builds everything first; when running pytest by hand, run
`make && make sanitize` beforehand."""

from __future__ import annotations

import pathlib

import pytest

from support import RELEASE, SANITIZED


def _require(path: pathlib.Path, build_command: str) -> pathlib.Path:
    if not path.exists():
        pytest.fail(f"{path} not found - run `{build_command}` in {path.parent.parent} first", pytrace=False)
    return path


@pytest.fixture(scope="session")
def decoder() -> pathlib.Path:
    return _require(RELEASE / "decoder", "make")


@pytest.fixture(scope="session")
def encoder() -> pathlib.Path:
    return _require(RELEASE / "encoder", "make")


@pytest.fixture(scope="session")
def asan_decoder() -> pathlib.Path:
    return _require(SANITIZED / "decoder", "make sanitize")


@pytest.fixture(scope="session")
def asan_encoder() -> pathlib.Path:
    return _require(SANITIZED / "encoder", "make sanitize")


@pytest.fixture(scope="session")
def fuzzer() -> pathlib.Path:
    return _require(SANITIZED / "fuzz_codec", "make sanitize")
