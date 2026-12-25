"""Read-only fail-closed archive verifier for reviewed portable runtimes."""
import plistlib
import re
import stat
import tarfile
from pathlib import PurePosixPath
from zipfile import ZipFile

MAX_COMPRESSED = 64 * 1024 * 1024
MAX_CONTENT = 150 * 1024 * 1024
DIST_EXTS = {".html", ".js", ".mjs", ".css", ".svg", ".webmanifest", ".csv", ".json",
             ".wasm", ".woff", ".woff2", ".ttf", ".ico", ".png", ".jpg", ".jpeg", ".webp", ".txt"}
RUNTIME = {
    "browser_session.py", "chat_history.py", "study_outputs.py", "credential_vault.py", "desktop_platform.py",
    "linux_secret_service.py", "openai_connection.py", "server.py", "study_imports.py", "writer_plugin.py",
    "local_update.py", "legacy_cleanup.py", "local_model.py", "studyapp_ollama.py",
    "studyapp_lm_study.py", "local_stream.py", "managed_ollama.py", "openai_direct.py",
  "claude_direct.py", "gemini_direct.py", "compatible_cloud_direct.py", "compatible_cloud_vault.py", "runpod_direct.py",
}
# New provider modules are intentionally NOT wildcard-allowed. A reviewed
# runtime packaging change must explicitly update both allowlists.

def require(ok, message):
    if not ok:
        raise ValueError(message)

def portable_bases(tag):
    return (f"StudyApp-Local-Linux-{tag}.tar.gz",
            f"StudyApp-Local-macOS-Unsigned-{tag}-arm64.zip",
            f"StudyApp-Local-macOS-Unsigned-{tag}-x64.zip")

def portable_names(tag):
    return tuple(name for base in portable_bases(tag) for name in (base, base + ".sha256"))

def path_parts(name):
    parts = name.rstrip("/").split("/")
    require(all(re.fullmatch(r"[A-Za-z0-9_. @()+-]+", part) and not part.startswith(".")
                and not part.endswith((".", " ")) and part.casefold() not in
                {"node_modules", "src", "test", "tests", "__pycache__", "credentials", "secrets"}
                for part in parts), "Unexpected portable archive path")
    return parts

def safe_dist(parts, is_dir):
    require(parts and parts[0] == "dist" and (is_dir or (len(parts) > 1 and PurePosixPath(parts[-1]).suffix.lower() in DIST_EXTS)), "Non-runtime dist entry")

def marker(read, name, product, tag, reviewed_sha, arch=None):
    raw = read(name, 2048)
    rows = raw.decode("utf-8").splitlines()
    fields = dict(line.split("=", 1) for line in rows if "=" in line)
    require(len(fields) == len(rows) and fields.get("product") == product and fields.get("version") == tag[1:] and
            fields.get("source_sha") == reviewed_sha and (arch is None or fields.get("architecture") == arch),
            "Portable archive identity mismatch")

def check_entry(name, size, mode, is_dir, seen, totals):
    parts = path_parts(name)
    canonical = "/".join(parts)
    require(canonical.casefold() not in seen and not mode & 0o7000 and size >= 0, "Unsafe portable entry")
    seen.add(canonical.casefold())
    totals[0] += 1
    totals[1] += size
    require(totals[0] <= 4000 and totals[1] <= MAX_CONTENT, "Unsafe portable archive size")
    return parts

def verify_linux(path, tag, reviewed_sha):
    root = "StudyApp-Local-Linux"
    top = {"RELEASE.txt", "README.txt", "Start StudyApp Local.sh"}
    required = {f"{root}/{name}" for name in top} | {f"{root}/local-companion/{name}" for name in RUNTIME} | {f"{root}/dist/index.html"}
    seen, files, totals = set(), set(), [0, 0]
    meta = None
    with tarfile.open(path, "r:gz") as archive:
        for entry in archive:
            require((entry.isfile() or entry.isdir()) and not entry.issparse(), "Linked or special Linux archive entry")
            parts = check_entry(entry.name, entry.size, entry.mode, entry.isdir(), seen, totals)
            require(parts[0] == root, "Unexpected Linux root")
            child = parts[1:]
            if not child:
                require(entry.isdir(), "Unexpected root file")
            elif child[0] in top:
                require(len(child) == 1 and entry.isfile(), "Unexpected Linux top-level entry")
                if child[0] == "Start StudyApp Local.sh":
                    require(entry.mode & 0o111, "Linux launcher mode missing")
                if child[0] == "RELEASE.txt":
                    with archive.extractfile(entry) as stream:
                        meta = stream.read(2049)
                        require(len(meta) <= 2048, "Linux release marker too large")
            elif child[0] == "local-companion":
                require((len(child) == 1 and entry.isdir()) or (len(child) == 2 and entry.isfile() and child[1] in RUNTIME), "Non-runtime Linux companion entry")
            elif child[0] == "dist":
                safe_dist(child, entry.isdir())
            else:
                raise ValueError("Unexpected Linux archive entry")
            if entry.isfile(): files.add("/".join(parts))
    require(required <= files and meta is not None, "Incomplete Linux runtime")
    marker(lambda _name, _limit: meta, "", "StudyApp Local Linux", tag, reviewed_sha)

