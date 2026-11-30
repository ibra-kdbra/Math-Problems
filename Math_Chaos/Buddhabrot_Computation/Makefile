# Build:  make          (bin/buddhabrotter, optimised)
# Run:    make run      (renders images/chesnut.bmp from the shipped hints)
# Test:   make test
# Clean:  make clean
CXX      ?= g++
CXXFLAGS ?= -O2 -Wall -Wextra
override CXXFLAGS += -std=c++17 -pthread
LDFLAGS  ?=
override LDFLAGS += -pthread

BIN     := bin/buddhabrotter
TESTBIN := bin/buddhabrot_test
LIBOBJ  := bin/worker.o bin/worker_thread.o
HEADERS := params.h utils.h worker.h worker_thread.h bmp_writer.h

.PHONY: all run test clean

all: $(BIN)

bin:
	mkdir -p bin

bin/%.o: %.cpp $(HEADERS) | bin
	$(CXX) $(CXXFLAGS) -c $< -o $@

bin/buddhabrot_test.o: tests/buddhabrot_test.cpp $(HEADERS) | bin
	$(CXX) $(CXXFLAGS) -I. -c $< -o $@

$(BIN): bin/main.o $(LIBOBJ)
	$(CXX) $(CXXFLAGS) $^ -o $@ $(LDFLAGS)

$(TESTBIN): bin/buddhabrot_test.o $(LIBOBJ)
	$(CXX) $(CXXFLAGS) $^ -o $@ $(LDFLAGS)

run: $(BIN)
	./$(BIN)

test: $(TESTBIN)
	./$(TESTBIN)

clean:
	rm -rf bin
