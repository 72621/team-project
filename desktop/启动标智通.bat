@echo off
"%SystemRoot%\System32\chcp.com" 65001 >nul
setlocal
cd /d "%~dp0"
set "PYTHONPATH="
set "PYTHONHOME="
if exist "runtime\python.exe" (
  "runtime\python.exe" -E -s -B -X utf8 launch.py
) else (
  ".venv\Scripts\python.exe" -E -s -B -X utf8 launch.py
)
if errorlevel 1 pause
