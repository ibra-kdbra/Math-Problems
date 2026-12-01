# Lorenz attractor: OpenGL/GLUT viewer and numerical tests.
#   make            build ./lorenz
#   make test       build and run the integrator tests (no display needed)
#   make sanitize   the tests built with AddressSanitizer and UndefinedBehaviorSanitizer
#   make clean
# Linux: sudo apt-get install g++ make freeglut3-dev libglu1-mesa-dev
# macOS: the Xcode command line tools (OpenGL and GLUT frameworks)

CXX      ?= c++
CXXFLAGS ?= -O2
FLAGS     = $(CXXFLAGS) -std=c++17 -Wall -Wextra -Wpedantic -Wshadow -Wconversion

ifeq ($(shell uname -s),Darwin)
GL_LIBS := -framework GLUT -framework OpenGL
else
GL_LIBS := -lglut -lGL
endif

.PHONY: all test sanitize clean

all: lorenz

lorenz: viewer.cpp lorenz.cpp lorenz.hpp
	$(CXX) $(FLAGS) -o $@ viewer.cpp lorenz.cpp $(LDFLAGS) $(GL_LIBS)

tests/lorenz_test: tests/lorenz_test.cpp lorenz.cpp lorenz.hpp
	$(CXX) $(FLAGS) -o $@ tests/lorenz_test.cpp lorenz.cpp $(LDFLAGS)

test: tests/lorenz_test
	./tests/lorenz_test

sanitize:
	rm -f tests/lorenz_test
	$(MAKE) test CXXFLAGS="-O1 -g -fsanitize=address,undefined -fno-sanitize-recover=all"
	rm -f tests/lorenz_test

clean:
	rm -f lorenz tests/lorenz_test *.ppm
