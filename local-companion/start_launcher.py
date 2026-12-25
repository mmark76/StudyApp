"""Opt-in Windows Start-only launcher for StudyApp Local.

No elevation, background service, browser-origin trust, stop command, shell
argument interpolation, or silent activation. The existing managed BAT remains
the only start target. Native confirmation is required for every URI activation.
"""
from __future__ import annotations

import ctypes
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import stat
import time
import uuid

SCHEME = "studyapp-start"
REGISTRY_KEY = r"Software\Classes\studyapp-start"
URI = SCHEME + "://start"
TAG = re.compile(r"v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\Z")
OWNER = "StudyApp Start-only v1"
LINK_NAME = "StudyApp Local.lnk"
LAUNCHER = "Start StudyApp Local.bat"
CONFIGURE_BAT = "Configure StudyApp Start.bat"
DESKTOP_ICON = "StudyApp Desktop.ico"
STABLE_LAUNCHER = "StudyApp Start.bat"


class StartError(Exception):
    pass


def app_home(script: Path) -> Path:
    active = script.resolve().parent.parent
    home = active.parent.parent if active.parent.name == ".studyapp-versions" and TAG.fullmatch(active.name) else active
    if os.name == "nt" and not re.fullmatch(r"[A-Za-z]:", home.drive):
        raise StartError("Choose a local Windows installation folder.")
    for folder in (active, home):
        release = folder / "RELEASE.txt"
        try:
            if "product=StudyApp Local Windows" not in release.read_text(encoding="utf-8").splitlines():
                raise StartError("Run this only from an installed StudyApp Local package.")
        except (OSError, UnicodeError):
            raise StartError("Run this only from an installed StudyApp Local package.") from None
    if not (home / LAUNCHER).is_file() or not (home / "local-companion/launch_managed.py").is_file():
        raise StartError("StudyApp Local is incomplete. Use the verified Windows package.")
    return home


def handler_for(root: Path, handler: Path) -> bool:
    try:
        relative = handler.resolve().relative_to(root.resolve())
    except (OSError, ValueError):
        return False
    parts = relative.parts
    return parts == ("local-companion", "start_launcher.py") or (
        len(parts) == 4 and parts[0] == ".studyapp-versions" and bool(TAG.fullmatch(parts[1]))
        and parts[2:] == ("local-companion", "start_launcher.py")
    )


def protocol_command(python: Path, handler: Path) -> str:
    if any(not path.is_absolute() or any(ch in str(path) for ch in ('"', "\x00", "%", "\r", "\n"))
           for path in (python, handler)):
        raise StartError("The launcher location is not supported.")
    # Windows invokes a fixed executable and script, not a command shell. Only
    # one exact URI argument is accepted below, even if a website invokes it.
    return f'"{python}" "{handler}" "%1"'


def registry_values(key):
    import winreg
    return {winreg.EnumValue(key, i)[0]: winreg.EnumValue(key, i)[1]
            for i in range(winreg.QueryInfoKey(key)[1])}


def registry_children(key):
    import winreg
    return {winreg.EnumKey(key, i) for i in range(winreg.QueryInfoKey(key)[0])}


def registration(root: Path, key_name: str = REGISTRY_KEY):
    import winreg
    try:
        key = winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_name)
    except FileNotFoundError:
        return None
    with key:
        values = registry_values(key)
        if set(values) != {"", "URL Protocol", "StudyAppStartOwner", "StudyAppRoot", "StudyAppPython", "StudyAppHandler"} or registry_children(key) != {"shell"}:
            raise StartError("An existing launcher registration is not recognised; it was not changed.")
        if values["StudyAppStartOwner"] != OWNER or values["StudyAppRoot"] != str(root) or values["URL Protocol"] != "" or values[""] != "URL:StudyApp Start":
            raise StartError("A different Start launcher is registered; it was not changed.")
    try:
        python = Path(values["StudyAppPython"])
        handler = Path(values["StudyAppHandler"])
        if not handler_for(root, handler):
            raise StartError("An existing launcher registration is not recognised; it was not changed.")
        expected = protocol_command(python, handler)
        for suffix, children in ((r"\shell", {"open"}), (r"\shell\open", {"command"})):
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_name + suffix) as sub:
                if registry_values(sub) or registry_children(sub) != children:
                    raise StartError("An existing launcher registration is not recognised; it was not changed.")
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_name + r"\shell\open\command") as command:
            if registry_values(command) != {"": expected} or registry_children(command):
                raise StartError("An existing launcher command is not recognised; it was not changed.")
    except (TypeError, ValueError, OSError):
        raise StartError("An existing launcher registration is incomplete; it was not changed.") from None
    return (python, handler)


