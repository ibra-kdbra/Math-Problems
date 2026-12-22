cmake_minimum_required(VERSION 3.25)
project(double-pendulum CXX C)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release)
endif()

option(PENDULUM_VIEWER "Build the window (needs raylib); without it the command line still works" ON)

add_library(pendulum INTERFACE)
target_include_directories(pendulum INTERFACE ${CMAKE_CURRENT_SOURCE_DIR}/src)
find_package(Threads REQUIRED)
target_link_libraries(pendulum INTERFACE Threads::Threads)

add_library(pendulum_warnings INTERFACE)
if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
    target_compile_options(pendulum_warnings INTERFACE -Wall -Wextra -Wshadow)
endif()

add_executable(double-pendulum src/main.cpp)
target_link_libraries(double-pendulum PRIVATE pendulum pendulum_warnings)

if(PENDULUM_VIEWER)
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
    target_sources(double-pendulum PRIVATE src/viewer.cpp)
    target_compile_definitions(double-pendulum PRIVATE PENDULUM_VIEWER)
    target_link_libraries(double-pendulum PRIVATE raylib)
endif()

enable_testing()
add_executable(test_pendulum tests/test_pendulum.cpp)
target_link_libraries(test_pendulum PRIVATE pendulum pendulum_warnings)
add_test(NAME library COMMAND test_pendulum)

# The command line: a known answer, a start that can never flip, the files, and the exit status of a mistake.
add_test(NAME report COMMAND double-pendulum --start classic --report --seconds 3)
set_tests_properties(report PROPERTIES PASS_REGULAR_EXPRESSION "first flip     after 6\\.8")
add_test(NAME calm COMMAND double-pendulum --start together --report --seconds 1)
set_tests_properties(calm PROPERTIES PASS_REGULAR_EXPRESSION "impossible.*never.*together 2\\.6211 s")
add_test(NAME files COMMAND double-pendulum --csv motion.csv --seconds 2 --map map.bmp --size 64)
set_tests_properties(files PROPERTIES PASS_REGULAR_EXPRESSION "wrote motion\\.csv.*wrote map\\.bmp")
add_test(NAME bad_option COMMAND double-pendulum --angles 90 --report)
set_tests_properties(bad_option PROPERTIES WILL_FAIL TRUE)
