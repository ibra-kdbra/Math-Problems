# Build:  cmake -S . -B build && cmake --build build
# Test:   ctest --test-dir build
# Run:    ./build/LeaPHI   (from any directory)
cmake_minimum_required(VERSION 3.16...3.31)
project(LeaPHI LANGUAGES CXX)

set(CMAKE_EXPORT_COMPILE_COMMANDS ON)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

set(OpenGL_GL_PREFERENCE GLVND)
find_package(OpenGL REQUIRED)
find_package(GLEW REQUIRED)
find_package(glfw3 3.3 REQUIRED)
find_path(GLM_INCLUDE_DIR glm/glm.hpp)
if(NOT GLM_INCLUDE_DIR)
    message(FATAL_ERROR "GLM not found (install libglm-dev or set GLM_INCLUDE_DIR)")
endif()

# Dear ImGui is fetched at configure time (pinned release) instead of being kept in the tree.
include(FetchContent)
FetchContent_Declare(imgui
    GIT_REPOSITORY https://github.com/ocornut/imgui.git
    GIT_TAG v1.92.9b
    GIT_SHALLOW TRUE)
FetchContent_MakeAvailable(imgui)
add_library(ImGui STATIC
    ${imgui_SOURCE_DIR}/imgui.cpp
    ${imgui_SOURCE_DIR}/imgui_demo.cpp
    ${imgui_SOURCE_DIR}/imgui_draw.cpp
    ${imgui_SOURCE_DIR}/imgui_tables.cpp
    ${imgui_SOURCE_DIR}/imgui_widgets.cpp
    ${imgui_SOURCE_DIR}/backends/imgui_impl_glfw.cpp
    ${imgui_SOURCE_DIR}/backends/imgui_impl_opengl3.cpp
)
target_include_directories(ImGui SYSTEM PUBLIC ${imgui_SOURCE_DIR} ${imgui_SOURCE_DIR}/backends)
target_compile_features(ImGui PUBLIC cxx_std_11)
target_link_libraries(ImGui PUBLIC glfw PRIVATE ${CMAKE_DL_LIBS})

if(MSVC)
    set(LEAPHI_WARNINGS /W4)
else()
    set(LEAPHI_WARNINGS -Wall -Wextra)
endif()

# Geometry and growth math without OpenGL: shared by the program and the tests.
add_library(leaphi_math STATIC
    src/bezier_curve.cpp
    src/leaf_shape.cpp
    src/triangulation.cpp
    src/vertex_buffer.cpp
)
target_include_directories(leaphi_math PUBLIC inc ${GLM_INCLUDE_DIR})
target_compile_features(leaphi_math PUBLIC cxx_std_17)
target_compile_options(leaphi_math PRIVATE ${LEAPHI_WARNINGS})

add_executable(LeaPHI
    src/camera.cpp
    src/color_cube.cpp
    src/geometry.cpp
    src/icu.cpp
    src/leaf.cpp
    src/main.cpp
    src/mesh.cpp
    src/object3D.cpp
    src/shader.cpp
    src/util.cpp
    src/window.cpp
)
target_compile_options(LeaPHI PRIVATE ${LEAPHI_WARNINGS})
# Shaders are looked up in ./res first, then in the source tree, so the
# program runs from the project root, from build/ or from anywhere else.
target_compile_definitions(LeaPHI PRIVATE LEAPHI_RES_DIR="${CMAKE_CURRENT_SOURCE_DIR}/res")
target_link_libraries(LeaPHI PRIVATE leaphi_math ImGui GLEW::GLEW glfw OpenGL::GL)

# Unit tests that need no OpenGL context or display.
enable_testing()
add_executable(triangulation_test test/triangulation_test.cpp)
target_link_libraries(triangulation_test PRIVATE leaphi_math)
add_test(NAME triangulation COMMAND triangulation_test)

add_executable(phyllotaxis_test test/phyllotaxis_test.cpp)
target_link_libraries(phyllotaxis_test PRIVATE leaphi_math)
add_test(NAME phyllotaxis COMMAND phyllotaxis_test)

add_executable(leaf_math_test test/leaf_math_test.cpp)
target_compile_options(leaf_math_test PRIVATE ${LEAPHI_WARNINGS})
target_link_libraries(leaf_math_test PRIVATE leaphi_math)
add_test(NAME leaf_math COMMAND leaf_math_test)
