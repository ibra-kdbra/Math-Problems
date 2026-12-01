project(sparse_matrixmath_test)

enable_testing()

set(SRC
	./cpp/triplet.cpp
	./cpp/csr.cpp
    ./cpp/cg.cpp
    ./cpp/cgsquared.cpp
    ./cpp/bicgstab.cpp
    ./cpp/bicgsymmetric.cpp
    ./cpp/solver_status.cpp
)

SET(HEADERS
    include/test_common.h
)
add_executable(${PROJECT_NAME} ${SRC} ${HEADERS})
target_link_libraries(${PROJECT_NAME} doctest::doctest sparse_matrix_math)
target_compile_definitions(${PROJECT_NAME} PRIVATE ASSET_PATH="${CMAKE_CURRENT_SOURCE_DIR}/assets/")
target_include_directories(${PROJECT_NAME} PRIVATE include)
doctest_discover_tests(${PROJECT_NAME})

# Copy runtime DLLs next to the test executable. Only Windows needs (and has) them; on other
# platforms the list is empty and 'cmake -E copy' would fail.
if(WIN32)
    add_custom_command(TARGET 
        ${PROJECT_NAME} PRE_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy $<TARGET_RUNTIME_DLLS:${PROJECT_NAME}> $<TARGET_FILE_DIR:${PROJECT_NAME}>
        COMMAND_EXPAND_LISTS
    )
endif()
# Install the library and use it from another project through find_package, with and without TBB
foreach(multithreading ON OFF)
    add_test(
        NAME "Installed package works with find_package (SMM_WITH_MULTITHREADING=${multithreading})"
        COMMAND ${CMAKE_COMMAND}
            -DSMM_SOURCE_DIR=${sparse_matrix_math_SOURCE_DIR}
            -DWORK_DIR=${CMAKE_CURRENT_BINARY_DIR}/package_test_${multithreading}
            -DSMM_WITH_MULTITHREADING=${multithreading}
            -P ${CMAKE_CURRENT_SOURCE_DIR}/package/run_package_test.cmake
    )
endforeach()

# Every C++ example in README.md must compile without warnings and run successfully
add_test(
    NAME "README examples compile and run"
    COMMAND ${CMAKE_COMMAND}
        -DSMM_SOURCE_DIR=${sparse_matrix_math_SOURCE_DIR}
        -DWORK_DIR=${CMAKE_CURRENT_BINARY_DIR}/readme_test
        -DSMM_WITH_MULTITHREADING=${SMM_WITH_MULTITHREADING}
        -P ${CMAKE_CURRENT_SOURCE_DIR}/readme/run_readme_test.cmake
)
