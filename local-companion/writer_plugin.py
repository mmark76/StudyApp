"""Optional Writer installer: verify official published assets before opening its usual setup.
Adapted from the Writer project's own release updater; never manages arbitrary installations.
"""
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import http.client
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

REPO = "https://github.com/mmark76/Local-Personal-Writer-and-Translator"
RELEASES = "https://api.github.com/repos/mmark76/Local-Personal-Writer-and-Translator/releases?per_page=50"
SETUP = "Writer-Translator-Setup.exe"
SUMS = "SHA256SUMS.txt"
VERSION = re.compile(r"v(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})(?:-alpha\.(0|[1-9][0-9]{0,8}))?")
DIGEST = re.compile(r"sha256:([a-f0-9]{64})")
MAX_SETUP = 32 * 1024 * 1024
MAX_SUMS = 4096
MAX_METADATA = 2 * 1024 * 1024


class UpdateError(Exception):
    pass


def version_key(tag: str) -> tuple[int, ...]:
    match = VERSION.fullmatch(tag) if isinstance(tag, str) else None
    if not match:
        raise UpdateError("Μη έγκυρη έκδοση ενημέρωσης.")
    major, minor, patch, alpha = match.groups()
    return int(major), int(minor), int(patch), int(alpha is None), int(alpha or 0)


@dataclass(frozen=True)
class Release:
    tag: str
    setup_url: str
    checksum_url: str
    digest: str
    size: int


def official_url(tag: str, name: str) -> str:
    version_key(tag)
    if name not in {SETUP, SUMS}:
        raise UpdateError("Μη έγκυρο πακέτο ενημέρωσης.")
    return f"{REPO}/releases/download/{tag}/{name}"


def asset_for(assets, tag: str, name: str, max_size: int):
    if not isinstance(assets, list):
        raise UpdateError("Η νέα έκδοση δεν διαθέτει επαληθεύσιμο εγκαταστάτη.")
    matches = [a for a in assets if isinstance(a, dict) and a.get("name") == name]
    if len(matches) != 1:
        raise UpdateError("Η νέα έκδοση δεν διαθέτει επαληθεύσιμο εγκαταστάτη.")
    asset = matches[0]
    size = asset.get("size")
    if (asset.get("state") != "uploaded" or asset.get("browser_download_url") != official_url(tag, name)
            or type(size) is not int or not 0 < size <= max_size):
        raise UpdateError("Η νέα έκδοση δεν διαθέτει επαληθεύσιμο εγκαταστάτη.")
    return asset


def select_release(payload) -> Release | None:
    """Select highest officially published release, never fall back from an invalid newest release."""
    if not isinstance(payload, list) or len(payload) > 50:
        raise UpdateError("Δεν ήταν δυνατός ο έλεγχος ενημερώσεων.")
    candidates = []
    for item in payload:
        if not isinstance(item, dict) or item.get("draft") is not False or not item.get("published_at"):
            continue
        tag = item.get("tag_name")
        try:
            candidate = version_key(tag)
        except UpdateError:
            continue
        if item.get("prerelease") is not (candidate[3] == 0):
            continue
        candidates.append((candidate, item))
    if not candidates:
        return None
    highest = max(candidate for candidate, _ in candidates)
    matches = [item for candidate, item in candidates if candidate == highest]
    if len(matches) != 1:
        raise UpdateError("Η νέα έκδοση δεν διαθέτει επαληθεύσιμο εγκαταστάτη.")
    item = matches[0]
    tag = item["tag_name"]
    setup = asset_for(item.get("assets"), tag, SETUP, MAX_SETUP)
    checksum = asset_for(item.get("assets"), tag, SUMS, MAX_SUMS)
    digest = DIGEST.fullmatch(setup.get("digest") or "") if isinstance(setup.get("digest"), str) else None
    if not digest:
        raise UpdateError("Η νέα έκδοση δεν διαθέτει επαληθεύσιμο εγκαταστάτη.")
    return Release(tag, setup["browser_download_url"], checksum["browser_download_url"], digest[1], setup["size"])


class ReleaseRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urlsplit(newurl)
        if (not req.full_url.startswith(REPO + "/releases/download/") or target.scheme != "https"
                or target.netloc not in {"release-assets.githubusercontent.com", "objects.githubusercontent.com"}):
            raise UpdateError("Μη επιτρεπόμενη ανακατεύθυνση ενημέρωσης.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(url: str, limit: int, destination=None) -> bytes | tuple[str, int]:
    if url != RELEASES and not any(
        url.startswith(REPO + "/releases/download/") and url.endswith("/" + name) for name in (SETUP, SUMS)
    ):
        raise UpdateError("Μη έγκυρη διεύθυνση ενημέρωσης.")
    request = Request(url, headers={"User-Agent": "StudyApp-Writer-Installer", "Accept": "application/vnd.github+json" if url == RELEASES else "application/octet-stream"})
    # No environment proxies, cookies or credentials.
    opener = build_opener(ProxyHandler({}), ReleaseRedirect())
    try:
        with opener.open(request, timeout=15) as response:
            digest = hashlib.sha256()
            total = 0
            deadline = time.monotonic() + 120
            buffer = bytearray() if destination is None else None
            while chunk := response.read(64 * 1024):
                total += len(chunk)
                if total > limit or time.monotonic() > deadline:
                    raise UpdateError("Η λήψη ενημέρωσης ξεπέρασε τα όρια.")
                digest.update(chunk)
                if destination is None:
                    buffer.extend(chunk)
                else:
                    destination.write(chunk)
            return bytes(buffer) if destination is None else (digest.hexdigest(), total)
    except (OSError, http.client.HTTPException, ValueError):
        raise UpdateError("Δεν ήταν δυνατή η επικοινωνία με τις επίσημες εκδόσεις.") from None


def latest_release() -> Release | None:
    try:
        payload = json.loads(fetch(RELEASES, MAX_METADATA))
    except (ValueError, UnicodeError):
        raise UpdateError("Δεν ήταν δυνατός ο έλεγχος ενημερώσεων.") from None
    return select_release(payload)


def verify_checksum(release: Release) -> None:
    try:
        text = fetch(release.checksum_url, MAX_SUMS).decode("ascii")
    except UnicodeError:
        raise UpdateError("Η επαλήθευση SHA-256 απέτυχε.") from None
    match = re.fullmatch(r"([a-f0-9]{64})[ \t]+\*?Writer-Translator-Setup\.exe\s*", text, flags=re.ASCII)
    if not match or match[1] != release.digest:
        raise UpdateError("Η επαλήθευση SHA-256 απέτυχε.")


def windows_supported() -> bool:
    return sys.platform == "win32"


class Installer:
    def __init__(self):
        self._installer = None
        self._lock = threading.Lock()

    def status(self) -> dict:
        if not windows_supported():
            return {"supported": False, "tag": None}
        release = latest_release()
        if release:
            verify_checksum(release)
        return {"supported": True, "tag": release.tag if release else None,
                "digest": release.digest if release else None}

    def open_setup(self, tag: str, digest: str):
        if not windows_supported():
            raise UpdateError("Windows only")
        if not self._lock.acquire(blocking=False):
            raise UpdateError("Another setup request is active")
        try:
            if self._installer is not None and self._installer.poll() is None:
                raise UpdateError("Setup is already open")
            release = latest_release()
            if not release or release.tag != tag or release.digest != digest:
                raise UpdateError("Available release changed; check again")
            verify_checksum(release)
            directory = Path(tempfile.mkdtemp(prefix="StudyAppWriterSetup-"))
            installer = directory / SETUP
            try:
                with installer.open("xb") as file:
                    actual, size = fetch(release.setup_url, min(MAX_SETUP, release.size), file)
                if actual != release.digest or size != release.size:
                    raise UpdateError("Installer checksum or size did not match")
                # The normal unsigned Windows installer presents its own setup UI.
                # No silent install, elevation request, or user-folder deletion.
                self._installer = subprocess.Popen([str(installer)], cwd=directory, shell=False)
            except (OSError, UpdateError):
                shutil.rmtree(directory, ignore_errors=True)
                raise
            def cleanup(process, path):
                process.wait()
                shutil.rmtree(path, ignore_errors=True)
            threading.Thread(target=cleanup, args=(self._installer, directory), daemon=True).start()
        finally:
            self._lock.release()
