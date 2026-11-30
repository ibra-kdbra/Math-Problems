cmake_minimum_required(VERSION 3.16...3.31)

project(DNSLIB LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 11)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

option(DNSLIB_SANITIZERS "Build with AddressSanitizer and UndefinedBehaviorSanitizer" OFF)
if(DNSLIB_SANITIZERS)
    add_compile_options(-fsanitize=address,undefined -fno-omit-frame-pointer)
    add_link_options(-fsanitize=address,undefined)
endif()

add_library(dnslib buffer.cpp message.cpp rr.cpp qs.cpp)
target_include_directories(dnslib PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})
target_compile_options(dnslib PRIVATE -Wall)

add_executable(unittests unittests.cpp)
target_link_libraries(unittests dnslib)
# The tests use assert(), so keep it enabled in every build type.
target_compile_options(unittests PRIVATE -Werror -Wall -Wextra -UNDEBUG)

add_executable(fakesrv fakesrv.cpp)
target_link_libraries(fakesrv dnslib)

add_executable(fakecli fakecli.cpp)
target_link_libraries(fakecli dnslib)

enable_testing()
add_test(NAME unittests COMMAND unittests)
