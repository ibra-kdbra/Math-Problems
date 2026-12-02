# Builds the Tinkerbell map viewer with the system's GLFW and OpenGL (Ubuntu: libglfw3-dev, pkg-config).
# The CMakeLists.txt one folder up builds it together with the other programs.
CXX ?= g++
CXXFLAGS ?= -std=c++17 -O2 -Wall -Wextra
GLFW_CFLAGS := $(shell pkg-config --cflags glfw3)
GLFW_LIBS := $(shell pkg-config --libs glfw3)

TinkerbellMap: tinkerbell-map.cpp tinkerbell.h ../common/options.h
	$(CXX) $(CXXFLAGS) $(GLFW_CFLAGS) -o $@ tinkerbell-map.cpp $(GLFW_LIBS) -lGL

.PHONY: clean
clean:
	rm -f TinkerbellMap
