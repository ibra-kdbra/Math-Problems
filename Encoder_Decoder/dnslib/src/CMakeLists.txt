cmake_minimum_required(VERSION 3.16...3.31)

project(DNSLIB LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 11)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

option(DNSLIB_SANITIZERS "Build with AddressSanitizer and UndefinedBehaviorSanitizer" OFF)
option(DNSLIB_FUZZER "Build the libFuzzer target fuzz_decode (needs clang; implies sanitizers)" OFF)
if(DNSLIB_FUZZER)
    if(NOT CMAKE_CXX_COMPILER_ID MATCHES "Clang")
        message(FATAL_ERROR "DNSLIB_FUZZER needs clang: cmake -DCMAKE_CXX_COMPILER=clang++ -DDNSLIB_FUZZER=ON ...")
    endif()
    set(DNSLIB_SANITIZERS ON)
    add_compile_options(-fsanitize=fuzzer-no-link)
endif()
if(DNSLIB_SANITIZERS)
    # UBSan findings abort, so a test or fuzz run fails on them
    add_compile_options(-fsanitize=address,undefined -fno-sanitize-recover=undefined -fno-omit-frame-pointer)
    add_link_options(-fsanitize=address,undefined)
endif()

add_library(dnslib buffer.cpp message.cpp rr.cpp qs.cpp)
target_include_directories(dnslib PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})
target_compile_options(dnslib PRIVATE -Wall)

add_executable(unittests unittests.cpp)
target_link_libraries(unittests dnslib)
# The tests use their own CHECK() macro, which stays active in every build type (unlike assert()).
target_compile_options(unittests PRIVATE -Werror -Wall -Wextra)

add_executable(fakesrv fakesrv.cpp)
target_link_libraries(fakesrv dnslib)

add_executable(fakecli fakecli.cpp)
target_link_libraries(fakecli dnslib)

# fuzz_replay runs the fuzz target over saved inputs (seeds and regression cases) without libFuzzer
add_executable(fuzz_replay fuzz_decode.cpp fuzz_replay.cpp)
target_link_libraries(fuzz_replay dnslib)
target_compile_options(fuzz_replay PRIVATE -Wall -Wextra)

if(DNSLIB_FUZZER)
    add_executable(fuzz_decode fuzz_decode.cpp)
    target_link_libraries(fuzz_decode dnslib)
    target_link_options(fuzz_decode PRIVATE -fsanitize=fuzzer)
endif()

enable_testing()
add_test(NAME unittests COMMAND unittests)
add_test(NAME fuzz_corpus COMMAND fuzz_replay ${CMAKE_CURRENT_SOURCE_DIR}/../fuzz/corpus)
