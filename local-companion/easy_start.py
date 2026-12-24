"""One-time, separately approved Windows optional local AI setup.

No package work until the user expressly agrees. Only a temporary StudyApp-
owned Ollama process can download the fixed starter model; external listeners
are read-only and never stopped or reconfigured. No provider keys are used.
"""
from __future__ import annotations

import ctypes
import http.client
import json
import os
from pathlib import Path
import shutil
import subprocess
import time

from local_model import LocalModelError, request_runner
from managed_ollama import HOST, PORT, Runner, RunnerError

STARTER = "qwen2.5:0.5b"
MAX_PULL_SECONDS = 1800


class SetupError(Exception):
    pass


def approve(message: str) -> bool:
    # MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2; No is always the default.
    return ctypes.windll.user32.MessageBoxW(None, message, "StudyApp Easy Start", 0x4 | 0x20 | 0x100) == 6


def tell(message: str):
    print(message, flush=True)


def local_only(port: int) -> bool:
    try:
        cloud = request_runner(port, "/api/status", timeout=2).get("cloud")
    except LocalModelError:
        return False
    return isinstance(cloud, dict) and cloud.get("disabled") is True


def starter_ready(port: int) -> bool:
    rows = request_runner(port, "/api/tags", timeout=5).get("models")
    if not isinstance(rows, list):
        raise SetupError("Ollama returned an invalid installed-model list.")
    return any(isinstance(row, dict) and row.get("name") == STARTER for row in rows)


def expose_ollama() -> bool:
    local = os.environ.get("LOCALAPPDATA")
    if local:
        default = Path(local) / "Programs/Ollama/ollama.exe"
        if default.is_file() and default.is_absolute() and not str(default).startswith(("\\\\", "//")):
            # Process-local PATH only; the normal launcher performs the same
            # detection next time. No registry or global PATH writes.
            os.environ["PATH"] = str(default.parent) + os.pathsep + os.environ.get("PATH", "")
    candidate = shutil.which("ollama.exe")
    return bool(candidate and Path(candidate).is_absolute() and not candidate.startswith(("\\\\", "//")))


def install_ollama():
    alias = Path(os.environ["LOCALAPPDATA"]) / "Microsoft/WindowsApps/winget.exe"
    if not alias.is_file():
        raise SetupError("Windows Package Manager is unavailable. Use https://ollama.com/download/windows.")
    result = subprocess.run([str(alias), "install", "--id", "Ollama.Ollama", "--exact",
                             "--source", "winget", "--scope", "user", "--interactive"], shell=False)
    if result.returncode or not expose_ollama():
        raise SetupError("Ollama was not detected after installation. You can try Easy Start again later.")


def owned_ready(runner: Runner, run_id: str) -> bool:
    state = runner.status()
    return state.get("state") == "ready" and state.get("runId") == run_id


def pull_starter(runner: Runner, run_id: str):
    if not owned_ready(runner, run_id):
        raise SetupError("The dedicated StudyApp Ollama server is no longer verified.")
    connection = http.client.HTTPConnection(HOST, PORT, timeout=120)
    deadline = time.monotonic() + MAX_PULL_SECONDS
    last_progress = -1
    completed_layer = None
    try:
        connection.request("POST", "/api/pull", json.dumps({"model": STARTER, "stream": True}),
                           {"Content-Type": "application/json"})
        response = connection.getresponse()
        if response.status != 200:
            raise SetupError("Ollama rejected the starter model download.")
        while time.monotonic() < deadline:
            raw = response.readline(32769)
            if not raw or len(raw) > 32768:
                break
            event = json.loads(raw)
            if not isinstance(event, dict) or event.get("error"):
                raise SetupError("Ollama reported a starter-model download error.")
            if event.get("status") == "success":
                if not owned_ready(runner, run_id) or not starter_ready(PORT):
                    raise SetupError("The downloaded starter model is not verified.")
                return
            total, count = event.get("total"), event.get("completed")
            if type(total) is int and type(count) is int and 0 <= count <= total and total > 0:
                pct = (100 * count) // total
                digest = event.get("digest")
                if digest != completed_layer or pct >= last_progress + 5 or (pct == 100 and last_progress != 100):
                    tell(f"Downloading model layer: {pct}%")
                    last_progress, completed_layer = pct, digest
        raise SetupError("The starter model download did not report success.")
    except (OSError, ValueError, http.client.HTTPException):
        raise SetupError("The starter model download was interrupted or unavailable.") from None
    finally:
        connection.close()


