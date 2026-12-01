@echo off
rem Start the demo, with the project's virtual environment when there is one.
rem Arguments are passed on, for example: Run.bat mandelbox --samples 2
cd /d "%~dp0"
if exist .venv\Scripts\python.exe (
    .venv\Scripts\python.exe ray_marcher_demo.py %*
) else (
    py -3 ray_marcher_demo.py %*
)
