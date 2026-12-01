# Perlin noise: header-only library, image example and tests.
#   make            build ./example
#   make test       build ./perlin_test, render the reference image and check everything
#   make bench      build and run ./bench (nanoseconds per sample)
#   make sanitize   the same tests built with AddressSanitizer and UndefinedBehaviorSanitizer
#   make clean

CXX      ?= c++
CXXFLAGS ?= -O2
# -ffp-contract=off: no fused multiply-adds, so results are bit-identical across CPUs (the tests
# compare an image hash).
FLAGS     = $(CXXFLAGS) -std=c++17 -Wall -Wextra -Wpedantic -Wshadow -Wconversion -ffp-contract=off

HEADERS  := perlin_noise.hpp PerlinNoise.hpp noise_image.hpp
TEST_BMP := test_f8o8_12345.bmp

.PHONY: all test bench sanitize clean

all: example

example: example.cpp $(HEADERS)
	$(CXX) $(FLAGS) -o $@ example.cpp

perlin_test: test.cpp $(HEADERS)
	$(CXX) $(FLAGS) -o $@ test.cpp

test: example perlin_test
	./example 8 8 12345 $(TEST_BMP) > /dev/null
	./perlin_test $(TEST_BMP)
	@rm -f $(TEST_BMP)

bench: perlin_bench
	./perlin_bench

perlin_bench: bench.cpp perlin_noise.hpp
	$(CXX) $(FLAGS) -o $@ bench.cpp

sanitize: clean
	$(MAKE) test CXXFLAGS="-O1 -g -fsanitize=address,undefined -fno-sanitize-recover=all"
	$(MAKE) clean

clean:
	rm -f example perlin_test perlin_bench $(TEST_BMP)
