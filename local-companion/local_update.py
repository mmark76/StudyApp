"""Install only the reviewed StudyApp Windows ZIP and keep the prior tree intact."""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import stat
import tempfile
import time
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from zipfile import BadZipFile, ZipFile

REPO = "https://github.com/mmark76/StudyApp-Releases"
LATEST = "https://api.github.com/repos/mmark76/StudyApp-Releases/releases/latest"
TAG = re.compile(r"v(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})")
PACKAGE = "StudyApp-Local-Windows"
LIMIT = 64 * 1024 * 1024
RESTART = 42


class UpdateError(Exception):
    pass


def version_tuple(tag: str) -> tuple[int, ...]:
    match = TAG.fullmatch(tag)
    if not match:
        raise UpdateError("Invalid version")
    return tuple(map(int, match.groups()))


def read_tag(root: Path) -> str:
    fields = dict(line.split("=", 1) for line in (root / "RELEASE.txt").read_text(encoding="utf-8").splitlines() if "=" in line)
    tag = "v" + fields.get("version", "")
    if fields.get("product") != "StudyApp Local Windows":
        raise UpdateError("Not a Windows Local package")
    version_tuple(tag)
    return tag


class ReleaseRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urlsplit(newurl)
        if not req.full_url.startswith(REPO + "/releases/download/") or target.netloc != "release-assets.githubusercontent.com" or target.scheme != "https":
            raise UpdateError("Unexpected release redirect")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(url: str, limit: int, destination=None):
    req = Request(url, headers={"User-Agent": "StudyApp-Local-Updater"})
    opener = build_opener(ReleaseRedirect())
    with opener.open(req, timeout=15) as response:
        if destination is None:
            data = response.read(limit + 1)
            if len(data) > limit:
                raise UpdateError("Release response too large")
            return data
        digest = hashlib.sha256()
        total = 0
        deadline = time.monotonic() + 120
        while chunk := response.read(64 * 1024):
            total += len(chunk)
            if total > limit or time.monotonic() > deadline:
                raise UpdateError("Release download exceeded limits")
            digest.update(chunk)
            destination.write(chunk)
        return digest.hexdigest()


def release_urls(payload, requested_tag: str) -> tuple[str, str]:
    if not isinstance(payload, dict) or payload.get("tag_name") != requested_tag or payload.get("draft") is not False or payload.get("prerelease") is not False:
        raise UpdateError("Requested version is no longer the latest stable release")
    name = f"{PACKAGE}-Stable-{requested_tag}.zip"
    assets = payload.get("assets")
    if not isinstance(assets, list):
        raise UpdateError("No Windows assets")
    urls = tuple(f"{REPO}/releases/download/{requested_tag}/{item}" for item in (name, name + ".sha256"))
    for url in urls:
        if not any(isinstance(asset, dict) and asset.get("name") == url.rsplit("/", 1)[-1] and asset.get("browser_download_url") == url for asset in assets):
            raise UpdateError("Official Windows ZIP and checksum are required")
    return urls


def extract_package(archive: Path, destination: Path, tag: str) -> Path:
    with ZipFile(archive) as source:
        entries = source.infolist()
        if len(entries) > 4000 or sum(entry.file_size for entry in entries) > 150 * 1024 * 1024:
            raise UpdateError("Windows package exceeds extraction limits")
        seen = set()
        for entry in entries:
            name = entry.filename.rstrip("/")
            parts = name.split("/")
            if parts[0] != PACKAGE or any(not re.fullmatch(r"[A-Za-z0-9_. @()+-]+", part) or part in {".", ".."} or part.endswith((".", " ")) or part.split(".")[0].upper() in {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))} for part in parts):
                raise UpdateError("Unexpected package path")
            if name.casefold() in seen or stat.S_IFMT(entry.external_attr >> 16) not in {0, stat.S_IFREG, stat.S_IFDIR}:
                raise UpdateError("Unexpected package entry")
            seen.add(name.casefold())
            target = destination.joinpath(*parts)
            if entry.is_dir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with source.open(entry) as asset, target.open("xb") as file:
                    shutil.copyfileobj(asset, file, 64 * 1024)
    package = destination / PACKAGE
    if read_tag(package) != tag or any(not (package / path).is_file() for path in ("dist/index.html", "local-companion/server.py", "local-companion/local_update.py", "Start StudyApp Local.bat")):
        raise UpdateError("The package is incomplete or has a different version")
    return package


def stage_update(current: Path, home: Path, tag: str) -> None:
    if version_tuple(tag) <= version_tuple(read_tag(current)):
        raise UpdateError("Only newer versions can be installed")
    zip_url, checksum_url = release_urls(json.loads(fetch(LATEST, 256 * 1024)), tag)
    expected_name = zip_url.rsplit("/", 1)[-1]
    checksum = fetch(checksum_url, 512).decode("ascii").split()
    if len(checksum) != 2 or not re.fullmatch(r"[0-9a-f]{64}", checksum[0]) or checksum[1] != expected_name:
        raise UpdateError("Official checksum missing")
    versions = home / ".studyapp-versions"
    versions.mkdir(exist_ok=True)
    target = versions / tag
    if target.exists():
        raise UpdateError("The version folder already exists")
    with tempfile.TemporaryDirectory(prefix="stage-", dir=versions) as a:
        stage = Path(a)
        archive = stage / "update.zip"
        with archive.open("xb") as file:
            if fetch(zip_url, LIMIT, file) != checksum[0]:
                raise UpdateError("Windows ZIP checksum does not match")
        package = extract_package(archive, stage, tag)
        package.rename(target)
    try:
        temporary = versions / "pending.tmp"
        temporary.write_text(tag, encoding="ascii")
        temporary.replace(versions / "pending")
    except OSError:
        shutil.rmtree(target)
        raise
