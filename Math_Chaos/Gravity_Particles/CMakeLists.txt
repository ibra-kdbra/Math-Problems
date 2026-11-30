cmake_minimum_required(VERSION 3.25)

project(raylib-particle-toy CXX C)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS On)

# Use an installed raylib (4.0 or later) when there is one; otherwise download and build raylib 5.5
# (most Linux distributions, Ubuntu 24.04 included, do not package it). On Linux this needs the X11
# and OpenGL development packages: libx11-dev libxrandr-dev libxinerama-dev libxcursor-dev libxi-dev
# libgl1-mesa-dev. To build offline, point FETCHCONTENT_SOURCE_DIR_RAYLIB at a raylib checkout.
find_package(raylib 4.0 QUIET)
if (NOT raylib_FOUND)
    include(FetchContent)
    set(BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
    set(BUILD_GAMES OFF CACHE BOOL "" FORCE)
    FetchContent_Declare(
        raylib
        GIT_REPOSITORY https://github.com/raysan5/raylib.git
        GIT_TAG 5.5  # commit c1ab645ca298a2801097931d1079b10ff7eb9df8
        GIT_SHALLOW TRUE
    )
    FetchContent_MakeAvailable(raylib)
endif()

add_executable(${PROJECT_NAME}
    main.cpp
    particle.h
)
target_link_libraries(${PROJECT_NAME} raylib)
if (CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
    target_compile_options(${PROJECT_NAME} PRIVATE -Wall -Wextra)
endif()

# Unit tests for the particle physics; they open no window.
enable_testing()
add_executable(particle_test tests/particle_test.cpp tests/second_tu.cpp)
target_include_directories(particle_test PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
target_link_libraries(particle_test raylib)
if (CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
    target_compile_options(particle_test PRIVATE -Wall -Wextra)
endif()
add_test(NAME particle_test COMMAND particle_test)
