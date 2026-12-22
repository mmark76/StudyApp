"""Run the active package in the original Python environment; retain a rollback."""
from __future__ import annotations

import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import uuid

from local_update import read_tag, RESTART, TAG, UpdateError

HOME = Path(__file__).resolve().parent.parent
VERSIONS = HOME / ".studyapp-versions"


def package_for(tag: str) -> Path:
    if not TAG.fullmatch(tag):
        return HOME
    root = VERSIONS / tag
    try:
        if root.resolve().parent == VERSIONS.resolve() and read_tag(root) == tag and (root / "local-companion/server.py").is_file():
            return root
    except (OSError, ValueError, UpdateError):
        pass
    return HOME


def read_marker(name: str) -> str:
    try:
        return (VERSIONS / name).read_text(encoding="ascii").strip()
    except (OSError, ValueError):
        return ""


def start(root: Path, ready: Path | None = None):
    env = dict(os.environ, STUDYAPP_MANAGED_HOME=str(HOME))
    env.pop("STUDYAPP_UPDATE_READY", None)
    if ready:
        env["STUDYAPP_UPDATE_READY"] = str(ready)
        env["STUDYAPP_LOCAL_SUPPRESS_BROWSER"] = "1"
    return subprocess.Popen([sys.executable, str(root / "local-companion/server.py")], cwd=root, env=env)


def main() -> int:
    root = package_for(read_marker("active"))
    process = start(root)
    while (code := process.wait()) == RESTART:
        tag = read_marker("pending")
        (VERSIONS / "pending").unlink(missing_ok=True)
        candidate = package_for(tag)
        if candidate in {HOME, root}:
            return 1
        with tempfile.TemporaryDirectory(prefix="ready-", dir=VERSIONS) as temp:
            ready = Path(temp) / "ready"
            trial = None
            try:
                trial = start(candidate, ready)
                deadline = time.monotonic() + 45
                while not ready.is_file() and trial.poll() is None and time.monotonic() < deadline:
                    time.sleep(0.25)
                if ready.is_file() and trial.poll() is None:
                    marker = VERSIONS / "active.tmp"
                    marker.write_text(tag, encoding="ascii")
                    marker.replace(VERSIONS / "active")
                    root, process = candidate, trial
                    continue
            except OSError:
                pass
            if trial is not None and trial.poll() is None:
                trial.terminate()
                try:
                    trial.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    trial.kill()
                    trial.wait()
        try:
            candidate.rename(VERSIONS / f"failed-{tag}-{uuid.uuid4().hex}")
        except OSError:
            pass
        print("Update could not start. Returning to the previous version.", flush=True)
        process = start(root)
    return code


if __name__ == "__main__":
    raise SystemExit(main())
