import hashlib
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

    def test_no_unexpected_public_files_or_source_identity(self):
        info = self.fixture("public-draft")
        info["assets"].append({"name": "source.zip"})
        with self.assertRaises(ValueError):
            mirror.verify(info, self.directory, TAG, PUBLIC, "public-draft", PRIVATE)
        with self.assertRaises(ValueError):
            mirror.verify(self.fixture("public-draft"), self.directory, TAG, PUBLIC, "public-draft", "3" * 40)

if __name__ == "__main__":
    unittest.main()