def install_registration(root: Path, python: Path, handler: Path, key_name: str = REGISTRY_KEY) -> bool:
    import winreg
    if not handler_for(root, handler):
        raise StartError("The StudyApp Start handler is outside the installation.")
    previous = registration(root, key_name)
    if previous:
        # A registered helper in an older retained version starts the original
        # managed BAT, which selects the active package. Never overwrite a
        # different user's installation or an unknown registration.
        if previous[0].is_file() and previous[1].is_file():
            return False
        raise StartError("StudyApp Start registration is stale. Remove it with Configure StudyApp Start, then enable again.")
    expected = protocol_command(python, handler)
    with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, key_name, 0, winreg.KEY_READ | winreg.KEY_WRITE) as key:
        if registry_children(key) or registry_values(key):
            raise StartError("A launcher registration appeared; it was not changed.")
        for name, value in {
            "": "URL:StudyApp Start", "URL Protocol": "", "StudyAppStartOwner": OWNER,
            "StudyAppRoot": str(root), "StudyAppPython": str(python), "StudyAppHandler": str(handler)
        }.items():
            winreg.SetValueEx(key, name, 0, winreg.REG_SZ, value)
    with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, key_name + r"\shell\open\command", 0, winreg.KEY_READ | winreg.KEY_WRITE) as command:
        if registry_children(command) or registry_values(command):
            raise StartError("An existing launcher command was not changed.")
        winreg.SetValueEx(command, "", 0, winreg.REG_SZ, expected)
    return True


def remove_registration(root: Path, key_name: str = REGISTRY_KEY):
    import winreg
    if registration(root, key_name) is None:
        return
    for suffix in (r"\shell\open\command", r"\shell\open", r"\shell", ""):
        winreg.DeleteKey(winreg.HKEY_CURRENT_USER, key_name + suffix)


SHORTCUT_SCRIPT = r"""
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
$folders = if ($env:STUDYAPP_START_TEST_FOLDERS) {
    $env:STUDYAPP_START_TEST_FOLDERS.Split([IO.Path]::PathSeparator)
} else {
    @($shell.SpecialFolders.Item('Desktop'), $shell.SpecialFolders.Item('Programs'))
}
$entries = @()
foreach ($folder in $folders) {
    if (-not (Test-Path -LiteralPath $folder -PathType Container)) { throw 'Shortcut folder unavailable' }
    $path = Join-Path $folder 'StudyApp Local.lnk'
    if (Test-Path -LiteralPath $path) {
        $shortcut = $shell.CreateShortcut($path)
        if ($shortcut.TargetPath -ne $env:STUDYAPP_START_TARGET -or
            $shortcut.WorkingDirectory -ne $env:STUDYAPP_START_ROOT -or $shortcut.Arguments) {
            throw 'An existing shortcut is not recognised'
        }
        $entries += @{Path=$path; Exists=$true}
    } else { $entries += @{Path=$path; Exists=$false} }
}
foreach ($entry in $entries) {
    if ($env:STUDYAPP_START_ACTION -eq 'enable' -and -not $entry.Exists) {
        $shortcut = $shell.CreateShortcut($entry.Path)
        $shortcut.TargetPath = $env:STUDYAPP_START_TARGET
        $shortcut.WorkingDirectory = $env:STUDYAPP_START_ROOT
        $shortcut.Description = 'Start StudyApp Local'
        if ($env:STUDYAPP_START_ICON) { $shortcut.IconLocation = $env:STUDYAPP_START_ICON + ',0' }
        $shortcut.Save()
    } elseif ($env:STUDYAPP_START_ACTION -eq 'enable' -and $entry.Exists -and $env:STUDYAPP_START_ICON) {
        $shortcut = $shell.CreateShortcut($entry.Path)
        if ($shortcut.TargetPath -eq $env:STUDYAPP_START_TARGET -and
            $shortcut.WorkingDirectory -eq $env:STUDYAPP_START_ROOT -and -not $shortcut.Arguments -and
            ([string]$shortcut.IconLocation).Trim() -in @('', ',0', ', 0')) {
            $shortcut.IconLocation = $env:STUDYAPP_START_ICON + ',0'
            $shortcut.Save()
        }
    } elseif ($env:STUDYAPP_START_ACTION -eq 'remove' -and $entry.Exists) {
        Remove-Item -LiteralPath $entry.Path -ErrorAction Stop
    }
}
"""


