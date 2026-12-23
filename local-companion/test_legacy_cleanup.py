from pathlib import Path
import hashlib
import tempfile
import unittest
from unittest.mock import patch

import legacy_cleanup


class CleanupTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.home = Path(self.temp.name).resolve() / "App"
        self.companion = self.home / "local-companion"
        self.companion.mkdir(parents=True)
        self.interpreter = self.companion / ".chatgpt-plan-venv/Scripts/python.exe"
        self.interpreter.parent.mkdir(parents=True)
        self.interpreter.touch()
        self.active = self.home / ".studyapp-versions/v1.7.9"
        self.active.mkdir(parents=True)
        (self.active.parent / "active").write_text("v1.7.9", encoding="ascii")
        (self.active / "RELEASE.txt").write_text(
            "product=StudyApp Local Windows\nversion=1.7.9\nlauncher=Start StudyApp Local.bat\n",
            encoding="ascii",
        )
        self.tag = "v1.7.4"
        (self.home / "RELEASE.txt").write_text(
            "product=StudyApp Local Windows\nversion=1.7.4\nlauncher=Start StudyApp Local.bat\nsource_sha=fixture\n",
            encoding="ascii",
        )
        anchors = {}
        for path in legacy_cleanup.ANCHORS:
            content = ("anchor:" + path).encode()
            (self.home / path).write_bytes(content)
            anchors[path] = hashlib.sha256(content).hexdigest()
        self.eligible = "Enable Launch Button.bat"
        self.modified = "Disable Launch Button.bat"
        self.test_file = "local-companion/test_create_quiz.py"
        self.files = {self.eligible: "obsolete", self.modified: "original", self.test_file: "test"}
        historical = {self.tag: {"source": "fixture", "files": {p: hashlib.sha256(v.encode()).hexdigest() for p,v in self.files.items()}}}
        for p, content in self.files.items():
            (self.home / p).write_text(content, encoding="ascii")
        (self.home / self.modified).write_text("customized", encoding="ascii")
        (self.home / "unrelated.bat").write_text("keep", encoding="ascii")
        (self.active / self.eligible).write_text("rollback stays", encoding="ascii")
        history = self.home.parent / "Chat History"
        history.mkdir()
        (history / "history.txt").write_text("keep", encoding="ascii")
        for patcher in [patch.object(legacy_cleanup, "ANCHORS", anchors),
                        patch.object(legacy_cleanup, "HISTORICAL_RELEASES", historical),
                        patch.object(legacy_cleanup, "registration_present", return_value=False)]:
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_preview_and_selected_move_are_reversible_and_do_not_touch_user_files(self):
        preview = legacy_cleanup.preview(self.home, self.active, self.interpreter)
        self.assertEqual(preview["sourceTag"], self.tag)
        states = {item["path"]: item["status"] for item in preview["files"]}
        self.assertEqual(states, {self.eligible: "eligible", self.modified: "modified", self.test_file: "eligible"})
        self.assertTrue((self.home / self.eligible).exists())
        result = legacy_cleanup.quarantine(self.home, self.active, self.interpreter, self.tag,
                                           [self.eligible, self.modified, self.test_file])
        self.assertEqual({i["path"]:i["status"] for i in result["files"]},
                         {self.eligible:"moved",self.modified:"modified",self.test_file:"moved"})
        backup = self.home / result["backup"]
        self.assertEqual((backup / self.eligible).read_text(), "obsolete")
        self.assertEqual((backup / self.test_file).read_text(), "test")
        self.assertFalse((self.home / self.eligible).exists())
        self.assertEqual((self.home / self.modified).read_text(), "customized")
        self.assertEqual((self.home / "unrelated.bat").read_text(), "keep")
        self.assertEqual((self.active / self.eligible).read_text(), "rollback stays")
        self.assertEqual((self.home.parent / "Chat History/history.txt").read_text(), "keep")
        self.assertEqual(legacy_cleanup.quarantine(self.home, self.active, self.interpreter, self.tag, [self.eligible])["files"][0]["status"], "missing")

    def test_modified_after_review_and_registered_wrapper_are_preserved(self):
        legacy_cleanup.preview(self.home, self.active, self.interpreter)
        (self.home / self.test_file).write_text("new changes", encoding="ascii")
        with patch.object(legacy_cleanup, "registration_present", return_value=True):
            result = legacy_cleanup.quarantine(self.home, self.active, self.interpreter, self.tag, [self.eligible, self.test_file])
        self.assertIsNone(result["backup"])
        self.assertEqual([x["status"] for x in result["files"]], ["registered", "modified"])
        self.assertTrue((self.home / self.eligible).exists())
        self.assertEqual((self.home / self.test_file).read_text(), "new changes")

    def test_unrecognized_roots_and_unreviewed_paths_are_rejected(self):
        for selected in [["../other"], ["unrelated.bat"], [self.eligible, self.eligible], []]:
            with self.assertRaises(legacy_cleanup.CleanupError):
                legacy_cleanup.quarantine(self.home, self.active, self.interpreter, self.tag, selected)
        with self.assertRaises(legacy_cleanup.CleanupError):
            legacy_cleanup.preview(self.home, self.active, self.home / "python.exe")
        anchor = self.home / "Start StudyApp Local.bat"
        original = anchor.read_bytes()
        anchor.write_bytes(b"modified launcher")
        with self.assertRaises(legacy_cleanup.CleanupError):
            legacy_cleanup.preview(self.home, self.active, self.interpreter)
        anchor.write_bytes(original)
        (self.active.parent / "active").write_text("v1.7.10", encoding="ascii")
        with self.assertRaises(legacy_cleanup.CleanupError):
            legacy_cleanup.preview(self.home, self.active, self.interpreter)
        self.assertTrue((self.home / self.eligible).exists())

    def test_symlink_or_hardlink_is_not_moved(self):
        import os
        target = self.home / "personal.txt"
        target.write_text("obsolete", encoding="ascii")
        path = self.home / self.eligible
        path.unlink()
        os.link(target, path)
        self.assertEqual(legacy_cleanup.preview(self.home, self.active, self.interpreter)["files"][1]["status"], "unsafe")
        result = legacy_cleanup.quarantine(self.home, self.active, self.interpreter, self.tag, [self.eligible])
        self.assertIsNone(result["backup"])
        self.assertEqual(target.read_text(), "obsolete")
        self.assertTrue(path.exists())
        path.unlink()
        if os.name != "nt":  # Windows symlinks may require developer-mode privileges.
            path.symlink_to(target)
            self.assertEqual(legacy_cleanup.quarantine(self.home, self.active, self.interpreter, self.tag, [self.eligible])["files"][0]["status"], "unsafe")
            self.assertTrue(path.is_symlink())


if __name__ == "__main__":
    unittest.main()
