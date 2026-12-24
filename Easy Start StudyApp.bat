@echo off
setlocal
if exist "%~dp0StudyApp Start.bat" (
  call "%~dp0StudyApp Start.bat" --easy-start
) else (
  call "%~dp0Start StudyApp Local.bat" --easy-start
)
exit /b %errorlevel%