def prepare_optional():
    if not approve("Prepare local AI (optional)?\n\n"
                   "Ollama and its small starter model are optional. Cloud AI and the other StudyApp tools work without them. "
                   "Nothing will be installed without separate approval.\n\n"
                   "Προετοιμασία προαιρετικού τοπικού AI; Κάθε εγκατάσταση απαιτεί ξεχωριστή έγκριση."):
        tell("Optional local AI skipped. You can run Easy Start StudyApp.bat later.")
        return
    if not expose_ollama():
        if not approve("Install Ollama for Windows through Windows Package Manager?\n\n"
                       "The official installer requires Internet and may start its normal Windows app. "
                       "StudyApp will not stop or change that external service.\n\nΕγκατάσταση Ollama;"):
            tell("Ollama installation skipped.")
            return
        install_ollama()
    # Existing verified local runner is read-only. Never pull into it.
    if local_only(11434) and starter_ready(11434):
        tell("Starter model is already available in your local Ollama. Nothing downloaded.")
        return
    runner = Runner(local_only)
    state = runner.status()
    if state.get("state") == "external-ready" and starter_ready(PORT):
        tell("Starter model is already available. No external runner was changed.")
        return
    if state.get("state") != "off":
        raise SetupError("Port 11435 is already in use or unavailable. No external service was changed. "
                         "Use Connections when StudyApp is open.")
    if not approve("Start a temporary, dedicated StudyApp Ollama server to check local models?\n\n"
                   "It runs on 127.0.0.1:11435 with cloud inference disabled and is stopped when setup finishes. "
                   "The normal Ollama service is not stopped or modified.\n\nΕκκίνηση προσωρινού τοπικού Ollama;"):
        tell("Temporary Ollama startup skipped.")
        return
    try:
        started = runner.start()
        run_id = started.get("runId")
        if not isinstance(run_id, str) or started.get("state") not in {"starting", "ready"}:
            raise SetupError("A different Ollama listener appeared. No model was downloaded.")
        deadline = time.monotonic() + 30
        while not owned_ready(runner, run_id):
            if time.monotonic() >= deadline:
                raise SetupError("The dedicated Ollama server did not become ready.")
            time.sleep(.5)
        if starter_ready(PORT):
            tell("Starter model is already installed. No download needed.")
            return
        if not approve("Download the optional local model qwen2.5:0.5b (about 398 MB)?\n\n"
                       "This uses Internet and disk space in your Ollama model store; check available space. "
                       "It is a lightweight starter, not a guarantee of study-tool quality. "
                       "You can cancel the download with Ctrl+C in the console.\n\n"
                       "Λήψη προαιρετικού μικρού μοντέλου Qwen;"):
            tell("Starter model download skipped.")
            return
        pull_starter(runner, run_id)
        tell("Starter model is installed and verified. In StudyApp, start Ollama and choose the model.")
    finally:
        runner.close()


def main() -> int:
    if os.name != "nt":
        return 2
    try:
        prepare_optional()
    except (SetupError, RunnerError, LocalModelError, OSError, KeyError) as error:
        # Keep the main StudyApp launch available; no developer traceback or
        # credentials. Explicit Easy Start can retry the optional operation.
        tell(str(error) if isinstance(error, SetupError) else "Optional local AI could not be prepared.")
        tell("StudyApp can still run. Retry with Easy Start StudyApp.bat when ready.")
    except KeyboardInterrupt:
        tell("Optional local AI setup cancelled. StudyApp can still run.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
