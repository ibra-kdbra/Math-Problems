#!/bin/bash
# Helper around the CMake build. Uses the default compiler (set CC/CXX to change it).
#   ./run.sh cmake            configure into build/
#   ./run.sh make [target]    build (all targets, or the given one)
#   ./run.sh test             run the unit tests
#   ./run.sh                  run LeaPHI
set -e
cd "$(dirname "$0")"

case "$1" in
    "cmake") echo "+>> running cmake..."
        cmake -S . -B build
        cp build/compile_commands.json . 2>/dev/null || true
        ;;
    "make") echo "+>> running make $2"
        cmake --build build --parallel 4 ${2:+--target "$2"}
        ;;
    "test") echo "+>> running tests..."
        ctest --test-dir build --output-on-failure
        ;;
    "") echo "+>> running LeaPHI..."
        ./build/LeaPHI
        ;;
    *) echo "usage: ./run.sh [cmake | make [target] | test]" >&2
        exit 1
        ;;
esac
