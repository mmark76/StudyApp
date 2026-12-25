"""Fail-closed verification of the private, reviewed runtime assets."""
from __future__ import annotations

import hashlib
import json
import re
import stat
import sys
from pathlib import Path
from zipfile import ZipFile
from portable_release import portable_bases, portable_names, verify_portable

TAG = re.compile(r"v(?:0|[1-9][0-9]{0,8})\.(?:0|[1-9][0-9]{0,8})\.(?:0|[1-9][0-9]{0,8})")
SHA = re.compile(r"[0-9a-f]{40}")
ROOT = "StudyApp-Local-Windows"
COMPANION = {
    "README.md", "browser_session.py", "credential_vault.py", "openai_connection.py",
    "requirements-chatgpt-plan.txt", "server.py", "writer_plugin.py", "local_update.py",
    "launch_managed.py", "local_model.py", "studyapp_ollama.py", "studyapp_lm_study.py",
    "install-studyapp-local-launcher.ps1", "setup-chatgpt-connection.ps1",
    "stop-studyapp-local.ps1", "stop-verified-studyapp-local.ps1",
    "studyapp-local-protocol.ps1", "uninstall-studyapp-local-launcher.ps1",
}
OPTIONAL_COMPANION = {"study_imports.py", "openai_direct.py", "claude_direct.py", "gemini_direct.py", "compatible_cloud_direct.py", "compatible_cloud_vault.py", "runpod_direct.py", "chat_history.py", "study_outputs.py", "legacy_cleanup.py", "managed_ollama.py", "local_stream.py", "start_launcher.py", "desktop_platform.py", "easy_start.py"}
TOP = {"RELEASE.txt", "Start StudyApp Local.bat", "Start Ollama for StudyApp.bat", "Stop StudyApp Local Server.bat"}
OPTIONAL_TOP = {"Configure StudyApp Start.bat", "Easy Start StudyApp.bat", "StudyApp Start.bat", "StudyApp Desktop.ico"}
DIST_EXTS = {".html", ".js", ".mjs", ".css", ".svg", ".webmanifest", ".csv", ".json",
             ".wasm", ".woff", ".woff2", ".ttf", ".ico", ".png", ".jpg", ".jpeg", ".webp", ".txt"}
FORBIDDEN = {"node_modules", "src", "test", "tests", "__pycache__", "credentials", "secrets"}
LIMITS = 150 * 1024 * 1024

def require(condition, message):
    if not condition:
        raise ValueError(message)

def asset_names(tag):
    require(bool(TAG.fullmatch(tag)), "Invalid version tag")
    zip_name = f"StudyApp-Local-Windows-Stable-{tag}.zip"
    setup_name = f"StudyApp-Local-Windows-Setup-{tag}.exe"
    return zip_name, zip_name + ".sha256", setup_name, setup_name + ".sha256"

