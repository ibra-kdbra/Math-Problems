@echo off
rem Starts Particle Life and keeps this console window for messages (use Particle_Life-window.bat to hide it).
rem Java: the runtime in ..\jre if there is one, else JAVA_HOME, else java from the PATH.
setlocal
set "APP_HOME=%~dp0.."
if exist "%APP_HOME%\jre\bin\java.exe" (
    set "JAVA=%APP_HOME%\jre\bin\java.exe"
) else if defined JAVA_HOME (
    set "JAVA=%JAVA_HOME%\bin\java.exe"
) else (
    set "JAVA=java"
)
"%JAVA%" --enable-native-access=ALL-UNNAMED -cp "%APP_HOME%\lib\*" particlelife.Launcher %*
if errorlevel 1 pause
endlocal
