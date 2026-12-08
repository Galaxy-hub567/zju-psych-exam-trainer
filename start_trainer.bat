@echo off
setlocal
set "PYTHONUTF8=1"
cd /d "%~dp0"
title ZJU Psychology 20-Day Exam Trainer
echo ==========================================================
echo   ZJU Psychology 20-Day Exam Trainer (http://127.0.0.1:8765)
echo ==========================================================
echo.
start "" http://127.0.0.1:8765
python "%~dp0app.py" --port 8765
pause
