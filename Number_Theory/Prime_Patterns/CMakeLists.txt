cmake_minimum_required(VERSION 3.25)
project(prime-patterns CXX C)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release)
endif()

option(PRIMES_VIEWER "Build the window (needs raylib); without it the command line still works" ON)

add_library(primes INTERFACE)
target_include_directories(primes INTERFACE ${CMAKE_CURRENT_SOURCE_DIR}/src)

add_library(primes_warnings INTERFACE)
if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
    target_compile_options(primes_warnings INTERFACE -Wall -Wextra -Wshadow)
endif()

add_executable(prime-patterns src/main.cpp)
target_link_libraries(prime-patterns PRIVATE primes primes_warnings)

if(PRIMES_VIEWER)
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
    target_sources(prime-patterns PRIVATE src/viewer.cpp)
    target_compile_definitions(prime-patterns PRIVATE PRIMES_VIEWER)
    target_link_libraries(prime-patterns PRIVATE raylib)
endif()

enable_testing()
add_executable(test_primes tests/test_primes.cpp)
target_link_libraries(test_primes PRIVATE primes primes_warnings)
add_test(NAME library COMMAND test_primes)


# The command line: known answers, a picture, and the exit status of a mistake.
add_test(NAME spiral COMMAND prime-patterns --report)
set_tests_properties(spiral PROPERTIES PASS_REGULAR_EXPRESSION "1002001, 78650 of them prime.*j\\^2 \\+ j \\+ 41 +even +481 +271 +269\\.")
add_test(NAME plane COMMAND prime-patterns --show plane --report)
set_tests_properties(plane PROPERTIES PASS_REGULAR_EXPRESSION "root 8 +2996 +84 \\+ 41i +93\\.47 +55")
add_test(NAME steps COMMAND prime-patterns --show steps --report)
set_tests_properties(steps PROPERTIES PASS_REGULAR_EXPRESSION "14\\.134725 i to 1/2 \\+ 236\\.524230 i.*90\\.5 +24 +23\\.692 +24\\.043")
add_test(NAME count COMMAND prime-patterns --count 1000000000)
set_tests_properties(count PROPERTIES PASS_REGULAR_EXPRESSION "1000000000: 50847534.*\\+1700.*-79")
add_test(NAME factor COMMAND prime-patterns --factor 7,4)
set_tests_properties(factor PROPERTIES PASS_REGULAR_EXPRESSION "^7 \\+ 4i = i \\* \\(2 - i\\) \\* \\(3 - 2i\\)\n$")
add_test(NAME image COMMAND prime-patterns --image spiral.bmp --rings 40 --pixels 96x64)
set_tests_properties(image PROPERTIES PASS_REGULAR_EXPRESSION "wrote spiral\\.bmp")
add_test(NAME bad_option COMMAND prime-patterns --lattice cubes --report)
set_tests_properties(bad_option PROPERTIES WILL_FAIL TRUE)
