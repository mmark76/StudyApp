@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"

if not exist "dist\index.html" (
  echo StudyApp Local is incomplete. Run verified Setup or extract the entire ZIP before starting it.
  pause
  exit /b 1
)

rem Never let the Python launchers install a runtime as a side effect of detection.
set "PYLAUNCHER_ALLOW_INSTALL="
set "PYLAUNCHER_ALWAYS_INSTALL="
set "PYLAUNCHER_DRYRUN="
set "PYTHON_MANAGER_AUTOMATIC_INSTALL=false"
set "NoDefaultCurrentDirectoryInExePath=1"
set "PATH=%SystemRoot%;%LOCALAPPDATA%\Programs\Python\Launcher;%LOCALAPPDATA%\Microsoft\WindowsApps;%PATH%"
rem A retained managed update contains its own launcher; keep the original
rem installation's Python environment and stable launcher as the managed home.
set "STUDYAPP_HOME=%~dp0"
for %%P in ("%~dp0..") do for %%Q in ("%%~fP") do if /i "%%~nxQ"==".studyapp-versions" (
  for %%R in ("%~dp0..\..") do if exist "%%~fR\local-companion\launch_managed.py" if exist "%%~fR\RELEASE.txt" (
    set "STUDYAPP_HOME=%%~fR\"
  )
)
set "VENV_PYTHON=%STUDYAPP_HOME%local-companion\.chatgpt-plan-venv\Scripts\python.exe"
set "VENV_DIR=%STUDYAPP_HOME%local-companion\.chatgpt-plan-venv"
if exist "%VENV_PYTHON%" (
  "%VENV_PYTHON%" -I -c "import sys; sys.exit(not (sys.version_info >= (3,10)))" >nul 2>&1
  if not errorlevel 1 goto python_ready
  echo The existing StudyApp Python environment is not usable. No files were removed.
  echo Repair the Python installation it uses before trying again.
  pause
  exit /b 1
)

call :find_python
if defined PYTHON_EXE goto create_venv
echo StudyApp needs Python 3.10 or later. No compatible Python was detected.
echo Windows Package Manager can install official Python 3.12 for your Windows account.
echo This requires Internet access and may show another Windows installer confirmation.
if not exist "%LOCALAPPDATA%\Microsoft\WindowsApps\winget.exe" goto python_help
"%SystemRoot%\System32\choice.exe" /C YN /N /M "Install Python 3.12 now? [Y/N] "
if errorlevel 2 goto python_help
if not errorlevel 1 goto python_help
"%LOCALAPPDATA%\Microsoft\WindowsApps\winget.exe" install --id Python.Python.3.12 --exact --source winget --scope user --interactive
if errorlevel 1 goto python_help
call :find_python
if not defined PYTHON_EXE goto python_help

:create_venv
"%PYTHON_EXE%" %PYTHON_VERSION% -I -m venv --without-pip "%VENV_DIR%"
if errorlevel 1 (
  echo StudyApp Local could not prepare its local environment. Existing files were retained.
  pause
  exit /b 1
)

:python_ready
rem Only the first successful desktop/BAT start offers optional local AI.
rem A deliberate Easy Start run offers it again. The marker stays inside StudyApp's venv.
if "%~1"=="--easy-start" goto easy_start
if exist "%VENV_DIR%\.studyapp-first-run-v1" goto launch_app

:easy_start
rem A repaired stable launcher may live in the initial App folder while
rem the verified Easy Start helper is in the current managed version. Reuse
rem the original managed package selector and validate its marker as usual.
if exist "%STUDYAPP_HOME%.studyapp-versions\active" (
  "%VENV_PYTHON%" -I -c "import sys, subprocess; from pathlib import Path; home=Path(sys.argv[1]); sys.path.insert(0,str(home/'local-companion')); from launch_managed import package_for, read_marker; helper=package_for(read_marker('active'))/'local-companion'/'easy_start.py'; sys.exit(subprocess.call([sys.executable,str(helper)]) if helper.is_file() else 1)" "%STUDYAPP_HOME%."
) else (
  "%VENV_PYTHON%" "%~dp0local-companion\easy_start.py"
)
if errorlevel 1 (
  echo Optional local AI setup did not complete. StudyApp can still start without it.
) else (
  echo complete>"%VENV_DIR%\.studyapp-first-run-v1"
)

