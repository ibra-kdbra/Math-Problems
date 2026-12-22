cmake_minimum_required(VERSION 3.25)
project(fourier-epicycles CXX C)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release)
endif()

option(EPICYCLES_VIEWER "Build the window (needs raylib); without it the command line still works" ON)

add_library(epicycles INTERFACE)
target_include_directories(epicycles INTERFACE ${CMAKE_CURRENT_SOURCE_DIR}/src)

add_library(epicycles_warnings INTERFACE)
if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
    target_compile_options(epicycles_warnings INTERFACE -Wall -Wextra -Wshadow)
endif()

add_executable(fourier-epicycles src/main.cpp)
target_link_libraries(fourier-epicycles PRIVATE epicycles epicycles_warnings)

if(EPICYCLES_VIEWER)
    # An installed raylib (5.0 or later) when there is one, else raylib 5.5 from GitHub. On Linux building it needs
    # the X11 and OpenGL development packages listed in project.yaml. Offline: FETCHCONTENT_SOURCE_DIR_RAYLIB.
    find_package(raylib 5.0 QUIET)
    if(NOT raylib_FOUND)
        include(FetchContent)
        set(BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
        set(BUILD_GAMES OFF CACHE BOOL "" FORCE)
        FetchContent_Declare(raylib GIT_REPOSITORY https://github.com/raysan5/raylib.git GIT_TAG 5.5 GIT_SHALLOW TRUE)
        FetchContent_MakeAvailable(raylib)
    endif()
    target_sources(fourier-epicycles PRIVATE src/viewer.cpp)
    target_compile_definitions(fourier-epicycles PRIVATE EPICYCLES_VIEWER)
    target_link_libraries(fourier-epicycles PRIVATE raylib)
endif()

enable_testing()
add_executable(test_epicycles tests/test_epicycles.cpp)
target_link_libraries(test_epicycles PRIVATE epicycles epicycles_warnings)
add_test(NAME library COMMAND test_epicycles)

# The command line: a known answer, a file, and the exit status of a mistake.
add_test(NAME report COMMAND fourier-epicycles --shape square --circles 3 --report)
set_tests_properties(report PROPERTIES PASS_REGULAR_EXPRESSION "2      -3   0\\.12737")
add_test(NAME file COMMAND fourier-epicycles --points ${CMAKE_CURRENT_SOURCE_DIR}/data/three_loops.txt --circles 2 --report)
set_tests_properties(file PROPERTIES PASS_REGULAR_EXPRESSION "1       2   0\\.")
add_test(NAME bad_option COMMAND fourier-epicycles --circles 0 --report)
set_tests_properties(bad_option PROPERTIES WILL_FAIL TRUE)
