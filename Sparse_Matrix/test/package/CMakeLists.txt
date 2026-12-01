# A project which uses the installed library through find_package. Built by run_package_test.cmake.
cmake_minimum_required(VERSION 3.24.0)
project(sparse_matrix_math_consumer CXX)

find_package(sparse_matrix_math CONFIG REQUIRED)

add_executable(consumer main.cpp)
target_link_libraries(consumer PRIVATE sparse_matrix_math::sparse_matrix_math)
