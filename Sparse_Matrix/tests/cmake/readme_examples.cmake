# Extracts every ```cpp block of README.md into its own source file, builds them all against the library
# with warnings as errors, and runs each one from the library's directory (so relative paths such as
# data/poisson2d_20.mtx resolve). Every block must be a complete program that exits with status 0.
#
#   cmake -DSOURCE_DIR=... -DWORK_DIR=... -DMULTITHREADING=ON|OFF [-DCXX_COMPILER=...] [-DGENERATOR=...]
#         [-DTBB_DIR=...] -P readme_examples.cmake
cmake_minimum_required(VERSION 3.20)

foreach(required SOURCE_DIR WORK_DIR MULTITHREADING)
	if(NOT DEFINED ${required})
		message(FATAL_ERROR "readme_examples.cmake: ${required} is not set")
	endif()
endforeach()

file(REMOVE_RECURSE "${WORK_DIR}")
file(MAKE_DIRECTORY "${WORK_DIR}")
file(READ "${SOURCE_DIR}/README.md" text)

# Walk through the text with string(FIND): the code is never turned into a CMake list, so its semicolons
# survive untouched.
set(programs "")
set(index 0)
while(TRUE)
	string(FIND "${text}" "```cpp\n" start)
	if(start EQUAL -1)
		break()
	endif()
	math(EXPR start "${start} + 7")
	string(SUBSTRING "${text}" ${start} -1 text)
	string(FIND "${text}" "\n```" stop)
	if(stop EQUAL -1)
		message(FATAL_ERROR "README.md: a ```cpp block is not closed")
	endif()
	math(EXPR length "${stop} + 1")
	string(SUBSTRING "${text}" 0 ${length} code)
	string(SUBSTRING "${text}" ${length} -1 text)
	file(WRITE "${WORK_DIR}/readme_example_${index}.cpp" "${code}")
	list(APPEND programs readme_example_${index})
	math(EXPR index "${index} + 1")
endwhile()
if(index EQUAL 0)
	message(FATAL_ERROR "README.md has no ```cpp blocks")
endif()

file(WRITE "${WORK_DIR}/CMakeLists.txt" "cmake_minimum_required(VERSION 3.20)
project(readme_examples CXX)
add_subdirectory(\"${SOURCE_DIR}\" sparse_matrix_math)
foreach(program ${programs})
	add_executable(\${program} \${program}.cpp)
	target_link_libraries(\${program} PRIVATE sparse_matrix_math)
	if(CMAKE_CXX_COMPILER_ID MATCHES \"GNU|Clang\")
		target_compile_options(\${program} PRIVATE -Wall -Wextra -Wpedantic -Werror)
	endif()
endforeach()
")

set(configure "${CMAKE_COMMAND}" -S "${WORK_DIR}" -B "${WORK_DIR}/build" -DCMAKE_BUILD_TYPE=Release
	-DSMM_WITH_MULTITHREADING=${MULTITHREADING})
if(CXX_COMPILER)
	list(APPEND configure "-DCMAKE_CXX_COMPILER=${CXX_COMPILER}")
endif()
if(GENERATOR)
	list(APPEND configure -G "${GENERATOR}")
endif()
if(TBB_DIR)
	list(APPEND configure "-DTBB_DIR=${TBB_DIR}")
endif()

function(run)
	execute_process(COMMAND ${ARGV} WORKING_DIRECTORY "${SOURCE_DIR}" RESULT_VARIABLE status)
	if(NOT status EQUAL 0)
		message(FATAL_ERROR "failed (${status}): ${ARGV}")
	endif()
endfunction()

run(${configure})
run("${CMAKE_COMMAND}" --build "${WORK_DIR}/build" --config Release)
foreach(program IN LISTS programs)
	file(GLOB executable "${WORK_DIR}/build/${program}" "${WORK_DIR}/build/Release/${program}.exe" "${WORK_DIR}/build/${program}.exe")
	message(STATUS "running ${program}")
	run(${executable})
endforeach()
message(STATUS "${index} README examples built and ran")
