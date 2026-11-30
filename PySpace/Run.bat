@echo off
rem Run the demo with the virtual environment from the README if there is one,
rem otherwise with the newest Python 3 (the py launcher comes with python.org installers).
cd /d "%~dp0"
if exist .venv\Scripts\python.exe (
    .venv\Scripts\python.exe ray_marcher_demo.py
) else (
    py -3 ray_marcher_demo.py
)
pause
