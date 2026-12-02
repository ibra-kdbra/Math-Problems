cmake_minimum_required(VERSION 3.16)
project(ChaosEquations VERSION 3.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

option(CHAOS_TESTS "Build the tests" ON)
option(CHAOS_PROGRAM "Build the SFML program (OFF builds only the tested core)" ON)
option(CHAOS_FETCH_SFML "Download and build SFML 2.6.1 instead of looking for an installed one" OFF)
option(CHAOS_SANITIZE "Build with AddressSanitizer and UndefinedBehaviorSanitizer (GCC, Clang)" OFF)

if(MSVC)
  set(warnings /W4 /permissive- /utf-8)
  add_compile_definitions(_CRT_SECURE_NO_WARNINGS NOMINMAX)
else()
  set(warnings -Wall -Wextra -Wpedantic -Wshadow)
  if(CHAOS_SANITIZE)
    list(APPEND warnings -fsanitize=address,undefined -fno-omit-frame-pointer)
    add_link_options(-fsanitize=address,undefined)
  endif()
endif()

# The mathematics, without any graphics: maps and codes, the time step, the colours, one frame of
# the simulation, the command line and the pixel font.
add_library(chaos_core STATIC
  src/quadratic_map.hpp src/quadratic_map.cpp
  src/time_sweep.hpp src/time_sweep.cpp
  src/palette.hpp src/palette.cpp
  src/simulation.hpp src/simulation.cpp
  src/options.hpp src/overlay_text.hpp src/pixel_font.hpp)
target_include_directories(chaos_core PUBLIC src)
target_compile_options(chaos_core PRIVATE ${warnings})

if(CHAOS_PROGRAM)
  if(CHAOS_FETCH_SFML)
    # SFML 2.6.1 built from source with the program, on any platform (needs the usual system
    # libraries on Linux: X11, udev, OpenGL, freetype). Audio and network are not needed.
    include(FetchContent)
    set(SFML_BUILD_AUDIO OFF CACHE BOOL "" FORCE)
    set(SFML_BUILD_NETWORK OFF CACHE BOOL "" FORCE)
    set(SFML_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
    set(SFML_BUILD_DOC OFF CACHE BOOL "" FORCE)
    set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
    FetchContent_Declare(SFML GIT_REPOSITORY https://github.com/SFML/SFML.git GIT_TAG 2.6.1 GIT_SHALLOW ON)
    FetchContent_MakeAvailable(SFML)
    set(chaos_sfml sfml-graphics sfml-window sfml-system)
  else()
    find_package(SFML 2.5 REQUIRED COMPONENTS graphics window system)
    set(chaos_sfml sfml-graphics sfml-window sfml-system)
  endif()
  find_package(OpenGL REQUIRED)
  find_package(Fontconfig)  # optional: finds a system font for the on-screen text

  add_executable(ChaosEquations src/main.cpp src/viewer.hpp src/viewer.cpp src/font_lookup.hpp src/font_lookup.cpp)
  target_link_libraries(ChaosEquations PRIVATE chaos_core ${chaos_sfml} OpenGL::GL)
  target_compile_options(ChaosEquations PRIVATE ${warnings})
  if(Fontconfig_FOUND)
    target_link_libraries(ChaosEquations PRIVATE Fontconfig::Fontconfig)
    target_compile_definitions(ChaosEquations PRIVATE CHAOS_HAVE_FONTCONFIG)
  endif()
  if(WIN32 AND NOT MSVC)
    target_link_options(ChaosEquations PRIVATE -static-libgcc -static-libstdc++)
  endif()

  include(GNUInstallDirs)
  install(TARGETS ChaosEquations RUNTIME DESTINATION ${CMAKE_INSTALL_BINDIR})
endif()

if(CHAOS_TESTS)
  enable_testing()
  foreach(name code_test sweep_test palette_test simulation_test options_test font_test)
    add_executable(${name} tests/${name}.cpp)
    target_link_libraries(${name} PRIVATE chaos_core)
    target_compile_options(${name} PRIVATE ${warnings})
    add_test(NAME ${name} COMMAND ${name})
  endforeach()
endif()
