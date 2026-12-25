import hashlib
import io
import plistlib
import tarfile
from zipfile import ZipInfo
import portable_release as portable
import importlib.util
import re
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

spec = importlib.util.spec_from_file_location("mirror", Path(__file__).with_name("verify-public-release.py"))
mirror = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mirror)
TAG, PRIVATE, PUBLIC = "v1.7.9", "1" * 40, "2" * 40

class MirrorTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.directory = Path(self.temp.name)
        self.names = mirror.asset_names(TAG)

    def fixture(self, mode="private", bad_entry=None):
        with ZipFile(self.directory / self.names[0], "w") as archive:
            root = mirror.ROOT
            for name in mirror.TOP - {"RELEASE.txt"}:
                archive.writestr(f"{root}/{name}", "runtime")
            archive.writestr(f"{root}/RELEASE.txt", f"product=StudyApp Local Windows\nversion={TAG[1:]}\nsource_sha={PRIVATE}\n")
            for name in mirror.COMPANION | {"chat_history.py", "legacy_cleanup.py", "managed_ollama.py", "local_stream.py", "openai_direct.py", "desktop_platform.py"}:
                archive.writestr(f"{root}/local-companion/{name}", "runtime")
            archive.writestr(f"{root}/dist/index.html", "runtime")
            if bad_entry:
                archive.writestr(bad_entry, "unsafe")
        (self.directory / self.names[2]).write_bytes(b"MZ test-only setup")
        for name in (self.names[0], self.names[2]):
            data = (self.directory / name).read_bytes()
            (self.directory / (name + ".sha256")).write_text(f"{hashlib.sha256(data).hexdigest()}  {name}\n", encoding="ascii")
        assets = []
        for name in self.names:
            data = (self.directory / name).read_bytes()
            assets.append({"name": name, "state": "uploaded", "size": len(data), "digest": "sha256:" + hashlib.sha256(data).hexdigest()})
        if mode == "private":
            assets.extend({"name": f"StudyApp-Stable-{TAG}.zip{suffix}"} for suffix in ("", ".sha256"))
        return {"tag_name": TAG, "target_commitish": PRIVATE if mode == "private" else PUBLIC,
                "draft": mode == "public-draft", "prerelease": False, "assets": assets}

    def test_exact_private_and_public_assets(self):
        for mode, sha in (("private", PRIVATE), ("public-draft", PUBLIC), ("public-stable", PUBLIC)):
            mirror.verify(self.fixture(mode), self.directory, TAG, sha, mode, PRIVATE)

    def test_runtime_companion_allowlists_remain_in_sync(self):
        # The staging manifest is independent of the public verifier. A new
        # reviewed runtime file must be explicitly permitted on both sides.
        staging = Path(__file__).with_name("prepare-studyapp-local-package.mjs").read_text(encoding="utf-8")
        manifest = re.search(r"const requiredCompanionFiles = \[([\s\S]*?)\];", staging)
        self.assertIsNotNone(manifest)
        staged_names = set(re.findall(r'"([^"]+)"', manifest.group(1)))
        self.assertEqual(staged_names, mirror.COMPANION | mirror.OPTIONAL_COMPANION)
        self.assertIn("start_launcher.py", staged_names)
        self.assertIn("easy_start.py", staged_names)
        self.assertIn("Easy Start StudyApp.bat", mirror.OPTIONAL_TOP)
        self.assertIn("StudyApp Start.bat", mirror.OPTIONAL_TOP)
        self.assertIn("Configure StudyApp Start.bat", mirror.OPTIONAL_TOP)

    def test_new_windows_releases_require_desktop_icon(self):
        new_tag = "v1.7.35"
        path = self.directory / self.names[0]
        self.fixture()
        # Rewrite the fixture release marker with the new release identity.
        with ZipFile(path) as old:
            files = {entry.filename: old.read(entry) for entry in old.infolist()}
        files[f"{mirror.ROOT}/RELEASE.txt"] = f"product=StudyApp Local Windows\nversion={new_tag[1:]}\nsource_sha={PRIVATE}\n".encode()
        with ZipFile(path, "w") as archive:
            for name, data in files.items():
                archive.writestr(name, data)
        with self.assertRaisesRegex(ValueError, "icon missing"):
            mirror.verify_windows_zip(path, new_tag, PRIVATE)
        with ZipFile(path, "a") as archive:
            archive.write(Path(__file__).parent.parent / "installer/StudyApp Desktop.ico", f"{mirror.ROOT}/StudyApp Desktop.ico")
        mirror.verify_windows_zip(path, new_tag, PRIVATE)

    def test_windows_start_launcher_requires_the_complete_optional_pair(self):
        for entries, succeeds in ((("Configure StudyApp Start.bat", "local-companion/start_launcher.py"), True),
                                   (("Configure StudyApp Start.bat",), False),
                                   (("local-companion/start_launcher.py",), False)):
            self.fixture()
            with ZipFile(self.directory / self.names[0], "a") as archive:
                for entry in entries:
                    archive.writestr(f"{mirror.ROOT}/{entry}", "reviewed fixture")
            if succeeds:
                mirror.verify_windows_zip(self.directory / self.names[0], TAG, PRIVATE)
            else:
                with self.assertRaises(ValueError):
                    mirror.verify_windows_zip(self.directory / self.names[0], TAG, PRIVATE)

    def test_windows_easy_start_requires_the_complete_optional_pair(self):
        for entries, succeeds in ((("Easy Start StudyApp.bat", "StudyApp Start.bat", "local-companion/easy_start.py"), True),
                                   (("Easy Start StudyApp.bat", "local-companion/easy_start.py"), False),
                                   (("StudyApp Start.bat",), False)):
            self.fixture()
            with ZipFile(self.directory / self.names[0], "a") as archive:
                for entry in entries:
                    archive.writestr(f"{mirror.ROOT}/{entry}", "runtime" if entry == "StudyApp Start.bat" else "reviewed fixture")
            if succeeds:
                mirror.verify_windows_zip(self.directory / self.names[0], TAG, PRIVATE)
            else:
                with self.assertRaises(ValueError):
                    mirror.verify_windows_zip(self.directory / self.names[0], TAG, PRIVATE)

    def test_old_release_without_installer_rejected(self):
        info = self.fixture()
        info["assets"] = [asset for asset in info["assets"] if ".exe" not in asset["name"]]
        with self.assertRaises(ValueError):
            mirror.verify(info, self.directory, TAG, PRIVATE, "private")

    def test_private_artifacts_never_leak_development_or_data(self):
        for entry in ("StudyApp-Local-Windows/local-companion/test_server.py",
                      "StudyApp-Local-Windows/local-companion/test_managed_ollama.py",
                      "StudyApp-Local-Windows/local-companion/test_local_stream.py",
                      "StudyApp-Local-Windows/local-companion/test_openai_direct.py",
                      "StudyApp-Local-Windows/local-companion/unreviewed_runtime.py",
                      "StudyApp-Local-Windows/local-companion/token.json",
                      "StudyApp-Local-Windows/dist/app.js.map",
                      "StudyApp-Local-Windows/dist/.git/config",
                      "StudyApp-Local-Windows/../source.zip",
                      "StudyApp-Local-Windows/Chat History/history.json",
                      "StudyApp-Local-Windows/src/file.ts"):
            with self.subTest(entry=entry), self.assertRaises(ValueError):
                mirror.verify(self.fixture(bad_entry=entry), self.directory, TAG, PRIVATE, "private")

    def test_digest_and_checksum_fail_closed(self):
        info = self.fixture()
        info["assets"][0]["digest"] = "sha256:" + "0" * 64
        with self.assertRaises(ValueError):
            mirror.verify(info, self.directory, TAG, PRIVATE, "private")
        info = self.fixture()
        checksum = self.directory / self.names[1]
        checksum.write_text("0" * 64 + "  " + self.names[0] + "\n")
        data = checksum.read_bytes()
        info["assets"][1].update(size=len(data), digest="sha256:" + hashlib.sha256(data).hexdigest())
        with self.assertRaises(ValueError):
            mirror.verify(info, self.directory, TAG, PRIVATE, "private")


    def portable_fixture(self, mode="private", bad_linux=None, bad_mac=None, wrong_arch=False):
        info = self.fixture(mode)
        linux, arm64, x64 = portable.portable_bases(TAG)
        with tarfile.open(self.directory / linux, "w:gz") as archive:
            root = "StudyApp-Local-Linux"
            files = {f"{root}/README.txt": b"portable", f"{root}/Start StudyApp Local.sh": b"launcher",
                     f"{root}/dist/index.html": b"fixture", f"{root}/RELEASE.txt":
                     f"product=StudyApp Local Linux\nversion={TAG[1:]}\nsource_sha={PRIVATE}\n".encode()}
            files.update({f"{root}/local-companion/{name}": b"fixture" for name in portable.RUNTIME})
            if bad_linux: files[bad_linux] = b"must not publish"
            for name, data in files.items():
                entry = tarfile.TarInfo(name)
                entry.size, entry.mode = len(data), 0o755 if name.endswith(".sh") else 0o644
                archive.addfile(entry, io.BytesIO(data))
        for base, arch in ((arm64, "arm64"), (x64, "x64")):
            root = "StudyApp for macOS"
            bundle = root + "/StudyApp.app/Contents"
            resources = bundle + "/Resources"
            with ZipFile(self.directory / base, "w") as archive:
                files = {f"{root}/README.txt": b"portable", f"{bundle}/MacOS/StudyApp": b"launcher",
                         f"{resources}/dist/index.html": b"fixture", f"{resources}/RELEASE.txt":
                         f"product=StudyApp Local macOS\nversion={TAG[1:]}\nsource_sha={PRIVATE}\narchitecture={'bad' if wrong_arch else arch}\n".encode(),
                         f"{bundle}/Info.plist": plistlib.dumps({"CFBundleExecutable": "StudyApp",
                         "CFBundleShortVersionString": TAG[1:], "CFBundleIdentifier": "com.markellosecosystem.studyapp"})}
                files.update({f"{resources}/local-companion/{name}": b"fixture" for name in portable.RUNTIME | {"mac_keychain.py"}})
                if bad_mac: files[bad_mac] = b"must not publish"
                for name, data in files.items():
                    entry = ZipInfo(name)
                    entry.create_system = 3
                    entry.external_attr = (0o100755 if name.endswith("/MacOS/StudyApp") else 0o100644) << 16
                    archive.writestr(entry, data)
        for base in (linux, arm64, x64):
            data = (self.directory / base).read_bytes()
            (self.directory / (base + ".sha256")).write_text(f"{hashlib.sha256(data).hexdigest()}  {base}\n", encoding="ascii")
        for name in portable.portable_names(TAG):
            data = (self.directory / name).read_bytes()
            info["assets"].append({"name": name, "state": "uploaded", "size": len(data), "digest": "sha256:" + hashlib.sha256(data).hexdigest()})
        return info

    def test_exact_native_assets_and_legacy_windows_compatibility(self):
        for mode, sha in (("private", PRIVATE), ("public-draft", PUBLIC), ("public-stable", PUBLIC)):
            mirror.verify(self.portable_fixture(mode), self.directory, TAG, sha, mode, PRIVATE)

    def test_portable_package_allowlists_sync_with_stage_scripts(self):
        for script, expected in (("prepare-studyapp-linux-package.mjs", portable.RUNTIME),
                                 ("prepare-studyapp-macos-package.mjs", portable.RUNTIME | {"mac_keychain.py"})):
            manifest = re.search(r"const (?:requiredCompanionFiles|companionFiles) = \[([\s\S]*?)\];",
                                 Path(__file__).with_name(script).read_text(encoding="utf-8"))
            self.assertIsNotNone(manifest)
            self.assertEqual(set(re.findall(r'"([^"]+)"', manifest.group(1))), expected)

    def test_portable_partial_set_and_source_leaks_rejected(self):
        info = self.portable_fixture()
        info["assets"] = info["assets"][:-1]
        with self.assertRaises(ValueError):
            mirror.verify(info, self.directory, TAG, PRIVATE, "private")
        for args in ({"bad_linux": "StudyApp-Local-Linux/local-companion/test_server.py"},
                     {"bad_linux": "StudyApp-Local-Linux/../private.txt"},
                     {"bad_mac": "StudyApp for macOS/StudyApp.app/Contents/Resources/local-companion/raw-data.json"},
                     {"bad_mac": "StudyApp for macOS/StudyApp.app/Contents/Resources/dist/.env"},
                     {"wrong_arch": True}):
            with self.subTest(args=args), self.assertRaises(ValueError):
                mirror.verify(self.portable_fixture(**args), self.directory, TAG, PRIVATE, "private")

    def test_no_unexpected_public_files_or_source_identity(self):
        info = self.fixture("public-draft")
        info["assets"].append({"name": "source.zip"})
        with self.assertRaises(ValueError):
            mirror.verify(info, self.directory, TAG, PUBLIC, "public-draft", PRIVATE)
        with self.assertRaises(ValueError):
            mirror.verify(self.fixture("public-draft"), self.directory, TAG, PUBLIC, "public-draft", "3" * 40)

if __name__ == "__main__":
    unittest.main()
