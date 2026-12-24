"""Native CI smoke test of the extracted Finder launcher's actual HTTP server."""
from __future__ import annotations

import json
import os
from pathlib import Path
import plistlib
import socket
import stat
import subprocess
import tempfile
import sys
import time
from http.client import HTTPConnection
import zipfile


ORIGIN = "http://127.0.0.1:8767"


def check_archive(archive: Path) -> None:
    with zipfile.ZipFile(archive) as source:
        entries = source.infolist()
        assert len(entries) < 4000
        assert sum(entry.file_size for entry in entries) < 150 * 1024 * 1024
        for entry in entries:
            path = Path(entry.filename)
            assert not path.is_absolute() and ".." not in path.parts, entry.filename
            assert not any(part.startswith(".") or part in {"__MACOSX", "node_modules", "src", "tests", "__pycache__"}
                           for part in path.parts), entry.filename
            assert not path.name.startswith("test_") and path.suffix not in {".map", ".bat", ".ps1", ".exe"}, entry.filename
            assert stat.S_IFMT(entry.external_attr >> 16) in {0, stat.S_IFREG, stat.S_IFDIR}, entry.filename
        launch = next(entry for entry in entries if entry.filename.endswith("StudyApp.app/Contents/MacOS/StudyApp"))
        assert launch.external_attr >> 16 & 0o111, "Zip must preserve executable mode"


def request(path: str, *, data=None, headers=None, status=200):
    body = None if data is None else json.dumps(data).encode("utf-8")
    fields = dict(headers or {})
    if body is not None:
        fields.setdefault("Content-Type", "application/json")
    # Use a literal loopback socket. urllib may consult the runner's system
    # or environment proxy, which cannot reach this user's local process.
    connection = HTTPConnection("127.0.0.1", 8767, timeout=3)
    try:
        connection.request("POST" if body is not None else "GET", path, body=body, headers=fields)
        result = connection.getresponse()
        assert result.status == status, (path, result.status)
        return result.read()
    finally:
        connection.close()


