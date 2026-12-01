cmake_minimum_required(VERSION 3.16)
project(SortingVisualization VERSION 1.0 LANGUAGES CXX)

# Builds with Qt 6 (6.2 or newer) or Qt 5.15. Qt 6 is preferred when both are installed; pass
# -DSORTING_QT_VERSION=5 to build with Qt 5.

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_AUTOMOC ON)
set(CMAKE_AUTOUIC ON)
set(CMAKE_AUTOUIC_SEARCH_PATHS ${CMAKE_CURRENT_SOURCE_DIR}/src)

option(SORTING_BUILD_TESTS "Build the tests" ON)

set(SORTING_QT_VERSION "" CACHE STRING "Qt major version to build with (5 or 6); empty: Qt 6 if found, else Qt 5")
if(SORTING_QT_VERSION)
    set(QT_VERSION_MAJOR ${SORTING_QT_VERSION})
else()
    find_package(QT NAMES Qt6 Qt5 REQUIRED COMPONENTS Widgets)
endif()
find_package(Qt${QT_VERSION_MAJOR} REQUIRED COMPONENTS Widgets)
set(QT_VERSION ${Qt${QT_VERSION_MAJOR}Widgets_VERSION})
message(STATUS "Building with Qt ${QT_VERSION}")
if(QT_VERSION_MAJOR EQUAL 5 AND QT_VERSION VERSION_LESS 5.15)
    message(FATAL_ERROR "Qt 5.15 or Qt 6 is required, found ${QT_VERSION}")
endif()

# The window and the sorting thread, shared by the program and the window test
add_library(sorting_visualization_gui STATIC
    src/visualization.cpp
    src/algorithms.cpp
    src/widget.ui
    include/visualization.h
    include/algorithms.h
    include/sorting_algorithms.h
)
target_include_directories(sorting_visualization_gui PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})
target_link_libraries(sorting_visualization_gui PUBLIC Qt::Widgets)

add_executable(SortingVisualization src/main.cpp)
target_link_libraries(SortingVisualization PRIVATE sorting_visualization_gui)

if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
    target_compile_options(sorting_visualization_gui PRIVATE -Wall -Wextra)
    target_compile_options(SortingVisualization PRIVATE -Wall -Wextra)
endif()

install(TARGETS SortingVisualization RUNTIME DESTINATION bin)

if(SORTING_BUILD_TESTS)
    enable_testing()

    # The algorithms on their own: no Qt and no display needed
    add_executable(sorting_algorithms_test test/sorting_algorithms_test.cpp)
    target_include_directories(sorting_algorithms_test PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
    add_test(NAME sorting_algorithms_test COMMAND sorting_algorithms_test)

    # The window, on Qt's offscreen platform
    find_package(Qt${QT_VERSION_MAJOR} REQUIRED COMPONENTS Test)
    add_executable(widget_test test/widget_test.cpp)
    target_link_libraries(widget_test PRIVATE sorting_visualization_gui Qt::Test)
    add_test(NAME widget_test COMMAND widget_test)
    set_tests_properties(widget_test PROPERTIES ENVIRONMENT "QT_QPA_PLATFORM=offscreen" TIMEOUT 300)

    foreach(target sorting_algorithms_test widget_test)
        if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
            target_compile_options(${target} PRIVATE -Wall -Wextra)
        endif()
    endforeach()
endif()
