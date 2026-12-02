# SPDX-License-Identifier: MIT
#
#   make            optimised bin/decoder and bin/encoder
#   make sanitize   bin/asan/{decoder,encoder,fuzz_codec} built with
#                   AddressSanitizer + UndefinedBehaviorSanitizer
#   make test       both of the above, then the test suite (Python 3, Pillow, pytest)
#   make demo       encode and decode a generated test pattern (Python 3, Pillow)
#   make clean
#
# Override the compiler or flags as usual: make CXX=clang++ CXXFLAGS=-O3

CXX      ?= g++
PYTHON   ?= python3
CXXFLAGS ?= -O2
STD      := -std=c++17
WARN     := -Wall -Wextra -Wpedantic -Wshadow
SANITIZE := -fsanitize=address,undefined -fno-sanitize-recover=all -fno-omit-frame-pointer

LIB := bmp dct file_io jpeg_decode jpeg_encode jpeg_tables
RELEASE_LIB := $(LIB:%=obj/release/%.o)
ASAN_LIB    := $(LIB:%=obj/asan/%.o)

.PHONY: all sanitize test demo clean

all: bin/decoder bin/encoder

sanitize: bin/asan/decoder bin/asan/encoder bin/asan/fuzz_codec

test: all sanitize
	$(PYTHON) -m pytest tests

# Round trip on a colourful Mandelbrot test pattern, written to bin/demo/.
demo: all
	@mkdir -p bin/demo
	$(PYTHON) -c "from PIL import Image; s = (320, 240); \
	m = Image.effect_mandelbrot(s, (-2.2, -1.2, 0.8, 1.2), 64); \
	Image.merge('RGB', (m, Image.linear_gradient('L').resize(s), Image.radial_gradient('L').resize(s))).save('bin/demo/pattern.bmp')"
	./bin/encoder bin/demo/pattern.bmp bin/demo/pattern.jpg --quality 75
	./bin/decoder bin/demo/pattern.jpg bin/demo/pattern-decoded.bmp

bin/%: obj/release/main_%.o $(RELEASE_LIB)
	@mkdir -p $(@D)
	$(CXX) $(CXXFLAGS) $(LDFLAGS) -o $@ $^

bin/asan/fuzz_codec: obj/asan/fuzz_codec.o $(ASAN_LIB)
	@mkdir -p $(@D)
	$(CXX) $(SANITIZE) -o $@ $^

bin/asan/%: obj/asan/main_%.o $(ASAN_LIB)
	@mkdir -p $(@D)
	$(CXX) $(SANITIZE) -o $@ $^

obj/release/%.o: src/%.cpp
	@mkdir -p $(@D)
	$(CXX) $(STD) $(WARN) $(CXXFLAGS) -MMD -MP -c -o $@ $<

obj/asan/%.o: src/%.cpp
	@mkdir -p $(@D)
	$(CXX) $(STD) $(WARN) -O1 -g $(SANITIZE) -MMD -MP -c -o $@ $<

obj/asan/fuzz_codec.o: tests/fuzz_codec.cpp
	@mkdir -p $(@D)
	$(CXX) $(STD) $(WARN) -O1 -g $(SANITIZE) -Isrc -MMD -MP -c -o $@ $<

clean:
	rm -rf bin obj

.SECONDARY:

-include $(wildcard obj/*/*.d)
