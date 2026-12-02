cmake_minimum_required(VERSION 3.16)

project(NumberTheoryGUI VERSION 1.0.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Find Qt6 packages
find_package(Qt6 REQUIRED COMPONENTS Core Concurrent Gui Quick Qml Test)

# Enable Qt6 automoc and autorcc
set(CMAKE_AUTOMOC ON)
set(CMAKE_AUTORCC ON)

# Add executable
add_executable(${PROJECT_NAME}
    src/main.cpp
    src/core/NumberTheoryEngine.cpp
    src/core/NumberTheoryEngine.h
    src/core/AlgorithmResult.cpp
    src/core/AlgorithmResult.h
    resources/resources.qrc
)

# Engine tests (QtTest), run with ctest
enable_testing()
add_executable(test_engine
    tests/test_engine.cpp
    src/core/NumberTheoryEngine.cpp
    src/core/NumberTheoryEngine.h
    src/core/AlgorithmResult.cpp
    src/core/AlgorithmResult.h
)
target_include_directories(test_engine PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/src ${CMAKE_CURRENT_SOURCE_DIR}/src/core)
target_link_libraries(test_engine PRIVATE Qt6::Core Qt6::Concurrent Qt6::Gui Qt6::Test)
add_test(NAME engine COMMAND test_engine)
# The export test renders a PDF, which needs a QGuiApplication; the offscreen platform needs no display.
set_tests_properties(engine PROPERTIES ENVIRONMENT QT_QPA_PLATFORM=offscreen)

# Standalone algorithm programs (algorithms/) with sample-I/O tests; they do not need Qt.
option(NUMBER_THEORY_ALGORITHMS "Build the programs in algorithms/ and their sample-I/O tests" ON)
if(NUMBER_THEORY_ALGORITHMS)
    add_subdirectory(algorithms)
endif()

# Include directories
target_include_directories(${PROJECT_NAME} PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}/src
    ${CMAKE_CURRENT_SOURCE_DIR}/src/core
)

# Link Qt6 libraries
target_link_libraries(${PROJECT_NAME} PRIVATE
    Qt6::Core
    Qt6::Concurrent
    Qt6::Gui
    Qt6::Quick
    Qt6::Qml
)

# Set compiler warnings
foreach(target ${PROJECT_NAME} test_engine)
    if(MSVC)
        target_compile_options(${target} PRIVATE /W4)
    else()
        target_compile_options(${target} PRIVATE -Wall -Wextra -Wpedantic)
    endif()
endforeach()

# Install targets
include(GNUInstallDirs)
install(TARGETS ${PROJECT_NAME}
    BUNDLE DESTINATION .
    LIBRARY DESTINATION ${CMAKE_INSTALL_LIBDIR}
    RUNTIME DESTINATION ${CMAKE_INSTALL_BINDIR}
)

# CPack configuration for packaging
set(CPACK_PACKAGE_NAME ${PROJECT_NAME})
set(CPACK_PACKAGE_VERSION ${PROJECT_VERSION})
set(CPACK_PACKAGE_DESCRIPTION_SUMMARY "Educational Number Theory GUI Application")
set(CPACK_PACKAGE_VENDOR "Number Theory Project")
include(CPack)