def main() -> None:
    # This smoke test is deliberately not run on someone's personal Mac:
    # it exercises local Keychain status and a temporary server on a CI VM.
    assert sys.platform == "darwin" and os.environ.get("CI") == "true"
    archive, directory = Path(sys.argv[1]), Path(sys.argv[2])
    check_archive(archive)
    contents = directory / "StudyApp.app" / "Contents"
    with (contents / "Info.plist").open("rb") as stream:
        plist = plistlib.load(stream)
    assert plist["CFBundleExecutable"] == "StudyApp"
    launcher = contents / "MacOS" / plist["CFBundleExecutable"]
    assert os.access(launcher, os.X_OK)
    fields = dict(line.split("=", 1) for line in (contents / "Resources" / "RELEASE.txt").read_text().splitlines() if "=" in line)
    assert fields["product"] == "StudyApp Local macOS"
    assert fields["version"] == plist["CFBundleShortVersionString"]
    assert fields["source_sha"] == os.environ["GITHUB_SHA"]
    import platform
    assert fields["architecture"] == {"arm64":"arm64", "x86_64":"x64"}[platform.machine()]

    # Refuse to interact with or stop an existing server. A disposable runner
    # should never have another listener on this port.
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        sock.listen(1)
        sock.settimeout(3)
        with socket.create_connection(sock.getsockname(), timeout=3):
            peer, _ = sock.accept()
            peer.close()
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 8767))
    print("Network preflight: direct loopback bind/connect succeeded, application port is free.", flush=True)
    env = dict(os.environ, STUDYAPP_LOCAL_SUPPRESS_BROWSER="1")
    for key in ("OLLAMA_API_KEY", "TAVILY_API_KEY", "EXA_API_KEY", "BRAVE_SEARCH_API_KEY"):
        env.pop(key, None)
    log = tempfile.TemporaryFile(mode="w+b")
    def diagnostics():
        log.seek(max(0, log.seek(0, os.SEEK_END) - 24000))
        return log.read().decode("utf-8", errors="replace")
    process = subprocess.Popen([str(launcher)], env=env, stdout=log, stderr=subprocess.STDOUT)
    finished = False
    try:
        deadline = time.monotonic() + 30
        while True:
            if process.poll() is not None:
                raise RuntimeError("The package launcher exited during startup: " + diagnostics())
            try:
                html = request("/")
                break
            except OSError:
                if time.monotonic() >= deadline:
                    # Process metadata only; never print command-line arguments.
                    result = subprocess.run(["/bin/ps", "-ax", "-o", "pid=", "-o", "ppid=", "-o", "stat=", "-o", "comm="],
                                            capture_output=True, text=True, check=False)
                    for line in result.stdout.splitlines():
                        fields = line.strip().split(maxsplit=3)
                        if len(fields) == 4 and str(process.pid) in fields[:2]:
                            print("Launcher/child process:", line.strip(), file=sys.stderr)
                    raise RuntimeError("StudyApp did not respond at its expected loopback endpoint.")
                time.sleep(0.25)

        assert html == (contents / 'Resources' / 'dist' / 'index.html').read_bytes()
        version = json.loads(request("/api/local-update/version"))
        assert version["tag"] == "v" + fields["version"]
        assert version["canInstall"] is False
        connection = json.loads(request("/api/chatgpt-plan/connection"))
        assert connection["desktopPlatform"] == "macos"
        assert connection["connected"] is False and connection["chatGptSupported"] is False
        request("/api/chatgpt-plan/ask", data={"question": "must not send", "model": "fixture"},
                headers={"Origin": ORIGIN}, status=403)
        key_headers = {"Origin": ORIGIN, "Sec-Fetch-Site": "same-origin"}
        for provider in ("openai-api", "claude-api", "gemini-api", "grok-api", "deepseek-api", "qwen-api", "kimi-api", "mistral-api", "minimax-api", "glm-api", "runpod-api"):
            assert json.loads(request(f"/api/{provider}/status", data={}, headers=key_headers))["configured"] is False
            request(f"/api/{provider}/save", data={"key":"synthetic-never-saved"}, headers=key_headers, status=403)
            request(f"/api/{provider}/models", data={"confirmProviderCheck":True}, headers=key_headers, status=403)
            request(f"/api/{provider}/ask", data={"question":"never sent","model":"fixture","confirmExternalRequest":True}, headers=key_headers, status=403)
            request(f"/api/{provider}/remove", data={}, headers=key_headers, status=403)
        request("/api/local-start/configure", data={"confirmed":True}, headers=key_headers, status=403)
        assert json.loads(request("/api/study-output/capability", data={}, headers=key_headers)) == {"supported": False}
        request("/api/study-output/prepare", data={"tool":"flashcards"}, headers=key_headers, status=403)
        request("/api/study-output/write", data={"tool":"flashcards", "id":"20261224T072000123Z-"+"a"*32,
                "title":"Synthetic", "content":{"cards":[{"question":"Q","answer":"A","tags":[]}]}},
                headers=key_headers, status=403)
        # Distinct native Keychain services for each selected web provider.
        providers = ("ollama", "tavily", "exa", "brave")
        key_headers = {"Origin": ORIGIN, "Sec-Fetch-Site": "same-origin"}
        initial = {"configured": False, "stored": False, "environment": False, "canStore": True}
        active = {"configured": True, "stored": True, "environment": False, "canStore": True}
        def key_api(provider, action, data):
            return json.loads(request(f"/api/local-model/{provider}/web-key/{action}", data=data, headers=key_headers))
        for provider in providers:
            assert key_api(provider, "status", {}) == initial
        for index, provider in enumerate(providers):
            fixture = f"synthetic-{provider}-macos-key-not-a-real-credential"
            assert key_api(provider, "save", {"key": fixture}) == active
            for other in providers[index + 1:]:
                assert key_api(other, "status", {}) == initial
        for index, provider in enumerate(providers):
            assert key_api(provider, "remove", {}) == initial
            for other in providers[index + 1:]:
                assert key_api(other, "status", {}) == active
        request("/", headers={"Host": "invalid.example"}, status=403)
        request("/api/local-session", data={"state": "stop-server"}, headers={"Origin": "https://invalid.example"}, status=403)
        assert process.poll() is None
        request("/api/local-session", data={"state": "active"}, headers={"Origin": ORIGIN})
        subprocess.run(["node", str(Path(__file__).with_name("test-studyapp-macos-browser.mjs"))], check=True, timeout=90)
        process.wait(timeout=20)
        assert process.returncode == 0, diagnostics()
        # The listener stopped, not just the launcher.
        with socket.socket() as sock:
            sock.settimeout(1)
            assert sock.connect_ex(("127.0.0.1", 8767)) != 0
        finished = True
        print("Verified native macOS bundle launch, version, platform feature gates, loopback request guards and stop.")
    finally:
        if process.poll() is None:
            # Only the directly started launcher, whose trap stops its child.
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
            if not finished:
                print("Launcher diagnostic output:", diagnostics(), file=sys.stderr)
        log.close()


if __name__ == "__main__":
    main()
