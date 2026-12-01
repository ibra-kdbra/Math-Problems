cmake_minimum_required(VERSION 3.16)
project(ChaosEquations VERSION 2.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

option(CHAOS_TESTS "Build the tests" ON)
option(CHAOS_PROGRAM "Build the SFML program (OFF builds only the tested core)" ON)

if(MSVC)
  set(warnings /W4)
else()
  set(warnings -Wall -Wextra -Wpedantic -Wshadow)
endif()

# The mathematics, without any graphics: maps and codes, the time step, the colours.
add_library(chaos_core STATIC
  src/quadratic_map.hpp src/quadratic_map.cpp
  src/time_sweep.hpp src/time_sweep.cpp
  src/palette.hpp src/palette.cpp)
target_include_directories(chaos_core PUBLIC src)
target_compile_options(chaos_core PRIVATE ${warnings})

if(CHAOS_PROGRAM)
  find_package(SFML 2.5 REQUIRED COMPONENTS graphics window system)
  find_package(OpenGL REQUIRED)
  find_package(Fontconfig)  # optional: finds a system font for the on-screen text

  add_executable(ChaosEquations src/main.cpp src/viewer.hpp src/viewer.cpp src/font_lookup.hpp src/font_lookup.cpp)
  target_link_libraries(ChaosEquations PRIVATE chaos_core sfml-graphics sfml-window sfml-system OpenGL::GL)
  target_compile_options(ChaosEquations PRIVATE ${warnings})
  if(Fontconfig_FOUND)
    target_link_libraries(ChaosEquations PRIVATE Fontconfig::Fontconfig)
    target_compile_definitions(ChaosEquations PRIVATE CHAOS_HAVE_FONTCONFIG)
  endif()

  include(GNUInstallDirs)
  install(TARGETS ChaosEquations RUNTIME DESTINATION ${CMAKE_INSTALL_BINDIR})
endif()

if(CHAOS_TESTS)
  enable_testing()
  foreach(name code_test sweep_test palette_test)
    add_executable(${name} tests/${name}.cpp)
    target_link_libraries(${name} PRIVATE chaos_core)
    target_compile_options(${name} PRIVATE ${warnings})
    add_test(NAME ${name} COMMAND ${name})
  endforeach()
endif()
