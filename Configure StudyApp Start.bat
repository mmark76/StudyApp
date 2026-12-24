@echo off
setlocal
cd /d "%~dp0"
py -3 "%~dp0local-companion\start_launcher.py" --configure
if errorlevel 1 (
  echo StudyApp Start setup did not complete.
  pause
)
