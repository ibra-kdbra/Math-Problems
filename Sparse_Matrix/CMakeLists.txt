cmake_minimum_required(VERSION 3.20)
project(sparse_matrix_math
	VERSION 2.0.0
	DESCRIPTION "Header-only sparse matrices with preconditioned Krylov solvers"
	LANGUAGES CXX)

option(SMM_WITH_MULTITHREADING "Run products, dot products and vector updates in parallel with oneTBB" ON)
option(SMM_WITH_TESTS "Build the tests (and the example program they run)" OFF)
option(SMM_WITH_EXAMPLES "Build the example program solve_mtx" OFF)
option(SMM_WITH_INSTALL "Generate the install target and the CMake package" OFF)
set(SMM_SCIPY_TESTS AUTO CACHE STRING
	"Compare against SciPy: AUTO (when Python can import numpy and scipy), ON (required) or OFF")
set_property(CACHE SMM_SCIPY_TESTS PROPERTY STRINGS AUTO ON OFF)

include(GNUInstallDirs)

add_library(sparse_matrix_math INTERFACE)
add_library(sparse_matrix_math::sparse_matrix_math ALIAS sparse_matrix_math)
target_compile_features(sparse_matrix_math INTERFACE cxx_std_17)
target_include_directories(sparse_matrix_math INTERFACE
	$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/include>
	$<INSTALL_INTERFACE:${CMAKE_INSTALL_INCLUDEDIR}>)

if(SMM_WITH_MULTITHREADING)
	find_package(TBB 2021.5 CONFIG QUIET)
	if(NOT TBB_FOUND)
		if(SMM_WITH_INSTALL)
			message(FATAL_ERROR
				"oneTBB was not found. Install it (apt install libtbb-dev) or configure with "
				"-DSMM_WITH_MULTITHREADING=OFF: an installed package cannot depend on a TBB built inside this tree.")
		endif()
		message(STATUS "oneTBB was not found: building oneTBB v2023.2.0 from source")
		include(FetchContent)
		set(TBB_TEST OFF CACHE BOOL "" FORCE)
		set(TBB_EXAMPLES OFF CACHE BOOL "" FORCE)
		set(TBB_STRICT OFF CACHE BOOL "" FORCE)
		set(TBB_INSTALL OFF CACHE BOOL "" FORCE)
		FetchContent_Declare(oneTBB
			GIT_REPOSITORY https://github.com/uxlfoundation/oneTBB.git
			GIT_TAG v2023.2.0
			GIT_SHALLOW TRUE)
		FetchContent_MakeAvailable(oneTBB)
	endif()
	target_link_libraries(sparse_matrix_math INTERFACE TBB::tbb)
	target_compile_definitions(sparse_matrix_math INTERFACE SMM_MULTITHREADING)
endif()

if(SMM_WITH_TESTS OR SMM_WITH_EXAMPLES)
	add_subdirectory(examples)
endif()

if(SMM_WITH_TESTS)
	enable_testing()
	add_subdirectory(tests)
endif()

if(SMM_WITH_INSTALL)
	include(CMakePackageConfigHelpers)
	set(SMM_PACKAGE_DIR "${CMAKE_INSTALL_LIBDIR}/cmake/sparse_matrix_math")
	install(TARGETS sparse_matrix_math EXPORT sparse_matrix_mathTargets)
	install(FILES include/sparse_matrix_math.h DESTINATION "${CMAKE_INSTALL_INCLUDEDIR}")
	install(DIRECTORY include/smm DESTINATION "${CMAKE_INSTALL_INCLUDEDIR}")
	install(EXPORT sparse_matrix_mathTargets
		NAMESPACE sparse_matrix_math::
		DESTINATION "${SMM_PACKAGE_DIR}")
	configure_package_config_file(cmake/sparse_matrix_mathConfig.cmake.in
		"${CMAKE_CURRENT_BINARY_DIR}/sparse_matrix_mathConfig.cmake"
		INSTALL_DESTINATION "${SMM_PACKAGE_DIR}")
	write_basic_package_version_file("${CMAKE_CURRENT_BINARY_DIR}/sparse_matrix_mathConfigVersion.cmake"
		COMPATIBILITY SameMajorVersion
		ARCH_INDEPENDENT)
	install(FILES
		"${CMAKE_CURRENT_BINARY_DIR}/sparse_matrix_mathConfig.cmake"
		"${CMAKE_CURRENT_BINARY_DIR}/sparse_matrix_mathConfigVersion.cmake"
		DESTINATION "${SMM_PACKAGE_DIR}")
endif()
