from pathlib import Path
import tempfile
import shutil
import subprocess
import sys
import unittest
from unittest.mock import patch
from zipfile import ZipFile

import launch_managed
import local_update


class UpdateTests(unittest.TestCase):
    def test_numeric_version_order_and_exact_release_assets(self):
        tag = "v1.10.0"
        self.assertGreater(local_update.version_tuple(tag), local_update.version_tuple("v1.9.9"))
        name = f"StudyApp-Local-Windows-Stable-{tag}.zip"
        endpoints = [f"{local_update.REPO}/releases/download/{tag}/{asset}" for asset in (name, name + ".sha256")]
        payload = {"tag_name": tag, "prerelease": False, "draft": False,
                   "assets": [{"name": u.rsplit("/", 1)[-1], "browser_download_url": u} for u in endpoints]}
        self.assertEqual(local_update.REPO, "https://github.com/mmark76/StudyApp-Releases")
        self.assertEqual(local_update.LATEST, "https://api.github.com/repos/mmark76/StudyApp-Releases/releases/latest")
        self.assertEqual(local_update.release_urls(payload, tag), tuple(endpoints))
        payload["assets"][1]["browser_download_url"] = endpoints[1].replace("StudyApp-Releases", "StudyApp")
        with self.assertRaises(local_update.UpdateError):
            local_update.release_urls(payload, tag)
        payload["assets"][1]["browser_download_url"] = endpoints[1]
        payload["assets"][0]["browser_download_url"] = "https://example.com/example.zip"
        with self.assertRaises(local_update.UpdateError):
            local_update.release_urls(payload, tag)

    def test_extraction_accepts_only_complete_package_and_no_unsafe_paths(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            archive = root / "update.zip"
            files = {"RELEASE.txt": "product=StudyApp Local Windows\nversion=1.8.0\n",
                     "dist/index.html": "", "local-companion/server.py": "",
                     "local-companion/local_update.py": "", "Start StudyApp Local.bat": ""}
            for i, rejected in enumerate(("", "../outside.txt", "dist/index.html:bad", "dist/INDEX.HTML", "dist/CON.txt")):
                with ZipFile(archive, "w") as zip_file:
                    for name, value in files.items():
                        zip_file.writestr(f"{local_update.PACKAGE}/{name}", value)
                    if rejected:
                        zip_file.writestr(f"{local_update.PACKAGE}/{rejected}", "bad")
                if rejected:
                    with self.assertRaises(local_update.UpdateError):
                        local_update.extract_package(archive, root / str(i), "v1.8.0")
                else:
                    self.assertEqual(local_update.read_tag(local_update.extract_package(archive, root / str(i), "v1.8.0")), "v1.8.0")
            self.assertFalse((root / "outside.txt").exists())

    def test_failed_restart_reuses_previous_package_and_keeps_activation_marker(self):
        class Process:
            def __init__(self, code): self.code = code
            def wait(self): return self.code
            def poll(self): return self.code

        with tempfile.TemporaryDirectory() as temp:
            home = Path(temp)
            versions = home / ".studyapp-versions"
            candidate = versions / "v1.8.0"
            (candidate / "local-companion").mkdir(parents=True)
            (candidate / "local-companion/server.py").touch()
            (candidate / "RELEASE.txt").write_text("product=StudyApp Local Windows\nversion=1.8.0\n")
            (versions / "pending").write_text("v1.8.0")
            with patch.object(launch_managed, "HOME", home), patch.object(launch_managed, "VERSIONS", versions), patch.object(launch_managed, "start", side_effect=[Process(local_update.RESTART), Process(1), Process(0)]) as start:
                self.assertEqual(launch_managed.main(), 0)
                self.assertEqual([call.args[0] for call in start.call_args_list], [home, candidate, home])
            self.assertFalse((versions / "active").exists())
            self.assertFalse((versions / "pending").exists())

    def test_two_successive_updates_use_same_launcher(self):
        class Process:
            def __init__(self, completion): self.completion = completion
            def wait(self): return self.completion()
            def poll(self): return None

        with tempfile.TemporaryDirectory() as temp:
            home = Path(temp)
            versions = home / ".studyapp-versions"
            tags = ["v1.8.0", "v1.9.0"]
            for tag in tags:
                candidate = versions / tag
                (candidate / "local-companion").mkdir(parents=True)
                (candidate / "local-companion/server.py").touch()
                (candidate / "RELEASE.txt").write_text(f"product=StudyApp Local Windows\nversion={tag[1:]}\n")
            def publish(tag):
                (versions / "pending").write_text(tag)
                return local_update.RESTART
            def start(root, ready=None):
                if ready:
                    ready.touch()
                if root == home:
                    return Process(lambda: publish(tags[0]))
                if root.name == tags[0]:
                    return Process(lambda: publish(tags[1]))
                return Process(lambda: 0)
            with patch.object(launch_managed, "HOME", home), patch.object(launch_managed, "VERSIONS", versions), patch.object(launch_managed, "start", side_effect=start):
                self.assertEqual(launch_managed.main(), 0)
            self.assertEqual((versions / "active").read_text(), tags[-1])
            self.assertTrue((versions / tags[0]).is_dir())

    def test_real_launcher_process_switches_package_under_same_interpreter(self):
        with tempfile.TemporaryDirectory() as temp:
            home = Path(temp)
            launcher = home / "local-companion"
            launcher.mkdir()
            for name in ("launch_managed.py", "local_update.py"):
                shutil.copyfile(Path(__file__).with_name(name), launcher / name)
            versions = home / ".studyapp-versions"
            candidate = versions / "v1.8.0"
            (candidate / "local-companion").mkdir(parents=True)
            (candidate / "RELEASE.txt").write_text("product=StudyApp Local Windows\nversion=1.8.0\n")
            (launcher / "server.py").write_text(
                "import os\nfrom pathlib import Path\n"
                "base = Path(os.environ['STUDYAPP_MANAGED_HOME'])\n"
                "(base / '.studyapp-versions' / 'pending').write_text('v1.8.0')\n"
                "raise SystemExit(42)\n", encoding="ascii",
            )
            (candidate / "local-companion/server.py").write_text(
                "import os, sys, time\nfrom pathlib import Path\n"
                "base = Path(os.environ['STUDYAPP_MANAGED_HOME'])\n"
                "(base / 'started-with.txt').write_text(sys.executable, encoding='utf-8')\n"
                "Path(os.environ['STUDYAPP_UPDATE_READY']).touch()\n"
                "for _ in range(50):\n"
                "    if (base / '.studyapp-versions' / 'active').exists(): break\n"
                "    time.sleep(0.1)\n"
                "else: raise SystemExit(1)\n", encoding="ascii",
            )
            result = subprocess.run([sys.executable, str(launcher / "launch_managed.py")], capture_output=True, timeout=15)
            self.assertEqual(result.returncode, 0, result.stderr.decode(errors="replace"))
            self.assertEqual((versions / "active").read_text(), "v1.8.0")
            self.assertEqual(Path((home / "started-with.txt").read_text()).resolve(), Path(sys.executable).resolve())
            self.assertTrue((launcher / "server.py").is_file())


if __name__ == "__main__":
    unittest.main()
