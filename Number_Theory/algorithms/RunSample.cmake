# Runs one algorithm program on a sample input and compares its output with the expected output.
#   cmake -DPROGRAM=<executable> -DINPUT=<case>.in -DEXPECTED=<case>.expected -P RunSample.cmake
# Trailing spaces at the ends of lines and trailing empty lines are ignored; everything else must match.

foreach(var PROGRAM INPUT EXPECTED)
  if(NOT DEFINED ${var})
    message(FATAL_ERROR "RunSample.cmake: ${var} is not set")
  endif()
endforeach()

execute_process(
  COMMAND "${PROGRAM}"
  INPUT_FILE "${INPUT}"
  OUTPUT_VARIABLE actual
  ERROR_VARIABLE errors
  RESULT_VARIABLE status
  TIMEOUT 300)

if(NOT status EQUAL 0)
  message(FATAL_ERROR "${PROGRAM} < ${INPUT} exited with status ${status}\n${errors}")
endif()

file(READ "${EXPECTED}" expected)

function(normalise text out)
  string(REPLACE "\r" "" text "${text}")
  string(REGEX REPLACE "[ \t]+\n" "\n" text "${text}")
  string(REGEX REPLACE "[ \t\n]+$" "" text "${text}")
  set(${out} "${text}" PARENT_SCOPE)
endfunction()

normalise("${actual}" actual)
normalise("${expected}" expected)

if(NOT actual STREQUAL expected)
  message(FATAL_ERROR "output of ${PROGRAM} < ${INPUT} differs from ${EXPECTED}\n"
                      "--- expected\n${expected}\n--- actual\n${actual}\n${errors}")
endif()
