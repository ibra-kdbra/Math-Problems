# Installs the library into a scratch prefix and builds and runs a project which finds it with
# find_package(sparse_matrix_math CONFIG REQUIRED).
# Usage: cmake -DSMM_SOURCE_DIR=... -DWORK_DIR=... -DSMM_WITH_MULTITHREADING=ON|OFF -P run_package_test.cmake
foreach(var SMM_SOURCE_DIR WORK_DIR SMM_WITH_MULTITHREADING)
	if(NOT DEFINED ${var})
		message(FATAL_ERROR "${var} is not set")
	endif()
endforeach()

set(prefix "${WORK_DIR}/prefix")
file(REMOVE_RECURSE "${WORK_DIR}")

function(run)
	execute_process(COMMAND ${ARGV} RESULT_VARIABLE result)
	if(NOT result EQUAL 0)
		message(FATAL_ERROR "Command failed (${result}): ${ARGV}")
	endif()
endfunction()

run(${CMAKE_COMMAND} -S "${SMM_SOURCE_DIR}" -B "${WORK_DIR}/library"
	-DSMM_WITH_INSTALL=ON -DSMM_WITH_TESTS=OFF -DSMM_WITH_MULTITHREADING=${SMM_WITH_MULTITHREADING}
	-DCMAKE_INSTALL_PREFIX=${prefix})
run(${CMAKE_COMMAND} --install "${WORK_DIR}/library")
run(${CMAKE_COMMAND} -S "${SMM_SOURCE_DIR}/test/package" -B "${WORK_DIR}/consumer"
	-DCMAKE_PREFIX_PATH=${prefix} -DCMAKE_BUILD_TYPE=Release)
run(${CMAKE_COMMAND} --build "${WORK_DIR}/consumer")
run("${WORK_DIR}/consumer/consumer")
