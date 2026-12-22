cmake_minimum_required(VERSION 3.25)
project(newton-fractals CXX C)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release)
endif()

option(NEWTON_VIEWER "Build the window (needs raylib); without it the command line still works" ON)

add_library(newton INTERFACE)
target_include_directories(newton INTERFACE ${CMAKE_CURRENT_SOURCE_DIR}/src)
find_package(Threads REQUIRED)
target_link_libraries(newton INTERFACE Threads::Threads)

add_library(newton_warnings INTERFACE)
if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
    target_compile_options(newton_warnings INTERFACE -Wall -Wextra -Wshadow)
endif()

add_executable(newton-fractals src/main.cpp)
target_link_libraries(newton-fractals PRIVATE newton newton_warnings)

if(NEWTON_VIEWER)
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
    target_sources(newton-fractals PRIVATE src/viewer.cpp)
    target_compile_definitions(newton-fractals PRIVATE NEWTON_VIEWER)
    target_link_libraries(newton-fractals PRIVATE raylib)
endif()

enable_testing()
add_executable(test_newton tests/test_newton.cpp)
target_link_libraries(test_newton PRIVATE newton newton_warnings)
add_test(NAME library COMMAND test_newton)

# The command line: a known answer, a trap, a polynomial with a double root, an image, and the exit status of a mistake.
add_test(NAME report COMMAND newton-fractals --report)
set_tests_properties(report PROPERTIES PASS_REGULAR_EXPRESSION "z\\^3 - 1.*none: Newton's method finds a root")
add_test(NAME trap COMMAND newton-fractals --coefficients 1,0,-2,2 --report --from 0.1)
set_tests_properties(trap PROPERTIES PASS_REGULAR_EXPRESSION "z\\^3 - 2z \\+ 2.*a cycle of 2 points.*no root reached")
add_test(NAME double_root COMMAND newton-fractals --coefficients 1,-1,-1,1 --report)
set_tests_properties(double_root PROPERTIES PASS_REGULAR_EXPRESSION "\\(2 times\\)")
add_test(NAME image COMMAND newton-fractals --show cubics --centre 2.95i --radius 0.05 --size 64x48 --image cubics.bmp)
set_tests_properties(image PROPERTIES PASS_REGULAR_EXPRESSION "wrote cubics\\.bmp")
add_test(NAME bad_option COMMAND newton-fractals --roots 1,2j --report)
set_tests_properties(bad_option PROPERTIES WILL_FAIL TRUE)
