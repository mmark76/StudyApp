"""Desktop-specific paths and guarded runtime capabilities."""
import os
import sys
import subprocess
from pathlib import Path


def desktop_name() -> str:
    if os.name == "nt":
        return "windows"
    if sys.platform == "darwin":
        return "macos"
    if sys.platform.startswith("linux"):
        return "linux"
    return "unsupported"


def profile_data_root() -> Path:
    platform = desktop_name()
    if platform == "windows":
        return Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local")) / "MarkellosStudyApp"
    if platform == "macos":
        return Path.home() / "Library" / "Application Support" / "MarkellosStudyApp"
    xdg = Path(os.environ.get("XDG_DATA_HOME", str(Path.home() / ".local" / "share")))
    return (xdg if xdg.is_absolute() else Path.home() / ".local" / "share") / "MarkellosStudyApp"


def posix_documents_folder() -> Path:
    # Linux XDG may localize the Documents name; never invoke a shell.
    if desktop_name() == "linux":
        try:
            result = subprocess.run(["xdg-user-dir", "DOCUMENTS"], capture_output=True,
                                    text=True, timeout=3, check=True).stdout.strip()
            candidate = Path(result)
            if candidate.is_absolute() and candidate.is_dir():
                return candidate.resolve()
        except (OSError, ValueError, subprocess.SubprocessError):
            pass
    candidate = Path.home() / "Documents"
    return candidate.resolve() if candidate.is_dir() else Path.home().resolve()


def open_posix_folder(path: Path) -> None:
    command = "open" if desktop_name() == "macos" else "xdg-open"
    subprocess.Popen([command, str(path)], stdin=subprocess.DEVNULL,
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
