# The standalone algorithm programs and their sample-I/O tests.
#
# Built from the top-level CMakeLists.txt (option NUMBER_THEORY_ALGORITHMS, on by default) or on its
# own, without Qt:
#   cmake -S algorithms -B build-algorithms && cmake --build build-algorithms
#   ctest --test-dir build-algorithms --output-on-failure
#
# Every program reads standard input and writes standard output. Each test feeds
# tests/<program>.<case>.in to the program and compares the output with tests/<program>.<case>.expected.
cmake_minimum_required(VERSION 3.16)

if(CMAKE_SOURCE_DIR STREQUAL CMAKE_CURRENT_SOURCE_DIR)
  project(NumberTheoryAlgorithms LANGUAGES CXX)
  set(CMAKE_CXX_STANDARD 17)
  set(CMAKE_CXX_STANDARD_REQUIRED ON)
  enable_testing()
endif()

option(NUMBER_THEORY_SANITIZE "Build the algorithm programs with AddressSanitizer and UBSan" ON)

set(sanitizer_flags "")
if(NUMBER_THEORY_SANITIZE AND NOT MSVC)
  include(CheckCXXSourceCompiles)
  set(CMAKE_REQUIRED_FLAGS "-fsanitize=address,undefined")
  set(CMAKE_REQUIRED_LINK_OPTIONS "-fsanitize=address,undefined")
  check_cxx_source_compiles("int main() { return 0; }" NUMBER_THEORY_HAVE_SANITIZERS)
  unset(CMAKE_REQUIRED_FLAGS)
  unset(CMAKE_REQUIRED_LINK_OPTIONS)
  if(NUMBER_THEORY_HAVE_SANITIZERS)
    # UBSan findings abort the program, so a test fails instead of only printing a warning.
    set(sanitizer_flags -fsanitize=address,undefined -fno-sanitize-recover=undefined -fno-omit-frame-pointer)
  else()
    message(STATUS "Sanitizers are not available: building the algorithm programs without them")
  endif()
endif()

file(GLOB algorithm_sources CONFIGURE_DEPENDS
  ${CMAKE_CURRENT_SOURCE_DIR}/*.cpp
  ${CMAKE_CURRENT_SOURCE_DIR}/problems/*.cpp)
file(GLOB sample_inputs CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/tests/*.in)

foreach(source IN LISTS algorithm_sources)
  get_filename_component(program ${source} NAME_WE)
  add_executable(${program} ${source})
  set_target_properties(${program} PROPERTIES RUNTIME_OUTPUT_DIRECTORY ${CMAKE_CURRENT_BINARY_DIR})
  if(MSVC)
    target_compile_options(${program} PRIVATE /W4)
  else()
    target_compile_options(${program} PRIVATE -Wall -Wextra -Wpedantic -Wvla ${sanitizer_flags})
    target_link_options(${program} PRIVATE ${sanitizer_flags})
  endif()

  set(cases 0)
  foreach(input IN LISTS sample_inputs)
    get_filename_component(case_name ${input} NAME_WE)  # NAME_WE stops at the first dot: the program
    if(case_name STREQUAL program)
      get_filename_component(case_file ${input} NAME)
      string(REGEX REPLACE "^[^.]+\\.(.+)\\.in$" "\\1" case_id ${case_file})
      string(REGEX REPLACE "\\.in$" ".expected" expected ${input})
      add_test(NAME algorithms.${program}.${case_id}
               COMMAND ${CMAKE_COMMAND} -DPROGRAM=$<TARGET_FILE:${program}> -DINPUT=${input}
                       -DEXPECTED=${expected} -P ${CMAKE_CURRENT_SOURCE_DIR}/RunSample.cmake)
      math(EXPR cases "${cases} + 1")
    endif()
  endforeach()
  if(cases EQUAL 0)
    message(SEND_ERROR "algorithms/${program}: no sample test (add tests/${program}.<case>.in and .expected)")
  endif()
endforeach()
