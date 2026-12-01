# Equa Plot: interactive function plotter.
#
#   cmake -S . -B build && cmake --build build      # app + tests
#   ctest --test-dir build --output-on-failure      # unit tests
#   ./build/equa_plot                               # run
#
# The app needs OpenGL and GLFW 3.3+ (system package, e.g. libglfw3-dev, or
# fetched from GitHub when not installed). Dear ImGui and ImPlot are fetched
# at pinned release tags. -DEQUAPLOT_BUILD_APP=OFF builds only the GL-free
# core and its tests, which needs no network and no display.
cmake_minimum_required(VERSION 3.16)
project(EquaPlot VERSION 2.0.0 LANGUAGES CXX)

option(EQUAPLOT_BUILD_APP "Build the interactive plotter (needs OpenGL, GLFW, network for ImGui/ImPlot)" ON)
option(EQUAPLOT_BUILD_TESTS "Build the unit tests" ON)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Release by default for single-config generators; an explicit
# -DCMAKE_BUILD_TYPE=... always wins.
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

# Strict warnings for our own code only; third-party sources and headers are
# compiled with their defaults and included as SYSTEM.
add_library(equaplot_warnings INTERFACE)
if(MSVC)
  target_compile_options(equaplot_warnings INTERFACE /W4)
else()
  target_compile_options(equaplot_warnings INTERFACE -Wall -Wextra -Wpedantic -Wshadow -Wconversion)
endif()

# --- GL-free core: formula compiler and sampler ------------------------------
add_library(equaplot_core STATIC src/expression.cpp src/sampling.cpp src/png.cpp src/export.cpp src/cli.cpp src/view.cpp)
target_include_directories(equaplot_core PUBLIC src)
target_link_libraries(equaplot_core PRIVATE equaplot_warnings)

# --- unit tests ----------------------------------------------------------------
if(EQUAPLOT_BUILD_TESTS)
  enable_testing()
  add_executable(equaplot_tests tests/test_main.cpp tests/test_expression.cpp tests/test_language.cpp
                                tests/test_sampling.cpp tests/test_tools.cpp)
  target_link_libraries(equaplot_tests PRIVATE equaplot_core equaplot_warnings)
  add_test(NAME expression COMMAND equaplot_tests expression)
  add_test(NAME language COMMAND equaplot_tests language)
  add_test(NAME sampling COMMAND equaplot_tests sampling)
  add_test(NAME tools COMMAND equaplot_tests tools)

  # Throughput of the evaluator and the sampler: ./build/equaplot_bench [seconds]
  add_executable(equaplot_bench tests/bench.cpp)
  target_link_libraries(equaplot_bench PRIVATE equaplot_core equaplot_warnings)
endif()

# --- the application ---------------------------------------------------------------
if(EQUAPLOT_BUILD_APP)
  include(FetchContent)

  set(OpenGL_GL_PREFERENCE GLVND)
  find_package(OpenGL REQUIRED)

  find_package(glfw3 3.3 QUIET)
  if(NOT glfw3_FOUND)
    message(STATUS "GLFW not found on the system: fetching glfw 3.4")
    set(GLFW_BUILD_DOCS OFF CACHE BOOL "" FORCE)
    set(GLFW_BUILD_TESTS OFF CACHE BOOL "" FORCE)
    set(GLFW_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
    set(GLFW_INSTALL OFF CACHE BOOL "" FORCE)
    FetchContent_Declare(glfw
      GIT_REPOSITORY https://github.com/glfw/glfw.git
      GIT_TAG 3.4
      GIT_SHALLOW TRUE)
    FetchContent_MakeAvailable(glfw)
  endif()

  # Neither repository has a top-level CMakeLists.txt, so MakeAvailable only
  # downloads them and the libraries are defined below.
  FetchContent_Declare(imgui
    GIT_REPOSITORY https://github.com/ocornut/imgui.git
    GIT_TAG v1.93.0
    GIT_SHALLOW TRUE)
  FetchContent_Declare(implot
    GIT_REPOSITORY https://github.com/epezent/implot.git
    GIT_TAG v1.1
    GIT_SHALLOW TRUE)
  FetchContent_MakeAvailable(imgui implot)

  add_library(imgui STATIC
    ${imgui_SOURCE_DIR}/imgui.cpp
    ${imgui_SOURCE_DIR}/imgui_demo.cpp
    ${imgui_SOURCE_DIR}/imgui_draw.cpp
    ${imgui_SOURCE_DIR}/imgui_tables.cpp
    ${imgui_SOURCE_DIR}/imgui_widgets.cpp
    ${imgui_SOURCE_DIR}/misc/cpp/imgui_stdlib.cpp
    ${imgui_SOURCE_DIR}/backends/imgui_impl_glfw.cpp
    ${imgui_SOURCE_DIR}/backends/imgui_impl_opengl3.cpp)
  target_include_directories(imgui SYSTEM PUBLIC ${imgui_SOURCE_DIR} ${imgui_SOURCE_DIR}/backends)
  # The OpenGL3 backend loads GL functions itself (no GLEW/glad needed).
  target_link_libraries(imgui PUBLIC glfw OpenGL::GL ${CMAKE_DL_LIBS})

  add_library(implot STATIC ${implot_SOURCE_DIR}/implot.cpp ${implot_SOURCE_DIR}/implot_items.cpp)
  target_include_directories(implot SYSTEM PUBLIC ${implot_SOURCE_DIR})
  target_link_libraries(implot PUBLIC imgui)

  add_executable(equa_plot src/main.cpp)
  target_link_libraries(equa_plot PRIVATE equaplot_core implot equaplot_warnings)
  if(APPLE)
    target_compile_definitions(equa_plot PRIVATE GL_SILENCE_DEPRECATION)
  endif()
endif()
