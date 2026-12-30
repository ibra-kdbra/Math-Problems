cmake_minimum_required(VERSION 3.25)
project(random-walks CXX C)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release)
endif()

option(WALKS_VIEWER "Build the window (needs raylib); without it the command line still works" ON)

add_library(walks INTERFACE)
target_include_directories(walks INTERFACE ${CMAKE_CURRENT_SOURCE_DIR}/src)

add_library(walks_warnings INTERFACE)
if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
    target_compile_options(walks_warnings INTERFACE -Wall -Wextra -Wshadow)
endif()

add_executable(random-walks src/main.cpp)
target_link_libraries(random-walks PRIVATE walks walks_warnings)

if(WALKS_VIEWER)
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
    target_sources(random-walks PRIVATE src/viewer.cpp)
    target_compile_definitions(random-walks PRIVATE WALKS_VIEWER)
    target_link_libraries(random-walks PRIVATE raylib)
endif()

enable_testing()
add_executable(test_walks tests/test_walks.cpp)
target_link_libraries(test_walks PRIVATE walks walks_warnings)
add_test(NAME library COMMAND test_walks)

# The command line: known answers, an image, and the exit status of a mistake.
add_test(NAME home COMMAND random-walks --home)
set_tests_properties(home PROPERTIES PASS_REGULAR_EXPRESSION "100 +92\\.0 %.*58\\.3 %.*31\\.2 %.*34\\.05 %")
add_test(NAME walkers COMMAND random-walks --report --step forward --steps 100)
set_tests_properties(walkers PROPERTIES PASS_REGULAR_EXPRESSION "never straight back.* 100 +1[34]\\.[0-9]+ +14\\.09")
add_test(NAME board COMMAND random-walks --report --show board --rows 2 --balls 400)
set_tests_properties(board PROPERTIES PASS_REGULAR_EXPRESSION "1 +[0-9]+ +200\\.0")
add_test(NAME averages COMMAND random-walks --report --show averages --source cauchy --size 100)
set_tests_properties(averages PROPERTIES PASS_REGULAR_EXPRESSION "100 .*12\\.706.*does not shrink")
add_test(NAME image COMMAND random-walks --step levy --steps 500 --image walk.bmp --pixels 64x48)
set_tests_properties(image PROPERTIES PASS_REGULAR_EXPRESSION "wrote walk\\.bmp")
add_test(NAME bad_option COMMAND random-walks --right 1.5 --report --show board)
set_tests_properties(bad_option PROPERTIES WILL_FAIL TRUE)
