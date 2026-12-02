@echo off
rem Starts Particle Life without a console window (double-click this file).
rem Java: the runtime in ..\jre if there is one, else JAVA_HOME, else javaw from the PATH.
setlocal
set "APP_HOME=%~dp0.."
if exist "%APP_HOME%\jre\bin\javaw.exe" (
    set "JAVAW=%APP_HOME%\jre\bin\javaw.exe"
) else if defined JAVA_HOME (
    set "JAVAW=%JAVA_HOME%\bin\javaw.exe"
) else (
    set "JAVAW=javaw"
)
start "Particle Life" "%JAVAW%" --enable-native-access=ALL-UNNAMED -cp "%APP_HOME%\lib\*" particlelife.Launcher %*
endlocal
