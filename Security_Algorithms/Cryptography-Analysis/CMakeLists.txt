cmake_minimum_required(VERSION 3.16)
project(cryptography_analysis C)

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

find_package(OpenSSL 3.0 REQUIRED)

# Timing, statistics and CSV output shared by every benchmark (see bench.h).
add_library(bench_common STATIC bench.c)
target_include_directories(bench_common PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})
target_link_libraries(bench_common PUBLIC OpenSSL::Crypto m)
target_compile_options(bench_common PUBLIC -Wall -Wextra)
# Only the OpenSSL 3 API: deprecated functions are not even declared.
target_compile_definitions(bench_common PUBLIC OPENSSL_API_COMPAT=30000 OPENSSL_NO_DEPRECATED)

# Classical schemes: OpenSSL only.
add_executable(RSA_analysis RSA/main.c RSA/rsa.c)
target_link_libraries(RSA_analysis PRIVATE bench_common)

add_executable(ECC_analysis ECC/main.c)
target_link_libraries(ECC_analysis PRIVATE bench_common)

set(BENCHMARKS RSA_analysis ECC_analysis)

# Post-quantum schemes: liboqs (https://github.com/open-quantum-safe/liboqs), tested with 0.16.0.
# Point CMake at an installed liboqs with -DCMAKE_PREFIX_PATH=<prefix>.
find_package(liboqs CONFIG QUIET)
if(liboqs_FOUND)
    add_executable(Kyber_analysis KEM/kyber.c KEM/kem.c)
    add_executable(NTRU_Prime_analysis KEM/ntru_prime.c KEM/kem.c)
    add_executable(FrodoKEM_analysis KEM/FrodoKEM.c KEM/kem.c)
    add_executable(BIKE_analysis KEM/BIKE.c KEM/kem.c)
    add_executable(Falcon_analysis Signature_Schemes/Falcon.c Signature_Schemes/signature.c)
    add_executable(CRYSTALS_Dilithium_analysis Signature_Schemes/CRYSTALS-Dilithium.c Signature_Schemes/signature.c)
    set(PQ_BENCHMARKS Kyber_analysis NTRU_Prime_analysis FrodoKEM_analysis BIKE_analysis
        Falcon_analysis CRYSTALS_Dilithium_analysis)
    foreach(target ${PQ_BENCHMARKS})
        target_link_libraries(${target} PRIVATE bench_common OQS::oqs)
    endforeach()
    list(APPEND BENCHMARKS ${PQ_BENCHMARKS})
else()
    message(WARNING
        "liboqs was not found, so only RSA_analysis and ECC_analysis will be built. "
        "Install liboqs and configure with -DCMAKE_PREFIX_PATH=<liboqs prefix> to build the post-quantum benchmarks.")
endif()

# Smoke tests: every benchmark runs two repetitions from a directory other than the build directory
# and must pass all of its correctness checks; with --inject-fault it must fail.
enable_testing()
set(TEST_RUN_DIR ${CMAKE_CURRENT_BINARY_DIR}/test-run)
file(MAKE_DIRECTORY ${TEST_RUN_DIR})
foreach(target ${BENCHMARKS})
    add_test(NAME ${target}_smoke COMMAND ${target} -n 2 -w 1 WORKING_DIRECTORY ${TEST_RUN_DIR})
    add_test(NAME ${target}_output_option
             COMMAND ${target} -n 1 -w 0 -o ${TEST_RUN_DIR}/${target}-option.csv)
    add_test(NAME ${target}_injected_fault COMMAND ${target} -n 1 -w 0 --inject-fault
             -o ${TEST_RUN_DIR}/${target}-fault.csv)
    set_tests_properties(${target}_injected_fault PROPERTIES WILL_FAIL TRUE)
endforeach()
