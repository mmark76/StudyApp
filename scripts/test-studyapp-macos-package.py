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
    env = dict(os.environ, STUDYAPP_LOCAL_SUPPRESS_BROWSER="1", STUDYAPP_MAC_SMOKE_IMPORT_TIME="1")
    env.pop("OLLAMA_API_KEY", None)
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
                            if fields[1] == str(process.pid) and Path("/usr/bin/sample").is_file():
                                # Only the synthetic CI companion, never an unrelated user process.
                                try:
                                    with tempfile.TemporaryDirectory() as temp:
                                        report = Path(temp) / "sample.txt"
                                        subprocess.run(["/usr/bin/sample", fields[0], "1", "-file", str(report)],
                                                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=8, check=False)
                                        if report.is_file():
                                            print("Native child sample:", report.read_text(errors="replace")[:16000], file=sys.stderr)
                                except (OSError, subprocess.SubprocessError):
                                    pass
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
        key_api = "/api/local-model/ollama/web-key/"
        key_headers = {"Origin": ORIGIN, "Sec-Fetch-Site": "same-origin"}
        initial = json.loads(request(key_api + "status", data={}, headers=key_headers))
        assert initial == {"configured": False, "stored": False, "environment": False, "canStore": True}
        fixture = "synthetic-macos-key-not-a-real-credential"
        saved = request(key_api + "save", data={"key": fixture}, headers=key_headers)
        assert fixture.encode() not in saved
        assert json.loads(saved) == {"configured": True, "stored": True, "environment": False, "canStore": True}
        assert json.loads(request(key_api + "status", data={}, headers=key_headers))["stored"] is True
        assert json.loads(request(key_api + "remove", data={}, headers=key_headers)) == initial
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
