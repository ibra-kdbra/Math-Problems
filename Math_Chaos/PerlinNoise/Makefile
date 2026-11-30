# make          build the example
# make test     run the library tests and check the example against the golden image
# make clean    remove the binaries
CXX      ?= c++
CXXFLAGS ?= -O2 -Wall -Wextra -Wpedantic
override CXXFLAGS += -std=c++17

.PHONY: all test clean

all: example

example: example.cpp PerlinNoise.hpp
	$(CXX) $(CXXFLAGS) $< -o $@ $(LDFLAGS)

perlin_test: test.cpp PerlinNoise.hpp
	$(CXX) $(CXXFLAGS) $< -o $@ $(LDFLAGS)

test: perlin_test example
	./example 8 8 12345 test_f8o8_12345.bmp > /dev/null
	./perlin_test test_f8o8_12345.bmp
	rm -f test_f8o8_12345.bmp
	@if echo abc | ./example > /dev/null 2>&1; then echo "example accepted invalid input"; exit 1; fi
	@if ./example 8 > /dev/null 2>&1; then echo "example accepted incomplete arguments"; exit 1; fi
	@echo "example rejects invalid input: ok"

clean:
	rm -f example perlin_test test_f8o8_12345.bmp
