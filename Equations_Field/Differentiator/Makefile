# Equation differentiator and article generator.
#
#   make                       release build (-O2) into build/release/
#   make BUILD=debug           debug build (-O0, ASan/UBSan, strict warnings) into build/debug/
#   make test                  build the tests with BUILD=debug and run them
#   make run ARGS="simple.math -D3"
#                              run the program in build/ (the files in assets/ are copied there)
#   make clean                 remove build/
#
# Every object file depends on its source and on the headers it includes (-MMD -MP), so editing any
# file rebuilds exactly the objects that use it. Objects live in build/<BUILD>/obj/, never in the source tree.

CXX ?= g++
BUILD ?= release

ifeq ($(filter $(BUILD),release debug),)
$(error BUILD must be release or debug, not '$(BUILD)')
endif

BLD_FOLDER = build
OUT_DIR = $(BLD_FOLDER)/$(BUILD)
OBJ_DIR = $(OUT_DIR)/obj
ASSET_FOLDER = assets

PROGRAM = $(OUT_DIR)/differentiator

COMMON_FLAGS = -I./ -std=c++2a -Wall -Wextra -MMD -MP

RELEASE_FLAGS = -O2 -DNDEBUG

DEBUG_FLAGS = -D _DEBUG -ggdb3 -O0 -Weffc++\
-Waggressive-loop-optimizations -Wc++14-compat -Wmissing-declarations\
-Wcast-align -Wchar-subscripts -Wconditionally-supported\
-Wconversion -Wctor-dtor-privacy -Wempty-body -Wfloat-equal -Wformat-nonliteral\
-Wformat-security -Wformat-signedness -Wformat=2 -Winline -Wlogical-op\
-Wnon-virtual-dtor -Wopenmp-simd -Woverloaded-virtual -Wpacked -Wpointer-arith\
-Winit-self -Wredundant-decls -Wshadow -Wsign-conversion -Wsign-promo\
-Wstrict-null-sentinel -Wstrict-overflow=2 -Wsuggest-attribute=noreturn\
-Wsuggest-final-methods -Wsuggest-final-types -Wsuggest-override -Wswitch-default\
-Wswitch-enum -Wsync-nand -Wundef -Wunreachable-code -Wunused -Wuseless-cast\
-Wvariadic-macros -Wno-literal-suffix -Wno-missing-field-initializers\
-Wno-narrowing -Wno-old-style-cast -Wno-varargs -Wstack-protector\
-fcheck-new\
-fsized-deallocation -fstack-protector -fstrict-overflow -flto-odr-type-merging\
-fno-omit-frame-pointer -fPIE -fsanitize=address,bool,${strip \
}bounds,enum,float-cast-overflow,float-divide-by-zero,${strip \
}integer-divide-by-zero,leak,nonnull-attribute,null,object-size,return,${strip \
}returns-nonnull-attribute,shift,signed-integer-overflow,undefined,${strip \
}unreachable,vla-bound,vptr\
-pie -Wlarger-than=65536 -Wstack-usage=8192

ifeq ($(BUILD),debug)
CXXFLAGS += $(COMMON_FLAGS) $(DEBUG_FLAGS)
else
CXXFLAGS += $(COMMON_FLAGS) $(RELEASE_FLAGS)
endif

LIB_SOURCES = lib/util/argparser.cpp lib/util/dbg/logger.cpp lib/util/dbg/debug.cpp\
	lib/alloc_tracker/alloc_tracker.cpp lib/file_helper.cpp lib/bin_tree.cpp lib/grammar.cpp lib/util/util.cpp
# The article generator is shared by the program and the tests
ARTICLE_SOURCES = src/utils/artigen.cpp
MAIN_SOURCES = src/main.cpp src/utils/main_utils.cpp
TEST_SOURCES = $(wildcard test/*_test.cpp)

LIB_OBJECTS = $(LIB_SOURCES:%.cpp=$(OBJ_DIR)/%.o) $(ARTICLE_SOURCES:%.cpp=$(OBJ_DIR)/%.o)
MAIN_OBJECTS = $(MAIN_SOURCES:%.cpp=$(OBJ_DIR)/%.o)
TEST_OBJECTS = $(TEST_SOURCES:%.cpp=$(OBJ_DIR)/%.o)
TEST_PROGRAMS = $(TEST_SOURCES:test/%.cpp=$(OUT_DIR)/%)

.PHONY: all asset run test run-tests clean rmbld rm install-deps

all: asset $(PROGRAM)

$(PROGRAM): $(MAIN_OBJECTS) $(LIB_OBJECTS)
	@mkdir -p $(@D)
	$(CXX) $^ $(CXXFLAGS) -o $@

$(OBJ_DIR)/%.o: %.cpp
	@mkdir -p $(@D)
	$(CXX) $(CXXFLAGS) -c $< -o $@

$(OUT_DIR)/%_test: $(OBJ_DIR)/test/%_test.o $(LIB_OBJECTS)
	@mkdir -p $(@D)
	$(CXX) $^ $(CXXFLAGS) -o $@

asset:
	@mkdir -p $(BLD_FOLDER)
	cp -r $(ASSET_FOLDER)/. $(BLD_FOLDER)

run: all
	cd $(BLD_FOLDER) && exec ./$(BUILD)/differentiator $(ARGS)

# The tests always run with the sanitizers of the debug build
test:
	$(MAKE) BUILD=debug run-tests

run-tests: $(TEST_PROGRAMS)
	@set -e; for t in $(TEST_PROGRAMS); do echo "== $$t"; ./$$t; done

clean:
	rm -rf $(BLD_FOLDER)

# Kept for compatibility: both remove the build folder only
rmbld: clean
rm: clean

# System packages needed to render the outputs: graphviz for the tree pictures in the log,
# TeX Live with pgfplots to compile the generated article
install-deps:
	sudo apt-get install -y graphviz texlive-latex-base texlive-latex-extra texlive-pictures

-include $(LIB_OBJECTS:.o=.d) $(MAIN_OBJECTS:.o=.d) $(TEST_OBJECTS:.o=.d)
