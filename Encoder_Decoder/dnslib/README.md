DNS Protocol Library
====================

Simple C++ library designed for encoding and decoding of DNS protocol packets. It doesn't provide
any functionality related to network (listening for packets, sending packets, etc.). Library is strictly
focused on handling of DNS protocol packets - mapping of raw (wire) data to C++ structures (classes)
and vice versa.

Current implementation covers:

* RFC 1035 - DOMAIN NAMES - IMPLEMENTATION AND SPECIFICATION
* RFC 2782 - A DNS RR for specifying the location of services (DNS SRV)
* RFC 2915 - The Naming Authority Pointer (NAPTR) DNS Resource Record
* RFC 3596 - DNS Extensions to Support IP Version 6

Names are text such as ``www.example.com``; a single trailing dot (``www.example.com.``) is accepted
and encodes the same way. Decoded names never end with a dot.

Tests
-----

``ctest --test-dir build`` runs two tests:

* ``unittests`` - encoding and decoding of each supported record type, header flags and RCODE, name
  compression, and wire-format messages captured with dnspython (A, CNAME/MX responses that end with a
  compression pointer, WKS, NXDOMAIN, SOA);
* ``fuzz_corpus`` - the fuzz target ``src/fuzz_decode.cpp`` over every file in ``fuzz/corpus/``:
  seed messages for each record type plus ``regress-*.bin`` inputs for bugs fixed so far.
  ``python3 fuzz/make_corpus.py`` regenerates them (needs ``pip install dnspython``).

The fuzz target decodes the input, prints and re-encodes it, and checks that the library decodes its
own output and re-encodes it to the same bytes. Malformed input may only be rejected with
``dns::Exception``.

Sanitizers (AddressSanitizer and UndefinedBehaviorSanitizer)::

    cmake -S src -B build-asan -DDNSLIB_SANITIZERS=ON
    cmake --build build-asan
    ctest --test-dir build-asan

Coverage-guided fuzzing with libFuzzer (needs clang; new inputs go to a scratch copy of the corpus)::

    cmake -S src -B build-fuzz -DCMAKE_CXX_COMPILER=clang++ -DDNSLIB_FUZZER=ON
    cmake --build build-fuzz
    cp -r fuzz/corpus /tmp/dnslib-corpus
    build-fuzz/fuzz_decode -max_len=512 -max_total_time=300 /tmp/dnslib-corpus

Memory check and lint::

    valgrind --leak-check=full build/unittests
    cppcheck --enable=warning src/*.cpp

The original author also tested the fake server against the *Codenomicon DNS suite*; that suite is
not part of this repository.

Getting started
---------------

Install cmake tool::

    sudo apt install cmake

Create build directory::

    mkdir build && cd build

Generate build artfacts::

    cmake ../src

Build binaries::

    make

Run unittests::

    ./unittests

or, from the project directory, ``ctest --test-dir build``.

Origin and licence
==================

This library is [mnezerka/dnslib](https://github.com/mnezerka/dnslib) by Michal Nezerka, distributed
under the University of Illinois/NCSA Open Source License. The licence text is in `LICENSE` and at the
top of every source file.