def verify_windows_zip(path, tag, reviewed_sha):
    require(path.stat().st_size <= 64 * 1024 * 1024, "Windows ZIP exceeds updater limit")
    with ZipFile(path) as archive:
        entries = archive.infolist()
        require(len(entries) <= 4000 and sum(i.file_size for i in entries) <= LIMITS, "Unsafe ZIP size")
        seen, files = set(), set()
        for entry in entries:
            name = entry.filename.rstrip("/")
            parts = name.split("/")
            require(parts[0] == ROOT and all(
                bool(re.fullmatch(r"[A-Za-z0-9_. @()+-]+", part))
                and not part.startswith(".") and not part.endswith((".", " "))
                and part.casefold() not in FORBIDDEN
                and part.split(".")[0].upper() not in {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1,10)), *(f"LPT{i}" for i in range(1,10))}
                for part in parts), "Unexpected ZIP path")
            require(name.casefold() not in seen and stat.S_IFMT(entry.external_attr >> 16) in {0, stat.S_IFREG, stat.S_IFDIR}, "Unexpected ZIP entry type")
            seen.add(name.casefold())
            child = parts[1:]
            if not child:
                require(entry.is_dir(), "Unexpected root file")
            elif child[0] in TOP | OPTIONAL_TOP:
                require(len(child) == 1 and not entry.is_dir(), "Unexpected top-level entry")
            elif child[0] == "local-companion":
                require((len(child) == 1 and entry.is_dir()) or (len(child) == 2 and not entry.is_dir() and child[1] in COMPANION | OPTIONAL_COMPANION), "Non-runtime companion entry")
            elif child[0] == "dist":
                require(entry.is_dir() or Path(child[-1]).suffix.lower() in DIST_EXTS, "Non-runtime dist entry")
            else:
                raise ValueError("Unexpected top-level package entry")
            if not entry.is_dir():
                files.add(name)
        required = {f"{ROOT}/{name}" for name in TOP}
        required |= {f"{ROOT}/local-companion/{name}" for name in COMPANION}
        required.add(f"{ROOT}/dist/index.html")
        require(required <= files, "Incomplete runtime package")
        icon = f"{ROOT}/StudyApp Desktop.ico"
        if tuple(map(int, tag[1:].split("."))) >= (1, 7, 35):
            require(icon in files, "Desktop shortcut icon missing")
        if icon in files:
            require(archive.getinfo(icon).file_size <= 32768 and archive.read(icon)[:4] == b"\x00\x00\x01\x00", "Invalid desktop shortcut icon")
        require((f"{ROOT}/Configure StudyApp Start.bat" in files) == (f"{ROOT}/local-companion/start_launcher.py" in files), "Incomplete optional Start launcher")
        easy = {f"{ROOT}/Easy Start StudyApp.bat", f"{ROOT}/StudyApp Start.bat", f"{ROOT}/local-companion/easy_start.py"}
        require(not (easy & files) or easy <= files, "Incomplete optional Easy Start launcher")
        if easy <= files:
            require(all(archive.getinfo(f"{ROOT}/{name}").file_size <= 32768 for name in ("StudyApp Start.bat", "Start StudyApp Local.bat")), "Oversized Easy Start launcher")
            require(archive.read(f"{ROOT}/StudyApp Start.bat") == archive.read(f"{ROOT}/Start StudyApp Local.bat"),
                    "Easy Start stable launcher differs from the reviewed launcher")
        with archive.open(f"{ROOT}/RELEASE.txt") as stream:
            fields = dict(line.split("=", 1) for line in stream.read(1024).decode("utf-8").splitlines() if "=" in line)
        require(fields.get("product") == "StudyApp Local Windows" and
                fields.get("version") == tag[1:] and fields.get("source_sha") == reviewed_sha,
                "ZIP release identity does not match the reviewed private version")

def verify(metadata, directory, tag, sha, mode, reviewed_sha=None):
    names = asset_names(tag)
    require(bool(SHA.fullmatch(sha)), "Invalid commit SHA")
    require(mode in {"private", "public-draft", "public-stable"}, "Invalid verification mode")
    require(metadata.get("tag_name") == tag and metadata.get("target_commitish") == sha
            and metadata.get("draft") is (mode == "public-draft") and metadata.get("prerelease") is False,
            "Release identity or visibility state mismatch")
    assets = metadata.get("assets", [])
    require(isinstance(assets, list) and all(isinstance(asset, dict) for asset in assets), "Invalid release assets")
    available = {asset.get("name") for asset in assets}
    portable = portable_names(tag)
    multiplatform = bool(available.intersection(portable))
    if multiplatform:
        names += portable
    expected = set(names)
    if mode == "private":
        pwa = f"StudyApp-Stable-{tag}.zip"
        expected.update({pwa, pwa + ".sha256"})
    require(len(assets) == len(expected) and {a.get("name") for a in assets} == expected,
            "Unexpected or missing release assets")
    require(set(p.name for p in directory.iterdir()) == set(names), "Unexpected downloaded files")
    digest_map = {}
    for asset in assets:
        name = asset["name"]
        if name not in names:
            continue
        path = directory / name
        require(path.is_file() and not path.is_symlink() and path.stat().st_size <= LIMITS, "Invalid release asset")
        require(asset.get("state") == "uploaded" and asset.get("size") == path.stat().st_size and path.stat().st_size > 0,
                "Release size mismatch")
        with path.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        require(asset.get("digest") == "sha256:" + digest, "GitHub release digest mismatch")
        digest_map[name] = digest
    for name in (names[0], names[2], *(portable_bases(tag) if multiplatform else ())):
        checksum_file = directory / (name + ".sha256")
        require(checksum_file.stat().st_size <= 512, "Checksum file exceeds update limits")
        checksum = checksum_file.read_text(encoding="ascii")
        require(checksum == f"{digest_map[name]}  {name}\n", "Checksum file does not match asset")
    with (directory / names[2]).open("rb") as stream:
        require(stream.read(2) == b"MZ", "Setup is not a Windows EXE")
    verify_windows_zip(directory / names[0], tag, reviewed_sha or sha)
    if multiplatform:
        for name in portable_bases(tag):
            verify_portable(directory / name, tag, reviewed_sha or sha)

if __name__ == "__main__":
    # mode metadata directory tag target-sha [private-source-sha]
    mode, metadata_path, directory, tag, sha, *rest = sys.argv[1:]
    verify(json.loads(Path(metadata_path).read_text()), Path(directory), tag, sha, mode, rest[0] if rest else None)