:launch_app
rem Winget may have installed Ollama after this console inherited its PATH.
if exist "%LOCALAPPDATA%\Programs\Ollama\ollama.exe" set "PATH=%LOCALAPPDATA%\Programs\Ollama;%PATH%"
echo Starting StudyApp Local at http://127.0.0.1:8767
"%VENV_PYTHON%" "%STUDYAPP_HOME%local-companion\launch_managed.py"
set "studyapp_exit_code=%errorlevel%"
echo.
echo StudyApp Local has stopped. Review any error above before closing this window.
pause
exit /b %studyapp_exit_code%

:python_help
echo Python installation was skipped, failed or is not visible yet.
echo Install Python for Windows from https://www.python.org/downloads/windows/
echo Then reopen the StudyApp desktop shortcut or Start StudyApp Local.bat.
pause
exit /b 1

:find_python
set "PYTHON_EXE="
set "PYTHON_VERSION="
rem The legacy or current py launcher may be installed in one of these locations.
for %%P in ("%SystemRoot%\py.exe" "%LOCALAPPDATA%\Programs\Python\Launcher\py.exe" "%LOCALAPPDATA%\Microsoft\WindowsApps\py.exe") do (
  if exist "%%~fP" (
    "%%~fP" -3 -I -c "import sys, venv; sys.exit(not (sys.version_info >= (3,10)))" >nul 2>&1
    if not errorlevel 1 (
      set "PYTHON_EXE=%%~fP"
      set "PYTHON_VERSION=-3"
      exit /b 0
    )
    "%%~fP" -3.12 -I -c "import sys, venv; sys.exit(not (sys.version_info >= (3,10)))" >nul 2>&1
    if not errorlevel 1 (
      set "PYTHON_EXE=%%~fP"
      set "PYTHON_VERSION=-3.12"
      exit /b 0
    )
  )
)
rem Reuse a normal Python installation even without the separate py launcher.
for /d %%D in ("%LOCALAPPDATA%\Programs\Python\Python3*" "%ProgramFiles%\Python3*" "%ProgramFiles(x86)%\Python3*") do (
  if exist "%%~fD\python.exe" (
    "%%~fD\python.exe" -I -c "import sys, venv; sys.exit(not (sys.version_info >= (3,10)))" >nul 2>&1
    if not errorlevel 1 (
      set "PYTHON_EXE=%%~fD\python.exe"
      exit /b 0
    )
  )
)
rem Respect a user-managed Python launcher on PATH, without starting Store aliases.
for /f "delims=" %%P in ('where.exe py.exe 2^>nul') do (
  "%%~fP" -3 -I -c "import sys, venv; sys.exit(not (sys.version_info >= (3,10)))" >nul 2>&1
  if not errorlevel 1 (
    set "PYTHON_EXE=%%~fP"
    set "PYTHON_VERSION=-3"
    exit /b 0
  )
)
rem Reuse a directly installed Python available on PATH, not the Store stub.
for /f "delims=" %%P in ('where.exe python.exe 2^>nul') do (
  if /i not "%%~dpP"=="%LOCALAPPDATA%\Microsoft\WindowsApps\" (
    "%%~fP" -I -c "import sys, venv; sys.exit(not (sys.version_info >= (3,10)))" >nul 2>&1
    if not errorlevel 1 (
      set "PYTHON_EXE=%%~fP"
      exit /b 0
    )
  )
)
exit /b 1