def shortcuts(root: Path, enable: bool, test_folders: tuple[Path, ...] | None = None):
    # Fixed script, environment values used as literal paths. The test-only
    # directory override is never read from the incoming URI or CLI.
    env = dict(os.environ, STUDYAPP_START_TARGET=str(root / LAUNCHER),
               STUDYAPP_START_ROOT=str(root), STUDYAPP_START_ACTION="enable" if enable else "remove")
    env.pop("STUDYAPP_START_TEST_FOLDERS", None)
    env.pop("STUDYAPP_START_ICON", None)
    if enable and (root / DESKTOP_ICON).is_file() and not (root / DESKTOP_ICON).is_symlink():
        env["STUDYAPP_START_ICON"] = str(root / DESKTOP_ICON)
    if test_folders:
        env["STUDYAPP_START_TEST_FOLDERS"] = os.pathsep.join(map(str, test_folders))
    powershell = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    result = subprocess.run([str(powershell), "-NoProfile", "-NonInteractive", "-Command", SHORTCUT_SCRIPT],
                            env=env, capture_output=True, timeout=30, check=False,
                            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if result.returncode:
        raise StartError("The shortcuts could not be configured. Existing unrecognised shortcuts were not overwritten.")


# A managed update may introduce this icon into an older installation. Keep
# the verified bytes at the original root, so a future update or rollback
# does not break the shortcut. Never overwrite a distinct existing file.
def normal_file(path: Path) -> bool:
    try:
        info = path.lstat()
        return stat.S_ISREG(info.st_mode) and not (getattr(info, "st_file_attributes", 0) & 0x400)
    except OSError:
        return False


def install_desktop_icon(root: Path, active: Path) -> Path | None:
    try:
        source, destination = active / DESKTOP_ICON, root / DESKTOP_ICON
        if not normal_file(source) or source.stat().st_size > 32768:
            return None
        data = source.read_bytes()
        if data[:4] != b"\x00\x00\x01\x00":
            return None
        if not destination.exists() and not destination.is_symlink():
            temporary = root / (".studyapp-icon-" + uuid.uuid4().hex)
            try:
                with temporary.open("xb") as stream:
                    stream.write(data)
                # Windows rename fails rather than replaces when a competing
                # destination appears. This code only runs on Windows.
                if os.name == "nt":
                    temporary.rename(destination)
                else:
                    os.link(temporary, destination)
            finally:
                temporary.unlink(missing_ok=True)
        if normal_file(destination) and destination.stat().st_size == len(data) and destination.read_bytes() == data:
            return destination
    except OSError:
        pass
    return None


REFRESH_ICON_SCRIPT = r"""
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
$folders = if ($env:STUDYAPP_START_TEST_FOLDERS) {
    $env:STUDYAPP_START_TEST_FOLDERS.Split([IO.Path]::PathSeparator)
} else {
    @($shell.SpecialFolders.Item('Desktop'), $shell.SpecialFolders.Item('Programs'))
}
foreach ($folder in $folders) {
    foreach ($name in @('StudyApp.lnk', 'StudyApp Local.lnk')) {
        try {
            $path = Join-Path $folder $name
            if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { continue }
            if ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
            $shortcut = $shell.CreateShortcut($path)
            $target = $shortcut.TargetPath
            if ($target -notin @((Join-Path $env:STUDYAPP_START_ROOT 'Start StudyApp Local.bat'),
                                (Join-Path $env:STUDYAPP_START_ROOT 'StudyApp Start.bat')) -or
                $shortcut.WorkingDirectory -ne $env:STUDYAPP_START_ROOT -or $shortcut.Arguments -or
                ([string]$shortcut.IconLocation).Trim() -notin @('', ',0', ', 0')) { continue }
            $shortcut.IconLocation = $env:STUDYAPP_START_ICON + ',0'
            $shortcut.Save()
        } catch { continue }
    }
}
"""


def refresh_desktop_icons(root: Path, active: Path, test_folders: tuple[Path, ...] | None = None):
    icon = install_desktop_icon(root, active)
    if icon is None or os.name != "nt":
        return
    env = dict(os.environ, STUDYAPP_START_ROOT=str(root), STUDYAPP_START_ICON=str(icon))
    env.pop("STUDYAPP_START_TEST_FOLDERS", None)
    if test_folders:
        env["STUDYAPP_START_TEST_FOLDERS"] = os.pathsep.join(map(str, test_folders))
    powershell = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    subprocess.run([str(powershell), "-NoProfile", "-NonInteractive", "-Command", REFRESH_ICON_SCRIPT],
                   env=env, capture_output=True, timeout=15, check=False,
                   creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def refresh_after_managed_activation(active: Path, managed_home: str):
    """Only update existing default-icon shortcuts after a verified update is active."""
    if os.name != "nt":
        return
    try:
        root = app_home(active / "local-companion/start_launcher.py")
        if root != Path(managed_home).resolve() or active.parent != root / ".studyapp-versions":
            return
        marker = active.parent / "active"
        # Trial starts before the original launcher commits the active marker.
        # Wait off the startup thread; a failed trial never changes a shortcut.
        for _ in range(40):
            if normal_file(marker) and marker.stat().st_size <= 64 and marker.read_text(encoding="ascii").strip() == active.name:
                refresh_desktop_icons(root, active)
                return
            time.sleep(.25)
    except (OSError, ValueError, UnicodeError, StartError, subprocess.SubprocessError):
        return


def message(text: str, flags: int = 0x40) -> int:
    return ctypes.windll.user32.MessageBoxW(None, text, "StudyApp Local", flags)


def listener_present() -> bool:
    try:
        with socket.create_connection(("127.0.0.1", 8767), timeout=.5):
            return True
    except ConnectionRefusedError:
        return False
    except OSError:
        # Do not assume a timed-out or unexpected port state is safe.
        return True


def launch(root: Path):
    if listener_present():
        message("Port 8767 is already in use or cannot be verified. Nothing was started. Use Check server in StudyApp.")
        return
    if message("Start StudyApp Local on this computer?\n\nΕκκίνηση StudyApp Local σε αυτόν τον υπολογιστή;", 0x4 | 0x20 | 0x100) != 6:
        return
    if listener_present():
        message("Port 8767 is already in use or cannot be verified. Nothing was started.")
        return
    # The only startup target is the verified installation's existing BAT.
    execute = ctypes.windll.shell32.ShellExecuteW
    execute.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p, ctypes.c_wchar_p, ctypes.c_wchar_p, ctypes.c_wchar_p, ctypes.c_int]
    execute.restype = ctypes.c_void_p
    result = execute(None, "open", str(root / LAUNCHER), None, str(root), 1)
    if int(result or 0) <= 32:
        raise StartError("StudyApp could not be started. Run Start StudyApp Local.bat directly.")


def configure(root: Path, script: Path):
    choice = message("Enable StudyApp Start from the browser and create Desktop / Start Menu shortcuts?\n"
                     "Yes: Enable both. No: Remove both. Cancel: Nothing changes.\n\n"
                     "Ναι: ενεργοποίηση. Όχι: αφαίρεση. Άκυρο: καμία αλλαγή.", 0x3 | 0x20 | 0x200)
    if choice == 6:
        python = Path(sys.executable).resolve()
        pythonw = python.with_name("pythonw.exe")
        if pythonw.is_file():
            python = pythonw
        created = install_registration(root, python, script)
        try:
            shortcuts(root, True)
        except (StartError, OSError, subprocess.SubprocessError):
            if created:
                remove_registration(root)
            raise
        message("StudyApp Start and shortcuts are enabled for this Windows account. Each browser Start requires confirmation.")
    elif choice == 7 and message("Remove StudyApp Start registration and its shortcuts?\nΑφαίρεση της εκκίνησης και των συντομεύσεων StudyApp;", 0x4 | 0x20 | 0x100) == 6:
        registration(root)
        shortcuts(root, False)
        remove_registration(root)
        message("StudyApp Start registration and matching shortcuts removed. The BAT files and your data remain.")


def dispatch(args: list[str], script: Path) -> int:
    if os.name != "nt":
        return 2
    if args not in (["--configure"], [URI], [URI + "/"]):
        return 2
    try:
        root = app_home(script)
        if args == ["--configure"]:
            configure(root, script.resolve())
        else:
            launch(root)
        return 0
    except (StartError, OSError, subprocess.SubprocessError, KeyError) as error:
        # Only known application errors are shown, never raw system command
        # arguments, paths or stack traces to the browser.
        message(str(error) if isinstance(error, StartError) else "StudyApp Start did not complete. Run Configure StudyApp Start.bat again.", 0x10)
        return 1


if __name__ == "__main__":
    raise SystemExit(dispatch(sys.argv[1:], Path(__file__)))
