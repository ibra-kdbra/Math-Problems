cmake_minimum_required(VERSION 3.25)
project(l-systems CXX C)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release)
endif()

option(LSYSTEMS_VIEWER "Build the window (needs raylib); without it the command line still works" ON)

add_library(lsys INTERFACE)
target_include_directories(lsys INTERFACE ${CMAKE_CURRENT_SOURCE_DIR}/src)

add_library(lsys_warnings INTERFACE)
if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
    target_compile_options(lsys_warnings INTERFACE -Wall -Wextra -Wshadow)
endif()

add_executable(l-systems src/main.cpp)
target_link_libraries(l-systems PRIVATE lsys lsys_warnings)

if(LSYSTEMS_VIEWER)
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
    target_sources(l-systems PRIVATE src/viewer.cpp)
    target_compile_definitions(l-systems PRIVATE LSYSTEMS_VIEWER)
    target_link_libraries(l-systems PRIVATE raylib)
endif()

enable_testing()
add_executable(test_lsystems tests/test_lsystems.cpp)
target_link_libraries(test_lsystems PRIVATE lsys lsys_warnings)
add_test(NAME library COMMAND test_lsystems)

# The command line: known answers, pictures, and the exit status of a mistake.
add_test(NAME list COMMAND l-systems --list)
set_tests_properties(list PROPERTIES PASS_REGULAR_EXPRESSION "dragon .*penrose .*lupin ")
add_test(NAME report COMMAND l-systems --system snowflake --report --steps 20)
set_tests_properties(report PROPERTIES PASS_REGULAR_EXPRESSION "20 .* 3\\.298534883e\\+12 .*dimension +1\\.261860")
add_test(NAME word COMMAND l-systems --system dragon --word --steps 3)
set_tests_properties(word PROPERTIES PASS_REGULAR_EXPRESSION "^F\\+G\\+F-G\\+F\\+G-F-G\n$")
add_test(NAME file COMMAND l-systems --file ${CMAKE_CURRENT_SOURCE_DIR}/examples/fern.txt --report --steps 3)
set_tests_properties(file PROPERTIES PASS_REGULAR_EXPRESSION "your own rules.*to the power of 2")
add_test(NAME bmp COMMAND l-systems --system tree --image tree.bmp --pixels 64x48)
set_tests_properties(bmp PROPERTIES PASS_REGULAR_EXPRESSION "wrote tree\\.bmp")
add_test(NAME svg COMMAND l-systems --system hilbert --image hilbert.svg)
set_tests_properties(svg PROPERTIES PASS_REGULAR_EXPRESSION "wrote hilbert\\.svg with 1023 lines")
add_test(NAME bad_option COMMAND l-systems --system oak --list)
set_tests_properties(bad_option PROPERTIES WILL_FAIL TRUE)