def verify_mac(path, tag, reviewed_sha, arch):
    root = "StudyApp for macOS"
    bundle = root + "/StudyApp.app/Contents"
    resources = bundle + "/Resources"
    runtime = RUNTIME | {"mac_keychain.py"}
    top = {root + "/README.txt", bundle + "/Info.plist", bundle + "/MacOS/StudyApp", resources + "/RELEASE.txt"}
    required = top | {f"{resources}/local-companion/{name}" for name in runtime} | {f"{resources}/dist/index.html"}
    dirs = {root, root + "/StudyApp.app", bundle, bundle + "/MacOS", resources, resources + "/local-companion"}
    seen, files, totals = set(), set(), [0, 0]
    with ZipFile(path) as archive:
        for entry in archive.infolist():
            mode = entry.external_attr >> 16
            require(stat.S_IFMT(mode) in {0, stat.S_IFREG, stat.S_IFDIR}, "Linked or special macOS archive entry")
            parts = check_entry(entry.filename, entry.file_size, mode, entry.is_dir(), seen, totals)
            name = "/".join(parts)
            if name in dirs:
                require(entry.is_dir(), "Unexpected macOS directory type")
            elif name in top:
                require(not entry.is_dir(), "Unexpected macOS file type")
                if name == bundle + "/MacOS/StudyApp":
                    require(mode & 0o111, "macOS launcher mode missing")
            elif name.startswith(resources + "/local-companion/"):
                require(not entry.is_dir() and len(parts) == 6 and parts[-1] in runtime, "Non-runtime macOS companion entry")
            elif name.startswith(resources + "/dist"):
                require(len(parts) >= 5 and parts[4] == "dist", "Invalid macOS production directory")
                safe_dist(parts[4:], entry.is_dir())
            else:
                raise ValueError("Unexpected macOS archive entry")
            if not entry.is_dir(): files.add(name)
        require(required <= files, "Incomplete macOS runtime")
        def read(name, limit):
            with archive.open(name) as stream:
                raw = stream.read(limit + 1)
            require(len(raw) <= limit, "macOS release metadata too large")
            return raw
        marker(read, resources + "/RELEASE.txt", "StudyApp Local macOS", tag, reviewed_sha, arch)
        plist = plistlib.loads(read(bundle + "/Info.plist", 4096))
        require(plist.get("CFBundleExecutable") == "StudyApp" and plist.get("CFBundleShortVersionString") == tag[1:] and
                plist.get("CFBundleIdentifier") == "com.markellosecosystem.studyapp", "Unexpected macOS bundle identity")

def verify_portable(path, tag, reviewed_sha):
    require(path.stat().st_size <= MAX_COMPRESSED, "Portable archive exceeds limit")
    linux, arm64, x64 = portable_bases(tag)
    if path.name == linux: verify_linux(path, tag, reviewed_sha)
    elif path.name == arm64: verify_mac(path, tag, reviewed_sha, "arm64")
    elif path.name == x64: verify_mac(path, tag, reviewed_sha, "x64")
    else: raise ValueError("Invalid portable release name")

if __name__ == "__main__":
    import sys
    from pathlib import Path
    directory, tag, reviewed_sha = sys.argv[1:]
    require(re.fullmatch(r"v\d+\.\d+\.\d+", tag) and re.fullmatch(r"[a-f0-9]{40}", reviewed_sha), "Invalid release identity")
    for base in portable_bases(tag):
        verify_portable(Path(directory) / base, tag, reviewed_sha)
