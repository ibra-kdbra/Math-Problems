UNAME := $(shell uname)

lorenz:	*.cpp *.h *.hpp
ifeq ($(UNAME), Darwin)
	clang++ -std=c++17 -O3 -Wall -Wextra -o lorenz *.cpp -framework OpenGL -framework GLUT
endif
ifeq ($(UNAME), Linux)
	g++ -std=c++17 -O3 -Wall -Wextra -o lorenz *.cpp -lGL -lGLU -lglut
endif

clean:
	rm -rf lorenz solver_test

# Numerical tests for the right-hand side and the integrators (no OpenGL needed).
test: test/solver_test.cpp solver.cpp solver.h vector.cpp vector.hpp
	g++ -std=c++17 -O2 -Wall -Wextra -o solver_test test/solver_test.cpp solver.cpp vector.cpp
	./solver_test

.PHONY: clean test
