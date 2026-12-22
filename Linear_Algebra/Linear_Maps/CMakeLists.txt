cmake_minimum_required(VERSION 3.25)
project(linear-maps CXX C)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release)
endif()

option(LINEAR_MAPS_VIEWER "Build the window (needs raylib); without it the command line still works" ON)

add_library(linear_maps INTERFACE)
target_include_directories(linear_maps INTERFACE ${CMAKE_CURRENT_SOURCE_DIR}/src)

add_library(linear_maps_warnings INTERFACE)
if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
    target_compile_options(linear_maps_warnings INTERFACE -Wall -Wextra -Wshadow)
endif()

add_executable(linear-maps src/main.cpp)
target_link_libraries(linear-maps PRIVATE linear_maps linear_maps_warnings)

if(LINEAR_MAPS_VIEWER)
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
    target_sources(linear-maps PRIVATE src/viewer.cpp)
    target_compile_definitions(linear-maps PRIVATE LINEAR_MAPS_VIEWER)
    target_link_libraries(linear-maps PRIVATE raylib)
endif()

enable_testing()
add_executable(test_linear_maps tests/test_linear_maps.cpp)
target_link_libraries(test_linear_maps PRIVATE linear_maps linear_maps_warnings)
add_test(NAME library COMMAND test_linear_maps)

# The command line: a known answer, a file, and the exit status of a mistake.
add_test(NAME report COMMAND linear-maps --preset symmetric --report)
set_tests_properties(report PROPERTIES PASS_REGULAR_EXPRESSION "eigenvalue 1  3 along \\(0\\.7071, 0\\.7071\\)")
add_test(NAME file COMMAND linear-maps --file ${CMAKE_CURRENT_SOURCE_DIR}/data/hilbert4.txt)
set_tests_properties(file PROPERTIES PASS_REGULAR_EXPRESSION "singular 1    1\\.5002142800")
add_test(NAME bad_option COMMAND linear-maps --matrix 1,2,3)
set_tests_properties(bad_option PROPERTIES WILL_FAIL TRUE)
