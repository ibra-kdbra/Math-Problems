# A separate project that uses the installed library. Built by tests/cmake/package_test.cmake.
cmake_minimum_required(VERSION 3.20)
project(sparse_matrix_math_consumer CXX)

find_package(sparse_matrix_math 2.0 CONFIG REQUIRED)

add_executable(consumer consumer.cpp)
target_link_libraries(consumer PRIVATE sparse_matrix_math::sparse_matrix_math)
if(EXPECT_MULTITHREADING)
	target_compile_definitions(consumer PRIVATE EXPECT_MULTITHREADING)
endif()
