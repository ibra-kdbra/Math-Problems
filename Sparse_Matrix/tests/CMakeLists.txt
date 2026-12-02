if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
	set(SMM_TEST_WARNINGS -Wall -Wextra -Wpedantic -Werror)
elseif(MSVC)
	set(SMM_TEST_WARNINGS /W4 /WX)
endif()

function(smm_test_target name source)
	add_executable(${name} ${source})
	target_compile_options(${name} PRIVATE ${SMM_TEST_WARNINGS})
	target_compile_definitions(${name} PRIVATE
		SMM_TEST_OUTPUT_DIR="${CMAKE_CURRENT_BINARY_DIR}"
		SMM_DATA_DIR="${PROJECT_SOURCE_DIR}/data")
	add_test(NAME ${name} COMMAND ${name})
endfunction()

# Unit tests, built against the library target (multithreaded when SMM_WITH_MULTITHREADING is ON)
foreach(name test_matrices test_matrix_io test_preconditioners test_solvers test_status)
	smm_test_target(${name} ${name}.cpp)
	target_link_libraries(${name} PRIVATE sparse_matrix_math)
endforeach()

if(SMM_WITH_MULTITHREADING)
	smm_test_target(test_parallel test_parallel.cpp)
	target_link_libraries(test_parallel PRIVATE sparse_matrix_math)
	# The solver tests once more without SMM_MULTITHREADING, from the bare headers
	smm_test_target(test_solvers_sequential test_solvers.cpp)
	target_include_directories(test_solvers_sequential PRIVATE "${PROJECT_SOURCE_DIR}/include")
	target_compile_features(test_solvers_sequential PRIVATE cxx_std_17)
endif()

# The example program on the matrices in data/ (exit status 0 means SUCCESS)
add_test(NAME solve_mtx_poisson_cg_ic0
	COMMAND solve_mtx "${PROJECT_SOURCE_DIR}/data/poisson2d_20.mtx" --solver cg --precond ic0)
add_test(NAME solve_mtx_convdiff_bicgstab_ilu0
	COMMAND solve_mtx "${PROJECT_SOURCE_DIR}/data/convdiff2d_20.mtx" --solver bicgstab --precond ilu0)
add_test(NAME solve_mtx_convdiff_float_cgs_sgs
	COMMAND solve_mtx "${PROJECT_SOURCE_DIR}/data/convdiff2d_20.mtx" --float --solver cgs --precond sgs)
add_test(NAME solve_mtx_iteration_limit
	COMMAND solve_mtx "${PROJECT_SOURCE_DIR}/data/poisson2d_20.mtx" --max-iter 3)
set_tests_properties(solve_mtx_iteration_limit PROPERTIES WILL_FAIL TRUE)
add_test(NAME solve_mtx_rejects_an_unknown_solver
	COMMAND solve_mtx "${PROJECT_SOURCE_DIR}/data/poisson2d_20.mtx" --solver gmres)
set_tests_properties(solve_mtx_rejects_an_unknown_solver PROPERTIES WILL_FAIL TRUE)

# Settings handed to the nested CMake runs below, so they use the same compiler and find the same TBB
set(SMM_NESTED_ARGS
	-DSOURCE_DIR=${PROJECT_SOURCE_DIR}
	-DCXX_COMPILER=${CMAKE_CXX_COMPILER}
	-DGENERATOR=${CMAKE_GENERATOR})
if(TBB_DIR)
	list(APPEND SMM_NESTED_ARGS -DTBB_DIR=${TBB_DIR})
endif()

# Every ```cpp block of README.md is a complete program: it must compile without warnings and exit with 0
add_test(NAME readme_examples
	COMMAND ${CMAKE_COMMAND} ${SMM_NESTED_ARGS}
		-DWORK_DIR=${CMAKE_CURRENT_BINARY_DIR}/readme_examples
		-DMULTITHREADING=${SMM_WITH_MULTITHREADING}
		-P ${CMAKE_CURRENT_SOURCE_DIR}/cmake/readme_examples.cmake)

# Install the package into a scratch prefix and use it from another project with find_package. The
# multithreaded variant needs an installed TBB (one built from source here cannot be installed with it).
set(SMM_PACKAGE_VARIANTS OFF)
if(SMM_WITH_MULTITHREADING AND TBB_DIR)
	list(APPEND SMM_PACKAGE_VARIANTS ON)
endif()
foreach(multithreading IN LISTS SMM_PACKAGE_VARIANTS)
	add_test(NAME installed_package_multithreading_${multithreading}
		COMMAND ${CMAKE_COMMAND} ${SMM_NESTED_ARGS}
			-DWORK_DIR=${CMAKE_CURRENT_BINARY_DIR}/package_${multithreading}
			-DMULTITHREADING=${multithreading}
			-P ${CMAKE_CURRENT_SOURCE_DIR}/cmake/package_test.cmake)
endforeach()

# Comparison with SciPy (scipy.sparse.linalg, scipy.io): needs a Python with numpy and scipy
if(NOT SMM_SCIPY_TESTS STREQUAL "OFF")
	find_package(Python3 COMPONENTS Interpreter)
	set(SMM_HAVE_SCIPY FALSE)
	if(Python3_Interpreter_FOUND)
		execute_process(COMMAND ${Python3_EXECUTABLE} -c "import numpy, scipy"
			RESULT_VARIABLE SMM_SCIPY_IMPORT OUTPUT_QUIET ERROR_QUIET)
		if(SMM_SCIPY_IMPORT EQUAL 0)
			set(SMM_HAVE_SCIPY TRUE)
		endif()
	endif()
	if(SMM_HAVE_SCIPY)
		add_executable(smm_probe scipy/smm_probe.cpp)
		target_link_libraries(smm_probe PRIVATE sparse_matrix_math)
		target_compile_options(smm_probe PRIVATE ${SMM_TEST_WARNINGS})
		add_test(NAME scipy_comparison
			COMMAND ${Python3_EXECUTABLE} ${CMAKE_CURRENT_SOURCE_DIR}/scipy/compare_with_scipy.py
				--probe $<TARGET_FILE:smm_probe>
				--solve-mtx $<TARGET_FILE:solve_mtx>
				--data ${PROJECT_SOURCE_DIR}/data
				--work ${CMAKE_CURRENT_BINARY_DIR}/scipy_work)
		message(STATUS "SciPy comparison enabled (${Python3_EXECUTABLE})")
	elseif(SMM_SCIPY_TESTS STREQUAL "ON")
		message(FATAL_ERROR "SMM_SCIPY_TESTS=ON but no Python with numpy and scipy was found "
			"(pip install -r tests/scipy/requirements.txt, then pass -DPython3_EXECUTABLE=...)")
	else()
		message(STATUS "SciPy comparison skipped: no Python with numpy and scipy")
	endif()
endif()
