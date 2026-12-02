cmake_minimum_required(VERSION 3.16)
project(ChaosPatterns LANGUAGES CXX)

# The four image programs need only a C++17 compiler. The Tinkerbell map viewer is built when GLFW and
# OpenGL are found (Ubuntu: libglfw3-dev).

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release)
endif()

option(CHAOS_PATTERNS_BUILD_TESTS "Build the tests" ON)

function(chaos_program target source)
    add_executable(${target} ${source})
    if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
        target_compile_options(${target} PRIVATE -Wall -Wextra -Wshadow)
    endif()
endfunction()

chaos_program(barnsley-fern barnsley-fern/barnsley-fern.cpp)
chaos_program(burning-ship burning-ship-fractal/main.cpp)
chaos_program(mandelbrot-set mandelbrot-set/mandelbrot-set.cpp)
chaos_program(sierpinski-gasket sierpinski-gasket/sierpinski-gasket.cpp)

find_package(glfw3 QUIET)
find_package(OpenGL QUIET)
if(glfw3_FOUND AND OpenGL_FOUND)
    chaos_program(tinkerbell-map tinkerbell-map/tinkerbell-map.cpp)
    target_link_libraries(tinkerbell-map PRIVATE glfw OpenGL::GL)
else()
    message(STATUS "GLFW or OpenGL not found: the Tinkerbell map viewer is not built")
endif()

if(CHAOS_PATTERNS_BUILD_TESTS)
    enable_testing()

    chaos_program(chaos_patterns_test tests/chaos_patterns_test.cpp)
    add_test(NAME maps COMMAND chaos_patterns_test)

    # Each image program with CI-sized arguments; the PPM it writes is checked
    function(ppm_smoke_test name target file)
        cmake_parse_arguments(SMOKE "" "WIDTH;HEIGHT" "ARGS" ${ARGN})
        # the arguments are passed joined with '|' because a ';' would split them into separate words
        string(REPLACE ";" "|" joined_args "${SMOKE_ARGS}")
        set(defines -DPROGRAM=$<TARGET_FILE:${target}> "-DARGS=${joined_args}"
            -DFILE=${CMAKE_CURRENT_BINARY_DIR}/${file})
        if(SMOKE_WIDTH)
            list(APPEND defines -DWIDTH=${SMOKE_WIDTH})
        endif()
        if(SMOKE_HEIGHT)
            list(APPEND defines -DHEIGHT=${SMOKE_HEIGHT})
        endif()
        add_test(NAME ${name} COMMAND ${CMAKE_COMMAND} ${defines}
                 -P ${CMAKE_CURRENT_SOURCE_DIR}/tests/run_and_check_ppm.cmake)
        set_tests_properties(${name} PROPERTIES TIMEOUT 60)
    endfunction()

    ppm_smoke_test(fern_image barnsley-fern smoke-fern.ppm HEIGHT 200 ARGS --size 200 --iterations 200000)
    ppm_smoke_test(burning_ship_image burning-ship smoke-burning-ship.ppm WIDTH 160 HEIGHT 160
                   ARGS --size 160 --iterations 200)
    ppm_smoke_test(mandelbrot_image mandelbrot-set smoke-mandelbrot.ppm WIDTH 160 HEIGHT 160
                   ARGS --size 160 --iterations 256)
    ppm_smoke_test(sierpinski_image sierpinski-gasket smoke-gasket.ppm WIDTH 200 HEIGHT 200
                   ARGS --size 200 --iterations 200000)

    # The viewer opens a window, so it needs a display: run it for a few frames under xvfb-run
    find_program(XVFB_RUN xvfb-run)
    if(TARGET tinkerbell-map AND XVFB_RUN)
        add_test(NAME tinkerbell_window COMMAND ${XVFB_RUN} -a $<TARGET_FILE:tinkerbell-map> --frames 10)
        set_tests_properties(tinkerbell_window PROPERTIES TIMEOUT 60)
    endif()
endif()
