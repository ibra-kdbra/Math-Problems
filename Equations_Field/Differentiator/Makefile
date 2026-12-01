# Differentiator
#
#   make                  release build (-O2): build/release/differentiator
#   make BUILD=debug      -O0 with AddressSanitizer and UBSan: build/debug/differentiator
#   make test             unit tests under ASan/UBSan, command-line check, agreement with SymPy, article compilation
#   make run ARGS="..."   copy assets/ into build/ and run the release build there
#   make fuzz             libFuzzer on the parser and everything behind it (clang++; FUZZ_TIME=60 seconds)
#   make lint             cppcheck, and a clang++ build with the same warnings
#   make install-deps     install graphviz and the TeX Live packages with apt
#   make clean            remove build/
#
# JOBS=n sets the number of parallel compile jobs (default: the number of processors).
# SKIP_SYMPY=1 leaves out the SymPy comparison (it creates build/venv and installs SymPy with pip).

BUILD    ?= release
CXX      ?= g++
PYTHON   ?= python3
ARGS     ?= simple.math
JOBS     ?= $(shell nproc 2>/dev/null || echo 2)

MAKEFLAGS += -j$(JOBS)

WARNINGS := -Wall -Wextra -Wpedantic -Wshadow -Wnon-virtual-dtor -Wold-style-cast -Wcast-align \
            -Wunused -Woverloaded-virtual -Wdouble-promotion -Wformat=2
BASE     := -std=c++20 -pthread $(WARNINGS) -MMD -MP
SANITIZE := -fsanitize=address,undefined -fno-omit-frame-pointer -fno-sanitize-recover=all

ifeq ($(BUILD),debug)
  MODE_FLAGS := -O0 -g $(SANITIZE)
  MODE_LINK  := $(SANITIZE)
else ifeq ($(BUILD),release)
  MODE_FLAGS := -O2
  MODE_LINK  :=
else
  $(error BUILD must be release or debug)
endif

SOURCES  := $(wildcard src/*.cpp)
LIBRARY  := $(filter-out src/main.cpp,$(SOURCES))
TESTS    := $(patsubst test/%.cpp,%,$(wildcard test/*_test.cpp))

OUT      := build/$(BUILD)
OBJECTS  := $(patsubst src/%.cpp,$(OUT)/obj/%.o,$(SOURCES))
PROGRAM  := $(OUT)/differentiator

# The tests always use sanitized objects of their own.
TEST_OUT     := build/test
TEST_FLAGS   := $(BASE) -O1 -g $(SANITIZE) -Isrc
TEST_LIBRARY := $(patsubst src/%.cpp,$(TEST_OUT)/obj/%.o,$(LIBRARY))
TEST_BINS    := $(addprefix $(TEST_OUT)/,$(TESTS))
DEBUG_PROGRAM := build/debug/differentiator

.PHONY: all run test unit-tests cli-check sympy-check article-check fuzz lint install-deps clean FORCE

all: $(PROGRAM)

$(PROGRAM): $(OBJECTS)
	$(CXX) -pthread $(MODE_LINK) $^ -o $@

$(OUT)/obj/%.o: src/%.cpp | $(OUT)/obj
	$(CXX) $(BASE) $(MODE_FLAGS) -c $< -o $@

$(OUT)/obj $(TEST_OUT)/obj:
	mkdir -p $@

run: $(PROGRAM)
	cp assets/*.math build/
	cd build && ./$(BUILD)/differentiator $(ARGS)

# ---------------------------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------------------------

test: unit-tests cli-check sympy-check article-check

unit-tests: $(TEST_BINS)
	@set -e; for t in $(TEST_BINS); do echo "== $$t"; ./$$t; done

$(TEST_OUT)/%_test: $(TEST_OUT)/obj/%_test.o $(TEST_LIBRARY)
	$(CXX) -pthread $(SANITIZE) $^ -o $@

$(TEST_OUT)/obj/%.o: src/%.cpp | $(TEST_OUT)/obj
	$(CXX) $(TEST_FLAGS) -c $< -o $@

$(TEST_OUT)/obj/%_test.o: test/%_test.cpp | $(TEST_OUT)/obj
	$(CXX) $(TEST_FLAGS) -c $< -o $@

ifneq ($(BUILD),debug)
$(DEBUG_PROGRAM): FORCE
	$(MAKE) --no-print-directory BUILD=debug
endif

FORCE:

build/venv/ready: test/requirements.txt
	$(PYTHON) -m venv build/venv
	build/venv/bin/pip install --quiet --disable-pip-version-check -r test/requirements.txt
	touch $@

ifeq ($(SKIP_SYMPY),1)
sympy-check:
	@echo "SymPy comparison skipped (SKIP_SYMPY=1)"
else
sympy-check: $(DEBUG_PROGRAM) build/venv/ready
	build/venv/bin/python test/sympy_check.py $(DEBUG_PROGRAM)
endif

# The program end to end: options, outputs, exit statuses (test/cli_check.sh).
cli-check: $(DEBUG_PROGRAM)
	bash test/cli_check.sh $(DEBUG_PROGRAM) assets

# Compiles one article with pdflatex when it is installed.
article-check: $(DEBUG_PROGRAM)
	@if command -v pdflatex >/dev/null 2>&1; then \
	    rm -rf $(TEST_OUT)/article && \
	    ./$(DEBUG_PROGRAM) assets/trig.math -D3 -S4 -P1 -o $(TEST_OUT)/article >/dev/null && \
	    test -s $(TEST_OUT)/article/main.pdf && echo "article-check: $(TEST_OUT)/article/main.pdf compiled"; \
	else echo "article-check: pdflatex is not installed, compilation not checked"; fi

# libFuzzer on the parser, the calculus, the log and the article. Needs clang++ with libFuzzer.
FUZZ_TIME ?= 60
fuzz: $(SOURCES) test/fuzz_parser.cpp test/fuzz_common.hpp
	mkdir -p build/fuzz/corpus
	clang++ -std=c++20 -pthread -O1 -g -fsanitize=fuzzer,address,undefined -fno-sanitize-recover=all -Isrc -Itest \
	    $(LIBRARY) test/fuzz_parser.cpp -o build/fuzz/fuzz_parser
	build/fuzz/fuzz_parser build/fuzz/corpus -max_total_time=$(FUZZ_TIME) -max_len=400 -timeout=20

lint:
	cppcheck --enable=warning,performance,portability --inline-suppr --std=c++20 --error-exitcode=1 -q src test
	for f in $(SOURCES) test/*.cpp; do clang++ $(filter-out -MMD -MP,$(BASE)) -fsyntax-only -Isrc -Itest $$f || exit 1; done

install-deps:
	sudo apt-get install -y graphviz texlive-latex-base texlive-latex-recommended texlive-pictures

clean:
	rm -rf build

-include $(wildcard build/*/obj/*.d)
