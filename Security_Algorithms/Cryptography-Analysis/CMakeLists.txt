cmake_minimum_required(VERSION 3.16)
project(cryptography_analysis C)

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)

find_package(OpenSSL REQUIRED)

# Timing, memory and CSV helpers shared by every benchmark.
add_library(bench_common STATIC measure_performance.c utils.c)
target_include_directories(bench_common PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})
target_link_libraries(bench_common PUBLIC OpenSSL::SSL OpenSSL::Crypto)

# Classical schemes: OpenSSL only.
add_executable(RSA_analysis RSA/main.c RSA/rsa.c)
target_link_libraries(RSA_analysis PRIVATE bench_common)

add_executable(ECC_analysis ECC/main.c)
target_link_libraries(ECC_analysis PRIVATE bench_common)

# Post-quantum schemes: liboqs (https://github.com/open-quantum-safe/liboqs).
# Point CMake at an installed liboqs with -DCMAKE_PREFIX_PATH=<prefix>.
find_package(liboqs CONFIG QUIET)
if(liboqs_FOUND)
    add_executable(Kyber_analysis KEM/kyber.c KEM/kem.c)
    add_executable(NTRU_analysis KEM/NTRU.c KEM/kem.c)
    add_executable(FrodoKEM_analysis KEM/FrodoKEM.c KEM/kem.c)
    add_executable(BIKE_analysis KEM/BIKE.c KEM/kem.c)
    foreach(target Kyber_analysis NTRU_analysis FrodoKEM_analysis BIKE_analysis)
        target_link_libraries(${target} PRIVATE bench_common OQS::oqs)
    endforeach()

    add_executable(Falcon_analysis Signature_Schemes/Falcon.c Signature_Schemes/signature.c)
    target_link_libraries(Falcon_analysis PRIVATE bench_common OQS::oqs)

    add_executable(CRYSTALS_Dilithium_analysis Signature_Schemes/CRYSTALS-Dilithium.c Signature_Schemes/signature.c)
    target_link_libraries(CRYSTALS_Dilithium_analysis PRIVATE bench_common OQS::oqs)
else()
    message(WARNING
        "liboqs was not found, so only RSA_analysis and ECC_analysis will be built. "
        "Install liboqs and configure with -DCMAKE_PREFIX_PATH=<liboqs prefix> to build the post-quantum benchmarks.")
endif()
