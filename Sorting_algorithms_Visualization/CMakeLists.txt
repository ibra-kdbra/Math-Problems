cmake_minimum_required(VERSION 3.16)
project(SortingVisualization VERSION 2.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()
set(CMAKE_AUTOMOC ON)

option(SORTVIS_TESTS "Build the tests" ON)
set(SORTVIS_QT "" CACHE STRING "Qt major version (6 or 5); empty uses Qt 6 when it is installed, else Qt 5")

set(qt_components Widgets)
if(SORTVIS_TESTS)
  list(APPEND qt_components Test)
endif()

if(SORTVIS_QT)
  find_package(Qt${SORTVIS_QT} REQUIRED COMPONENTS ${qt_components})
  set(qt Qt${SORTVIS_QT})
else()
  find_package(Qt6 6.2 QUIET COMPONENTS ${qt_components})
  if(Qt6_FOUND)
    set(qt Qt6)
  else()
    find_package(Qt5 5.15 REQUIRED COMPONENTS ${qt_components})
    set(qt Qt5)
  endif()
endif()
message(STATUS "SortingVisualization: building with ${qt}")

if(MSVC)
  set(warnings /W4)
else()
  set(warnings -Wall -Wextra -Wpedantic)
endif()

find_package(Threads REQUIRED)

# Everything but main(), shared by the program and the window test.
add_library(sortvis_ui STATIC
  src/sort_algorithms.hpp
  src/sort_worker.hpp src/sort_worker.cpp
  src/bar_canvas.hpp src/bar_canvas.cpp
  src/sort_window.hpp src/sort_window.cpp)
target_include_directories(sortvis_ui PUBLIC src)
target_link_libraries(sortvis_ui PUBLIC ${qt}::Widgets Threads::Threads)
target_compile_options(sortvis_ui PRIVATE ${warnings})

add_executable(SortingVisualization src/main.cpp)
target_link_libraries(SortingVisualization PRIVATE sortvis_ui)
target_compile_options(SortingVisualization PRIVATE ${warnings})

include(GNUInstallDirs)
install(TARGETS SortingVisualization RUNTIME DESTINATION ${CMAKE_INSTALL_BINDIR})

if(SORTVIS_TESTS)
  enable_testing()

  # The algorithms alone: no Qt, no display.
  add_executable(algorithms_test tests/algorithms_test.cpp)
  target_include_directories(algorithms_test PRIVATE src)
  target_compile_options(algorithms_test PRIVATE ${warnings})
  add_test(NAME algorithms_test COMMAND algorithms_test)

  # The window, driven through Qt Test on the offscreen platform.
  add_executable(window_test tests/window_test.cpp)
  target_link_libraries(window_test PRIVATE sortvis_ui ${qt}::Test)
  target_compile_options(window_test PRIVATE ${warnings})
  add_test(NAME window_test COMMAND window_test)
  set_tests_properties(window_test PROPERTIES ENVIRONMENT "QT_QPA_PLATFORM=offscreen" TIMEOUT 300)
endif()
