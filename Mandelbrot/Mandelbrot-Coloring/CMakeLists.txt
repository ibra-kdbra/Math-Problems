cmake_minimum_required(VERSION 3.25)
project(mandelbrot_coloring VERSION 3.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

option(MANDELBROT_BUILD_APP "Build the SFML viewer (OFF builds only the tested core, no SFML needed)" ON)
option(MANDELBROT_BUILD_TESTS "Build the unit tests" ON)
option(MANDELBROT_SANITIZE "Build with AddressSanitizer and UndefinedBehaviorSanitizer" OFF)

find_package(Threads REQUIRED)

# Warnings (and sanitizers) for our own code only; SFML is a SYSTEM dependency.
add_library(mandelbrot_flags INTERFACE)
if(MSVC)
    target_compile_options(mandelbrot_flags INTERFACE /W4 /permissive- /utf-8 /EHsc)
    target_compile_definitions(mandelbrot_flags INTERFACE _CRT_SECURE_NO_WARNINGS NOMINMAX)
else()
    target_compile_options(mandelbrot_flags INTERFACE -Wall -Wextra -Wpedantic -Wshadow)
    if(MANDELBROT_SANITIZE)
        target_compile_options(mandelbrot_flags INTERFACE -fsanitize=address,undefined -fno-omit-frame-pointer)
        target_link_options(mandelbrot_flags INTERFACE -fsanitize=address,undefined)
    endif()
endif()

# The maths, colours, tiled renderer, controls, options and text: header-only, no SFML.
add_library(mandelbrot_core INTERFACE)
target_include_directories(mandelbrot_core INTERFACE src)
target_link_libraries(mandelbrot_core INTERFACE Threads::Threads mandelbrot_flags)

# Looking for a system font (fontconfig is optional).
find_package(Fontconfig QUIET)
add_library(mandelbrot_fonts STATIC src/font_lookup.cpp src/font_lookup.hpp)
target_link_libraries(mandelbrot_fonts PUBLIC mandelbrot_core)
if(Fontconfig_FOUND)
    target_link_libraries(mandelbrot_fonts PRIVATE Fontconfig::Fontconfig)
    target_compile_definitions(mandelbrot_fonts PRIVATE MANDELBROT_HAVE_FONTCONFIG)
endif()

if(MANDELBROT_BUILD_APP)
    # SFML is downloaded and built with the project, pinned to a release tag. Only the graphics
    # module (and the window and system modules it needs) is built. Point FETCHCONTENT_SOURCE_DIR_SFML
    # at a checkout to build offline.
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

    add_executable(mandelbrot src/main.cpp)
    target_link_libraries(mandelbrot PRIVATE mandelbrot_core mandelbrot_fonts SFML::Graphics)
    if(WIN32 AND NOT MSVC)
        target_link_options(mandelbrot PRIVATE -static-libgcc -static-libstdc++)
    endif()

    add_custom_target(run
        COMMAND mandelbrot
        DEPENDS mandelbrot
        WORKING_DIRECTORY ${CMAKE_CURRENT_BINARY_DIR}
        USES_TERMINAL)

    include(GNUInstallDirs)
    install(TARGETS mandelbrot RUNTIME DESTINATION ${CMAKE_INSTALL_BINDIR})
endif()

if(MANDELBROT_BUILD_TESTS)
    enable_testing()
    foreach(name test_fractal test_renderer test_interface)
        add_executable(${name} tests/${name}.cpp)
        target_link_libraries(${name} PRIVATE mandelbrot_core mandelbrot_fonts)
        add_test(NAME ${name} COMMAND ${name})
    endforeach()
endif()

# clang-tidy and clang-format over our own sources.
find_program(CLANG_TIDY_EXE NAMES clang-tidy clang-tidy-19 clang-tidy-18 clang-tidy-17 clang-tidy-16)
find_program(CLANG_FORMAT_EXE NAMES clang-format clang-format-19 clang-format-18 clang-format-17 clang-format-16)
file(GLOB MANDELBROT_STYLE_FILES CONFIGURE_DEPENDS src/*.cpp src/*.hpp tests/*.cpp tests/*.hpp)

if(CLANG_TIDY_EXE)
    set(MANDELBROT_TIDY_FILES ${MANDELBROT_STYLE_FILES})
    list(FILTER MANDELBROT_TIDY_FILES INCLUDE REGEX "\\.cpp$")
    if(NOT MANDELBROT_BUILD_APP)
        list(FILTER MANDELBROT_TIDY_FILES EXCLUDE REGEX "main\\.cpp$") # needs the SFML headers
    endif()
    add_custom_target(tidy
        COMMAND ${CLANG_TIDY_EXE} -p ${CMAKE_BINARY_DIR} --quiet ${MANDELBROT_TIDY_FILES}
        WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}
        COMMENT "Running clang-tidy"
        VERBATIM)
else()
    add_custom_target(tidy COMMAND ${CMAKE_COMMAND} -E echo "clang-tidy was not found" COMMAND ${CMAKE_COMMAND} -E false)
endif()

if(CLANG_FORMAT_EXE)
    add_custom_target(format
        COMMAND ${CLANG_FORMAT_EXE} -i ${MANDELBROT_STYLE_FILES}
        WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}
        COMMENT "Formatting with clang-format"
        VERBATIM)
    add_custom_target(format-check
        COMMAND ${CLANG_FORMAT_EXE} --dry-run --Werror ${MANDELBROT_STYLE_FILES}
        WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}
        COMMENT "Checking the format with clang-format"
        VERBATIM)
else()
    add_custom_target(format COMMAND ${CMAKE_COMMAND} -E echo "clang-format was not found" COMMAND ${CMAKE_COMMAND} -E false)
endif()
