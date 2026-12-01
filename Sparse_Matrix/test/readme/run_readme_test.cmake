# Compiles every ```cpp block of README.md as a separate program and runs it from the library's source
# directory. Each block must be a complete program which returns 0 on success.
# Usage: cmake -DSMM_SOURCE_DIR=... -DWORK_DIR=... -DSMM_WITH_MULTITHREADING=ON|OFF -P run_readme_test.cmake
foreach(var SMM_SOURCE_DIR WORK_DIR SMM_WITH_MULTITHREADING)
	if(NOT DEFINED ${var})
		message(FATAL_ERROR "${var} is not set")
	endif()
endforeach()

file(REMOVE_RECURSE "${WORK_DIR}")
file(MAKE_DIRECTORY "${WORK_DIR}")
file(READ "${SMM_SOURCE_DIR}/README.md" readme)
# Semicolons would split the CMake list of matches, so they are swapped out while extracting
string(REPLACE ";" "@SEMICOLON@" readme "${readme}")
string(REGEX MATCHALL "```cpp\n[^`]*```" blocks "${readme}")
list(LENGTH blocks count)
if(count EQUAL 0)
	message(FATAL_ERROR "No C++ blocks found in README.md")
endif()

set(targets "")
set(index 0)
foreach(block IN LISTS blocks)
	string(REGEX REPLACE "^```cpp\n" "" block "${block}")
	string(REGEX REPLACE "```$" "" block "${block}")
	string(REPLACE "@SEMICOLON@" ";" block "${block}")
	file(WRITE "${WORK_DIR}/snippet_${index}.cpp" "${block}")
	list(APPEND targets "snippet_${index}")
	math(EXPR index "${index} + 1")
endforeach()

file(WRITE "${WORK_DIR}/CMakeLists.txt" "
cmake_minimum_required(VERSION 3.24.0)
project(readme_snippets CXX)
add_subdirectory(\"${SMM_SOURCE_DIR}\" sparse_matrix_math)
foreach(target ${targets})
	add_executable(\${target} \${target}.cpp)
	target_link_libraries(\${target} PRIVATE sparse_matrix_math)
	if(CMAKE_CXX_COMPILER_ID MATCHES \"GNU|Clang\")
		target_compile_options(\${target} PRIVATE -Wall -Wextra -Werror)
	endif()
endforeach()
")

function(run)
	execute_process(COMMAND ${ARGV} WORKING_DIRECTORY "${SMM_SOURCE_DIR}" RESULT_VARIABLE result)
	if(NOT result EQUAL 0)
		message(FATAL_ERROR "Command failed (${result}): ${ARGV}")
	endif()
endfunction()

run(${CMAKE_COMMAND} -S "${WORK_DIR}" -B "${WORK_DIR}/build" -DCMAKE_BUILD_TYPE=Release
	-DSMM_WITH_TESTS=OFF -DSMM_WITH_MULTITHREADING=${SMM_WITH_MULTITHREADING})
run(${CMAKE_COMMAND} --build "${WORK_DIR}/build")
foreach(target IN LISTS targets)
	message(STATUS "Running README example ${target}")
	run("${WORK_DIR}/build/${target}")
endforeach()
message(STATUS "${count} README examples compiled and ran")
