import os
import shutil
import subprocess
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, Mock
import uuid

import start_launcher as start


def fixture(root):
    root.mkdir(exist_ok=True)
    (root / "RELEASE.txt").write_text("product=StudyApp Local Windows\nversion=1.7.18\n", encoding="utf-8")
    (root / "local-companion").mkdir(exist_ok=True)
    (root / start.LAUNCHER).write_text("@echo off\n", encoding="utf-8")
    (root / "local-companion/launch_managed.py").touch()
    handler = root / "local-companion/start_launcher.py"
    handler.touch()
    return handler


class StartLauncherTests(unittest.TestCase):
    def test_exact_uri_only_and_versioned_root(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            handler = fixture(root)
            active = root / ".studyapp-versions/v1.7.18"
            active.parent.mkdir()
            candidate = fixture(active)
            self.assertEqual(start.app_home(candidate), root.resolve())
            self.assertTrue(start.handler_for(root, candidate))
            self.assertTrue(start.handler_for(root, handler))
            self.assertFalse(start.handler_for(root, root / "other.py"))
            with patch.object(start.os, "name", "nt"), patch.object(start, "app_home", return_value=root), patch.object(start, "launch") as launch:
                for args in (["studyapp-start://stop"], ["studyapp-start://start?cmd=other"], ["studyapp-start://start", "extra"], ["--unknown"]):
                    self.assertEqual(start.dispatch(args, handler), 2)
                launch.assert_not_called()
                self.assertEqual(start.dispatch([start.URI], handler), 0)
                launch.assert_called_once_with(root)

    def test_native_confirmation_checked_and_existing_listener_untouched(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            fixture(root)
            with patch.object(start, "listener_present", return_value=True), patch.object(start, "message") as msg:
                start.launch(root)
                self.assertIn("already in use", msg.call_args.args[0])
            with patch.object(start, "listener_present", return_value=False), patch.object(start, "message", return_value=7):
                start.launch(root)
            # If a listener starts after user confirmation, recheck instead of
            # opening or stopping a competing process.
            with patch.object(start, "listener_present", side_effect=[False, True]), patch.object(start, "message", return_value=6) as msg:
                start.launch(root)
                self.assertIn("already in use", msg.call_args.args[0])

    def test_icon_copy_preserves_existing_and_uses_verified_bytes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            active = root / "active"
            active.mkdir()
            source = active / start.DESKTOP_ICON
            source.write_bytes(b"\x00\x00\x01\x00test-icon")
            icon = root / start.DESKTOP_ICON
            self.assertEqual(start.install_desktop_icon(root, active), icon)
            self.assertEqual(icon.read_bytes(), source.read_bytes())
            self.assertEqual(start.install_desktop_icon(root, active), icon)
            icon.write_bytes(b"custom icon")
            self.assertIsNone(start.install_desktop_icon(root, active))
            self.assertEqual(icon.read_bytes(), b"custom icon")
            source.write_bytes(b"invalid")
            self.assertIsNone(start.install_desktop_icon(root, active))

    @unittest.skipUnless(os.name == "nt", "Windows shortcut icon integration")
    def test_refresh_only_recognized_default_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            fixture(root)
            active = root / ".studyapp-versions/v1.7.35"
            active.mkdir(parents=True)
            fixture(active)
            shutil.copyfile(Path(__file__).parent.parent / "installer" / start.DESKTOP_ICON,
                            active / start.DESKTOP_ICON)
            desktop, programs, missing = (root / n for n in ("Desktop", "Programs", "NoLinks"))
            for folder in (desktop, programs, missing):
                folder.mkdir()
            # Simulate the old installer and Configure StudyApp shortcuts.
            env = dict(os.environ, ROOT=str(root), DESKTOP=str(desktop), PROGRAMS=str(programs))
            ps = str(Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe")
            def shell(code):
                return subprocess.run([ps, "-NoProfile", "-NonInteractive", "-Command", code],
                                      env=env, check=True, capture_output=True, text=True).stdout.strip()
            shell(r"""
$ErrorActionPreference='Stop'
$shell=New-Object -ComObject WScript.Shell
foreach ($folder in @($env:DESKTOP,$env:PROGRAMS)) {
  $shortcut=$shell.CreateShortcut((Join-Path $folder 'StudyApp.lnk'))
  $shortcut.TargetPath=Join-Path $env:ROOT 'Start StudyApp Local.bat'
  $shortcut.WorkingDirectory=$env:ROOT
  if ($folder -eq $env:PROGRAMS) { $shortcut.IconLocation="$env:SystemRoot\System32\shell32.dll,1" }
  $shortcut.Save()
}
""")
            foreign = desktop / start.LINK_NAME
            foreign.write_bytes(b"foreign link")
            before = (programs / "StudyApp.lnk").read_bytes()
            start.refresh_desktop_icons(root, active, (desktop, programs, missing))
            result = shell(r"""
$shell=New-Object -ComObject WScript.Shell
$link=$shell.CreateShortcut((Join-Path $env:DESKTOP 'StudyApp.lnk'))
$link.IconLocation
$link.TargetPath
$link.WorkingDirectory
""").splitlines()
            self.assertEqual(result[0].replace(", ", ",").lower(),
                             (str(root / start.DESKTOP_ICON) + ",0").lower())
            self.assertEqual(result[1].lower(), str(root / start.LAUNCHER).lower())
            self.assertEqual(result[2].lower(), str(root).lower())
            self.assertEqual((programs / "StudyApp.lnk").read_bytes(), before)
            self.assertEqual(foreign.read_bytes(), b"foreign link")
            self.assertEqual(list(missing.iterdir()), [])
            updated = (desktop / "StudyApp.lnk").read_bytes()
            start.refresh_desktop_icons(root, active, (desktop, programs, missing))
            self.assertEqual((desktop / "StudyApp.lnk").read_bytes(), updated)

    @unittest.skipUnless(os.name == "nt", "Windows registry and shortcuts")
    def test_native_registration_and_shortcuts_preserve_conflicts(self):
        import winreg
        import sys
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            handler = fixture(root)
            key = r"Software\Classes\studyapp-start-test-" + uuid.uuid4().hex
            python = Path(sys.executable).resolve()
            try:
                self.assertTrue(start.install_registration(root, python, handler, key))
                self.assertEqual(start.registration(root, key), (python, handler))
                self.assertFalse(start.install_registration(root, python, handler, key))
                start.remove_registration(root, key)
                self.assertIsNone(start.registration(root, key))
                with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key) as foreign:
                    winreg.SetValue(foreign, "", winreg.REG_SZ, "Foreign")
                with self.assertRaises(start.StartError):
                    start.install_registration(root, python, handler, key)
                with self.assertRaises(start.StartError):
                    start.remove_registration(root, key)
                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key) as foreign:
                    self.assertEqual(winreg.QueryValue(foreign, ""), "Foreign")
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, key)
                folders = (root / "Desktop", root / "Programs")
                for folder in folders:
                    folder.mkdir()
                start.shortcuts(root, True, folders)
                for folder in folders:
                    self.assertTrue((folder / start.LINK_NAME).is_file())
                start.shortcuts(root, True, folders)
                start.shortcuts(root, False, folders)
                for folder in folders:
                    self.assertFalse((folder / start.LINK_NAME).exists())
                # A non-link occupying the exact filename must not be overwritten.
                conflict = folders[0] / start.LINK_NAME
                conflict.write_bytes(b"unrecognised")
                with self.assertRaises(start.StartError):
                    start.shortcuts(root, True, folders)
                self.assertEqual(conflict.read_bytes(), b"unrecognised")
            finally:
                # The test UUID key is isolated from the real launcher.
                for part in (r"\shell\open\command", r"\shell\open", r"\shell", ""):
                    try:
                        winreg.DeleteKey(winreg.HKEY_CURRENT_USER, key + part)
                    except OSError:
                        pass


if __name__ == "__main__":
    unittest.main()
