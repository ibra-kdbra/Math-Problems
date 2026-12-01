# dnslib: DNS message encoding and decoding, with an example UDP server and tools.
#
#   cmake -S src -B build && cmake --build build && ctest --test-dir build
#
# Options:
#   -DDNSLIB_SANITIZERS=ON  build everything with AddressSanitizer and UndefinedBehaviorSanitizer
#   -DDNSLIB_FUZZER=ON      also build the libFuzzer target fuzz_decode (needs clang)
cmake_minimum_required(VERSION 3.16...3.31)
project(dnslib VERSION 2.0.0 LANGUAGES CXX)

option(DNSLIB_SANITIZERS "Build with AddressSanitizer and UndefinedBehaviorSanitizer" OFF)
option(DNSLIB_FUZZER "Build the libFuzzer target fuzz_decode (clang only)" OFF)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE RelWithDebInfo CACHE STRING "Build type" FORCE)
endif()

get_filename_component(DNSLIB_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/.." ABSOLUTE)
set(DNSLIB_WARNINGS -Wall -Wextra -Wpedantic -Wshadow -Wconversion -Wnon-virtual-dtor -Wold-style-cast)

if(DNSLIB_SANITIZERS OR DNSLIB_FUZZER)
  add_compile_options(-fsanitize=address,undefined -fno-sanitize-recover=all -fno-omit-frame-pointer)
  add_link_options(-fsanitize=address,undefined)
endif()
if(DNSLIB_FUZZER)
  if(NOT CMAKE_CXX_COMPILER_ID MATCHES "Clang")
    message(FATAL_ERROR "DNSLIB_FUZZER needs clang: add -DCMAKE_CXX_COMPILER=clang++")
  endif()
  # coverage instrumentation everywhere; only fuzz_decode links the libFuzzer driver
  add_compile_options(-fsanitize=fuzzer-no-link)
endif()

# --- the library ------------------------------------------------------------------------------
add_library(dns STATIC
  dns/message.cpp
  dns/name.cpp
  dns/rdata.cpp
  dns/tcp.cpp
  dns/types.cpp
  dns/wire.cpp)
target_include_directories(dns PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}")
target_compile_options(dns PRIVATE ${DNSLIB_WARNINGS})

# --- programs ---------------------------------------------------------------------------------
add_executable(fakesrv tools/fakesrv.cpp tools/responder.cpp)
add_executable(dnsq tools/dnsq.cpp)
add_executable(dnsdump tools/dnsdump.cpp)
add_executable(dnsbench tools/dnsbench.cpp)
foreach(program fakesrv dnsq dnsdump dnsbench)
  target_link_libraries(${program} PRIVATE dns)
  target_compile_options(${program} PRIVATE ${DNSLIB_WARNINGS})
endforeach()

# --- alternative names -------------------------------------------------------------------------
# `fakecli` (the query client) is dnsq, `unittests` the unit test program and `fuzz_replay` the
# corpus replay program. Each name is a build target and a link next to the real binary.
function(dnslib_alias alias target)
  add_custom_target(${alias} ALL DEPENDS ${target}
    COMMAND "${CMAKE_COMMAND}" -E create_symlink "$<TARGET_FILE_NAME:${target}>" "$<TARGET_FILE_DIR:${target}>/${alias}"
    COMMENT "Linking ${alias} -> ${target}"
    VERBATIM)
endfunction()

# --- tests ------------------------------------------------------------------------------------
add_library(dns_roundtrip STATIC "${DNSLIB_ROOT}/fuzz/roundtrip.cpp")
target_include_directories(dns_roundtrip PUBLIC "${DNSLIB_ROOT}/fuzz")
target_link_libraries(dns_roundtrip PUBLIC dns)

add_executable(unit_tests "${DNSLIB_ROOT}/tests/unit_tests.cpp" tools/responder.cpp)
add_executable(corpus_replay "${DNSLIB_ROOT}/fuzz/corpus_replay.cpp")
target_link_libraries(unit_tests PRIVATE dns dns_roundtrip)
target_link_libraries(corpus_replay PRIVATE dns_roundtrip)
foreach(program unit_tests corpus_replay dns_roundtrip)
  target_compile_options(${program} PRIVATE ${DNSLIB_WARNINGS})
endforeach()

if(DNSLIB_FUZZER)
  add_executable(fuzz_decode "${DNSLIB_ROOT}/fuzz/fuzz_decode.cpp")
  target_link_libraries(fuzz_decode PRIVATE dns_roundtrip)
  target_link_options(fuzz_decode PRIVATE -fsanitize=fuzzer)
endif()

dnslib_alias(fakecli dnsq)
dnslib_alias(unittests unit_tests)
dnslib_alias(fuzz_replay corpus_replay)

# --- installation -------------------------------------------------------------------------------
include(GNUInstallDirs)
install(TARGETS dns ARCHIVE DESTINATION "${CMAKE_INSTALL_LIBDIR}")
install(DIRECTORY dns/ DESTINATION "${CMAKE_INSTALL_INCLUDEDIR}/dns" FILES_MATCHING PATTERN "*.h")
install(TARGETS fakesrv dnsq dnsdump RUNTIME DESTINATION "${CMAKE_INSTALL_BINDIR}")

enable_testing()
add_test(NAME unit_tests COMMAND unit_tests)
add_test(NAME fuzz_corpus COMMAND corpus_replay "${DNSLIB_ROOT}/fuzz/corpus")

find_program(BASH_PROGRAM bash)
if(BASH_PROGRAM)
  add_test(NAME udp_server
           COMMAND "${BASH_PROGRAM}" "${DNSLIB_ROOT}/tests/udp_smoke.sh" $<TARGET_FILE:fakesrv> $<TARGET_FILE:dnsq>)
  set_tests_properties(udp_server PROPERTIES TIMEOUT 60)
endif()

# Cross-check against dnspython when it is installed (pip install -r tests/requirements.txt).
find_package(Python3 COMPONENTS Interpreter QUIET)
if(Python3_Interpreter_FOUND)
  execute_process(COMMAND "${Python3_EXECUTABLE}" -c "import dns.message"
                  RESULT_VARIABLE DNSLIB_HAVE_DNSPYTHON OUTPUT_QUIET ERROR_QUIET)
  if(DNSLIB_HAVE_DNSPYTHON EQUAL 0)
    add_test(NAME dnspython_crosscheck
             COMMAND "${Python3_EXECUTABLE}" "${DNSLIB_ROOT}/tests/crosscheck.py"
                     --dnsdump $<TARGET_FILE:dnsdump> --fakesrv $<TARGET_FILE:fakesrv>)
    set_tests_properties(dnspython_crosscheck PROPERTIES TIMEOUT 300)
  else()
    message(STATUS "dnspython not found: the dnspython_crosscheck test is skipped")
  endif()
endif()
