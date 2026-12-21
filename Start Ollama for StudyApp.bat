@echo off
setlocal
where ollama.exe >nul 2>nul
if errorlevel 1 (
    echo Ollama was not found. Install Ollama for Windows first.
    pause
    exit /b 1
)
set "OLLAMA_HOST=127.0.0.1:11435"
set "OLLAMA_NO_CLOUD=1"
set "OLLAMA_CONTEXT_LENGTH=8192"
echo Starting a separate Ollama server for StudyApp on 127.0.0.1:11435.
echo Keep this window open while using Ollama in StudyApp. Press Ctrl+C to stop it.
ollama.exe serve
if errorlevel 1 pause
