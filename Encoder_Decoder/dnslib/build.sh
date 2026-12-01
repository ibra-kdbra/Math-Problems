#!/bin/sh
# Configure and build dnslib with CMake; a thin wrapper around
#   cmake -S src -B <dir> && cmake --build <dir> && ctest --test-dir <dir>
# Run `./build.sh --help` for the options.
set -eu

usage() {
    cat <<'USAGE'
usage: build.sh [options] [-- extra cmake arguments]

  -d DIR        build directory (default: build, or build-asan / build-fuzz with those options)
  -j N          parallel jobs (default: the number of processors)
  -t            run the test suite (ctest) after building
  -c            remove the build directory first
  --asan        build with AddressSanitizer and UndefinedBehaviorSanitizer
  --fuzz        build the libFuzzer target fuzz_decode (needs clang++; implies --asan)
  --release     optimised build without debug information (default: RelWithDebInfo)
  --debug       unoptimised build with debug information
  -h, --help    show this text

The binaries (fakesrv, dnsq, dnsdump, dnsbench, unit_tests, and the alternative names unittests,
fakecli, fuzz_replay) end up in the build directory.
USAGE
}

root=$(cd "$(dirname "$0")" && pwd)
dir=
jobs=
run_tests=0
clean=0
asan=0
fuzz=0
type=

while [ $# -gt 0 ]; do
    case $1 in
    -d) [ $# -ge 2 ] || { echo "build.sh: -d needs a directory" >&2; exit 2; }; dir=$2; shift 2 ;;
    -j) [ $# -ge 2 ] || { echo "build.sh: -j needs a number" >&2; exit 2; }; jobs=$2; shift 2 ;;
    -j[0-9]*) jobs=${1#-j}; shift ;;
    -t) run_tests=1; shift ;;
    -c) clean=1; shift ;;
    --asan) asan=1; shift ;;
    --fuzz) fuzz=1; asan=1; shift ;;
    --release) type=Release; shift ;;
    --debug) type=Debug; shift ;;
    -h | --help) usage; exit 0 ;;
    --) shift; break ;;
    *) echo "build.sh: unknown option $1" >&2; usage >&2; exit 2 ;;
    esac
done

if [ -z "$dir" ]; then
    if [ "$fuzz" = 1 ]; then dir=build-fuzz
    elif [ "$asan" = 1 ]; then dir=build-asan
    else dir=build
    fi
fi
case $dir in /*) ;; *) dir=$root/$dir ;; esac

if [ -z "$jobs" ]; then
    jobs=$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 2)
fi
case $jobs in '' | *[!0-9]*) echo "build.sh: -j needs a number, not '$jobs'" >&2; exit 2 ;; esac

if [ "$clean" = 1 ]; then
    rm -rf "$dir"
fi

set -- "$@" -DDNSLIB_SANITIZERS="$( [ "$asan" = 1 ] && echo ON || echo OFF )"
if [ "$fuzz" = 1 ]; then
    set -- "$@" -DDNSLIB_FUZZER=ON -DCMAKE_CXX_COMPILER=clang++
fi
if [ -n "$type" ]; then
    set -- "$@" -DCMAKE_BUILD_TYPE="$type"
fi

cmake -S "$root/src" -B "$dir" "$@"
cmake --build "$dir" -j "$jobs"

if [ "$run_tests" = 1 ]; then
    ctest --test-dir "$dir" --output-on-failure -j "$jobs"
fi
echo "built in $dir"
