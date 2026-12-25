import http.client
import json
import os
import socket
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

import chat_history
import server
import study_outputs

ID = "20261224T072000123Z-" + "a" * 32
SAMPLES = {
    "learning-goals": {"items": ["Explain the concept."]},
    "key-points": {"items": ["Key point."]},
    "important-terms": {"terms": [{"term": "Concept", "definition": "Definition."}]},
    "summaries": "Summary and main points.",
    "flashcards": {"cards": [{"question": "Question?", "answer": "Απάντηση", "tags": []}]},
    "quizzes": {"questions": [{"question": "What is correct?", "options": ["A", "B", "C", "D"],
                              "correctIndex": 0, "explanation": "A is correct."}]},
    "study-roadmaps": {"kind": "manual", "sections": {key: ("Read" if key == "contents" else "")
                                                        for key in study_outputs.ROADMAP_KEYS}},
    "review": "The answer follows from the definition.",
    "progress": "Review your cards next week.",
}


class OutputTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.documents = Path(self.temp.name)
        self.store = study_outputs.StudyOutputs(lambda: self.documents)

    def tearDown(self):
        self.temp.cleanup()

    def body(self, tool="flashcards", identifier=ID):
        return {"tool": tool, "id": identifier, "title": "Synthetic title", "content": SAMPLES[tool]}

    def test_lazy_folders_and_real_files_coexist_with_app_and_history(self):
        self.assertFalse((self.documents / "StudyApp").exists())
        root = self.documents / "StudyApp"
        app = root / "App"
        app.mkdir(parents=True)
        history = root / "Chat History"
        history.mkdir()
        (app / "unchanged.txt").write_text("runtime")
        (history / "unchanged.txt").write_text("history")
        for tool, (folder, extension) in study_outputs.FOLDERS.items():
            body = self.body(tool)
            directory = root / folder
            self.assertFalse(directory.exists())
            self.assertEqual(self.store.prepare({"tool": tool}), {"prepared": True})
            self.assertEqual(list(directory.iterdir()), [])
            self.assertEqual(self.store.write(body), {"saved": True})
            file = directory / (ID + "." + extension)
            saved = file.read_text(encoding="utf-8")
            if extension == "json":
                self.assertEqual(json.loads(saved)["content"], body["content"])
            else:
                self.assertIn(body["content"], saved)
            self.assertEqual(self.store.write(body), {"saved": True})
            self.assertEqual(list(directory.iterdir()), [file])
            other_id = ID[:-1] + "b"
            self.assertEqual(self.store.write(self.body(tool, other_id)), {"saved": True})
            self.assertEqual(len(list(directory.iterdir())), 2)
            self.assertEqual(file.read_text(encoding="utf-8"), saved)
        self.assertEqual((app / "unchanged.txt").read_text(), "runtime")
        self.assertEqual((history / "unchanged.txt").read_text(), "history")

    def test_bad_payload_and_no_overwrite(self):
        for body in (
            {"tool": "../App"},
            {"tool": "flashcards", "path": str(self.documents)},
        ):
            with self.assertRaises(study_outputs.OutputError):
                self.store.prepare(body)
        for body in (
            dict(self.body(), id="../other"),
            dict(self.body(), tool="../App"),
            dict(self.body(), content={"cards": []}),
            dict(self.body(), content={"cards": [{"question": "q", "answer": "a", "tags": [], "rawFile": "secret"}]}),
            dict(self.body(), content={"cards": [{"question": "q", "answer": "a", "tags": ["x" * 20001]}]}),
            dict(self.body(), content={"cards": [{"question": "q", "answer": "a", "tags": [1]}]}),
        ):
            with self.assertRaises(study_outputs.OutputError):
                self.store.write(body)
        self.assertFalse((self.documents / "StudyApp").exists())
        self.store.write(self.body())
        changed = dict(self.body(), title="Different")
        with self.assertRaises(study_outputs.OutputError):
            self.store.write(changed)
        result = self.documents / "StudyApp" / "Flashcards" / (ID + ".json")
        self.assertEqual(json.loads(result.read_text(encoding="utf-8"))["title"], "Synthetic title")

    def test_managed_link_rejected_without_writing_through(self):
        outside = self.documents / "outside"
        outside.mkdir()
        root = self.documents / "StudyApp"
        root.mkdir()
        link = root / "Flashcards"
        try:
            link.symlink_to(outside, target_is_directory=True)
        except (OSError, NotImplementedError):
            self.skipTest("Symlink creation unavailable in this environment")
        with self.assertRaises(chat_history.HistoryError):
            self.store.prepare({"tool": "flashcards"})
        with self.assertRaises(chat_history.HistoryError):
            self.store.write(self.body())
        self.assertEqual(list(outside.iterdir()), [])

    def test_publication_failure_never_leaves_partial_file(self):
        self.store.prepare({"tool": "flashcards"})
        directory = self.documents / "StudyApp" / "Flashcards"
        method = "rename" if os.name == "nt" else "link"
        with patch.object(study_outputs.os, method, side_effect=OSError("synthetic write failure")):
            with self.assertRaises(OSError):
                self.store.write(self.body())
        self.assertEqual(list(directory.iterdir()), [])
        self.store.write(self.body())
        self.assertEqual(len(list(directory.iterdir())), 1)


class OutputEndpointTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.documents = Path(self.temp.name)
        self.httpd = server.StudyAppLocalServer(("127.0.0.1", 0), server.Handler)
        self.port = self.httpd.server_port
        self.patch_port = patch.object(server, "PORT", self.port)
        self.patch_store = patch.object(server, "STUDY_OUTPUTS", study_outputs.StudyOutputs(lambda: self.documents))
        # Exercise the supported Windows route with an isolated Documents path
        # in both CI environments; a separate test verifies the unsupported gate.
        self.patch_windows = patch.object(server, "windows_features_supported", return_value=True)
        self.patch_port.start()
        self.patch_store.start()
        self.patch_windows.start()
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join()
        self.patch_windows.stop()
        self.patch_store.stop()
        self.patch_port.stop()
        self.temp.cleanup()

    def post(self, action, body, site="same-origin", origin=None, host=None, mime="application/json"):
        # Send the complete small request in one write. HTTPConnection.request
        # writes headers and body separately; a handler may reject the headers
        # and close the connection before Windows receives the second write.
        # This preserves actual loopback HTTP, payload and 403 assertions.
        payload = json.dumps(body).encode("utf-8")
        headers = {
            "Host": host or f"127.0.0.1:{self.port}",
            "Content-Type": mime,
            "Origin": origin or f"http://127.0.0.1:{self.port}",
            "Sec-Fetch-Site": site,
            "Content-Length": str(len(payload)),
            "Connection": "close",
        }
        request = (f"POST /api/study-output/{action} HTTP/1.1\r\n"
                   + "".join(f"{key}: {value}\r\n" for key, value in headers.items())
                   + "\r\n").encode("ascii") + payload
        with socket.create_connection(("127.0.0.1", self.port), timeout=5) as connection:
            connection.sendall(request)
            with http.client.HTTPResponse(connection) as response:
                response.begin()
                return response.status, json.loads(response.read())

    def test_only_same_origin_explicit_operations_write_to_disk(self):
        # These payloads would succeed for a trusted caller. Verify rejection
        # and absence of any side effect with each untrusted header.
        rejected_bodies = {
            "capability": {},
            "prepare": {"tool": "quizzes"},
            "write": {"tool": "quizzes", "id": ID, "title": "Rejected output", "content": SAMPLES["quizzes"]},
        }
        for action, payload in rejected_bodies.items():
            self.assertEqual(self.post(action, payload, site="cross-site")[0], 403)
            self.assertEqual(self.post(action, payload, origin="https://elsewhere.example")[0], 403)
            self.assertEqual(self.post(action, payload, host="elsewhere.example")[0], 403)
            self.assertEqual(self.post(action, payload, mime="text/plain")[0], 403)
            self.assertFalse((self.documents / "StudyApp").exists())
        self.assertEqual(self.post("capability", {}), (200, {"supported": True}))
        self.assertEqual(self.post("capability", {"tool": "quizzes"})[0], 400)
        self.assertEqual(self.post("prepare", {"tool": "../App"})[0], 400)
        self.assertFalse((self.documents / "StudyApp").exists())
        self.assertEqual(self.post("prepare", {"tool": "quizzes"}), (200, {"prepared": True}))
        folder = self.documents / "StudyApp" / "Quizzes"
        self.assertEqual(list(folder.iterdir()), [])
        body = {"tool": "quizzes", "id": ID, "title": "Quiz output", "content": SAMPLES["quizzes"]}
        self.assertEqual(self.post("write", body), (200, {"saved": True}))
        self.assertEqual(json.loads((folder / (ID + ".json")).read_text(encoding="utf-8"))["content"], SAMPLES["quizzes"])


    def test_unsupported_desktop_never_touches_output_folders(self):
        with patch.object(server, "windows_features_supported", return_value=False):
            self.assertEqual(self.post("capability", {}), (200, {"supported": False}))
            self.assertEqual(self.post("prepare", {"tool": "flashcards"})[0], 403)
            body = {"tool": "flashcards", "id": ID, "title": "Synthetic", "content": SAMPLES["flashcards"]}
            self.assertEqual(self.post("write", body)[0], 403)
        self.assertFalse((self.documents / "StudyApp").exists())


if __name__ == "__main__":
    unittest.main()
