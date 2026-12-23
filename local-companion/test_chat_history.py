import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import uuid

import chat_history as history


class ChatHistoryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.documents = self.root / "Actual Documents"
        self.documents.mkdir()
        self.config = self.root / "AppData" / "StudyApp"
        self.archive = history.ChatHistory(self.config, lambda: self.documents)

    def tearDown(self):
        self.temp.cleanup()

    def configure(self, enabled=True, base=None):
        data = {"confirmed": True, "enabled": enabled}
        if base is not None:
            data["baseFolder"] = str(base)
        return self.archive.configure(data)

    def pair(self, generation, provider="ollama", connection=None, answer="Answer"):
        return {"id": uuid.uuid4().hex, "provider": provider, "connectionId": connection,
                "generation": generation, "question": "Question", "answer": answer}

    def folder(self):
        return self.documents / "StudyApp" / "Chat History"

    def test_default_is_lazy_and_opt_in_only(self):
        status = self.archive.status()
        self.assertFalse(status["enabled"])
        self.assertEqual(status["folder"], str(self.folder()))
        self.assertFalse(self.config.exists())
        self.assertFalse(self.folder().exists())
        self.assertEqual(self.archive.append(self.pair(status["generation"]), None), {"saved": False})
        self.assertFalse(self.folder().exists())
        with self.assertRaises(history.HistoryError):
            self.archive.configure({"enabled": True})
        configured = self.configure()
        self.assertTrue(configured["enabled"])
        self.assertTrue(self.folder().is_dir())
        self.assertFalse((self.folder() / "chat-history.json").exists())

    def test_restore_complete_pairs_and_provider_connection_isolation(self):
        generation = self.configure()["generation"]
        pairs = [self.pair(generation), self.pair(generation, "lm-studio"), self.pair(generation, "chatgpt", "connection-a"),
                 self.pair(generation, "chatgpt", "connection-b")]
        for pair in pairs:
            self.assertEqual(self.archive.append(pair, pair["connectionId"]), {"saved": True})
        restarted = history.ChatHistory(self.config, lambda: self.documents)
        for pair in pairs:
            result = restarted.read({"provider": pair["provider"], "connectionId": pair["connectionId"]}, pair["connectionId"])
            self.assertEqual(result["turns"], [{key: pair[key] for key in ("id", "question", "answer")}])
        with self.assertRaises(history.HistoryError):
            restarted.read({"provider": "chatgpt", "connectionId": "connection-a"}, "connection-b")
        raw = (self.folder() / "chat-history.json").read_text()
        self.assertNotIn("connection-a", raw)
        self.assertNotIn("connection-b", raw)

    def test_disable_and_change_folder_preserve_old_archive(self):
        generation = self.configure()["generation"]
        pair = self.pair(generation)
        self.archive.append(pair, None)
        raw = (self.folder() / "chat-history.json").read_bytes()
        disabled = self.configure(False)
        self.assertNotEqual(disabled["generation"], generation)
        self.assertEqual(self.archive.append(self.pair(generation), None), {"saved": False})
        self.assertEqual(self.archive.read({"provider": "ollama"}, None)["turns"], [])
        self.assertEqual((self.folder() / "chat-history.json").read_bytes(), raw)
        new_parent = self.root / "Different data folder"
        new_parent.mkdir()
        moved = self.configure(True, new_parent)
        self.assertEqual(moved["folder"], str(new_parent / "StudyApp" / "Chat History"))
        self.assertEqual(self.archive.read({"provider": "ollama"}, None)["turns"], [])
        self.assertEqual((self.folder() / "chat-history.json").read_bytes(), raw)

    def test_confirmed_clear_only_owned_file_and_invalidates_stale_writes(self):
        generation = self.configure()["generation"]
        self.archive.append(self.pair(generation), None)
        other = self.folder() / "user-file.txt"
        other.write_text("unchanged")
        with self.assertRaises(history.HistoryError):
            self.archive.clear({})
        removed = self.archive.clear({"confirmed": True})
        self.assertNotEqual(removed["generation"], generation)
        self.assertEqual(other.read_text(), "unchanged")
        self.assertFalse((self.folder() / "chat-history.json").exists())
        self.assertEqual(self.archive.append(self.pair(generation), None), {"saved": False})

    def test_malformed_and_linked_data_never_overwritten(self):
        generation = self.configure()["generation"]
        file = self.folder() / "chat-history.json"
        file.write_text("unrelated")
        with self.assertRaises(history.HistoryError):
            self.archive.append(self.pair(generation), None)
        with self.assertRaises(history.HistoryError):
            self.archive.clear({"confirmed": True})
        self.assertEqual(file.read_text(), "unrelated")
        file.unlink()
        target = self.root / "private.txt"
        target.write_text("private")
        try:
            file.symlink_to(target)
        except (OSError, NotImplementedError):
            self.skipTest("Symlinks not available on this platform")
        with self.assertRaises(history.HistoryError):
            self.archive.append(self.pair(generation), None)
        self.assertEqual(target.read_text(), "private")

    def test_limits_and_duplicate_pairs_preserve_existing(self):
        generation = self.configure()["generation"]
        pair = self.pair(generation)
        with patch.object(history, "MAX_TURNS", 1):
            self.archive.append(pair, None)
            self.assertEqual(self.archive.append(pair, None), {"saved": True})
            with self.assertRaises(history.HistoryError):
                self.archive.append(self.pair(generation), None)
            with self.assertRaises(history.HistoryError):
                self.archive.append({**pair, "answer": "different"}, None)
        self.assertEqual(len(self.archive.read({"provider": "ollama"}, None)["turns"]), 1)

    def test_disabling_unavailable_folder_does_not_require_access(self):
        generation = self.configure()["generation"]
        self.documents.rename(self.root / "Unavailable Documents")
        disabled = self.configure(False)
        self.assertFalse(disabled["enabled"])
        self.assertNotEqual(disabled["generation"], generation)

    def test_reject_relative_or_nonexistent_parent(self):
        for folder in ("relative", self.root / "missing"):
            with self.assertRaises(history.HistoryError):
                self.configure(True, folder)
        self.assertFalse(self.folder().exists())


if __name__ == "__main__":
    unittest.main()
