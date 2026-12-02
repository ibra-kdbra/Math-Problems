# Installs the library into a scratch prefix, checks the installed files, then configures, builds and runs
# tests/package (a separate project that uses find_package(sparse_matrix_math)).
#
#   cmake -DSOURCE_DIR=... -DWORK_DIR=... -DMULTITHREADING=ON|OFF [-DCXX_COMPILER=...] [-DGENERATOR=...]
#         [-DTBB_DIR=...] -P package_test.cmake
cmake_minimum_required(VERSION 3.20)

foreach(required SOURCE_DIR WORK_DIR MULTITHREADING)
	if(NOT DEFINED ${required})
		message(FATAL_ERROR "package_test.cmake: ${required} is not set")
	endif()
endforeach()

file(REMOVE_RECURSE "${WORK_DIR}")
set(prefix "${WORK_DIR}/prefix")
set(common -DCMAKE_BUILD_TYPE=Release)
if(CXX_COMPILER)
	list(APPEND common "-DCMAKE_CXX_COMPILER=${CXX_COMPILER}")
endif()
if(GENERATOR)
	list(APPEND common -G "${GENERATOR}")
endif()
if(TBB_DIR)
	list(APPEND common "-DTBB_DIR=${TBB_DIR}")
endif()

function(run)
	execute_process(COMMAND ${ARGV} RESULT_VARIABLE status)
	if(NOT status EQUAL 0)
		message(FATAL_ERROR "failed (${status}): ${ARGV}")
	endif()
endfunction()

run("${CMAKE_COMMAND}" -S "${SOURCE_DIR}" -B "${WORK_DIR}/library" ${common}
	-DSMM_WITH_INSTALL=ON -DSMM_WITH_TESTS=OFF -DSMM_WITH_EXAMPLES=OFF
	-DSMM_WITH_MULTITHREADING=${MULTITHREADING} "-DCMAKE_INSTALL_PREFIX=${prefix}")
run("${CMAKE_COMMAND}" --install "${WORK_DIR}/library" --config Release)

file(GLOB_RECURSE config "${prefix}/*/sparse_matrix_mathConfig.cmake")
foreach(expected "${prefix}/include/sparse_matrix_math.h" "${prefix}/include/smm/solvers.h" "${config}")
	if(NOT EXISTS "${expected}")
		message(FATAL_ERROR "not installed: ${expected}")
	endif()
endforeach()

run("${CMAKE_COMMAND}" -S "${SOURCE_DIR}/tests/package" -B "${WORK_DIR}/consumer" ${common}
	"-DCMAKE_PREFIX_PATH=${prefix}" -DEXPECT_MULTITHREADING=${MULTITHREADING})
run("${CMAKE_COMMAND}" --build "${WORK_DIR}/consumer" --config Release)
file(GLOB consumer "${WORK_DIR}/consumer/consumer" "${WORK_DIR}/consumer/Release/consumer.exe" "${WORK_DIR}/consumer/consumer.exe")
run(${consumer})
