cmake_minimum_required(VERSION 3.25)
project(mandelbrot_coloring VERSION 2.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

option(MANDELBROT_BUILD_TESTS "Build the unit tests" ON)

# SFML is downloaded and built with the project, pinned to a release tag. Only the graphics module
# (and the window and system modules it needs) is built.
include(FetchContent)
set(SFML_BUILD_AUDIO OFF CACHE BOOL "" FORCE)
set(SFML_BUILD_NETWORK OFF CACHE BOOL "" FORCE)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
FetchContent_Declare(
    SFML
    GIT_REPOSITORY https://github.com/SFML/SFML.git
    GIT_TAG 3.1.0
    GIT_SHALLOW ON
    SYSTEM)
FetchContent_MakeAvailable(SFML)

find_package(Threads REQUIRED)

# Warnings for our own code only (SFML is a SYSTEM dependency).
add_library(mandelbrot_warnings INTERFACE)
if(MSVC)
    target_compile_options(mandelbrot_warnings INTERFACE /W4)
else()
    target_compile_options(mandelbrot_warnings INTERFACE -Wall -Wextra -Wpedantic -Wshadow)
endif()

# The maths, controls and pixel font are header-only and do not use SFML.
add_library(mandelbrot_core INTERFACE)
target_include_directories(mandelbrot_core INTERFACE src)
target_link_libraries(mandelbrot_core INTERFACE Threads::Threads mandelbrot_warnings)

add_executable(mandelbrot src/main.cpp)
target_link_libraries(mandelbrot PRIVATE mandelbrot_core SFML::Graphics)

add_custom_target(run
    COMMAND mandelbrot
    DEPENDS mandelbrot
    WORKING_DIRECTORY ${CMAKE_CURRENT_BINARY_DIR}
    USES_TERMINAL)

if(MANDELBROT_BUILD_TESTS)
    enable_testing()
    add_executable(mandelbrot_tests tests/test_fractal.cpp)
    target_link_libraries(mandelbrot_tests PRIVATE mandelbrot_core)
    add_test(NAME mandelbrot_tests COMMAND mandelbrot_tests)
endif()
