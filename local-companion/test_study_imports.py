import base64
import json
import time
import unittest
from unittest.mock import patch

import study_imports as imports


class StudyImportsTest(unittest.TestCase):
    def setUp(self):
        self.site = "https://moodle.example.edu/lms"
        self.body = {"site": self.site, "token": "test_only_not_a_credential", "confirmed": True}

    def test_requires_confirmation_and_public_hosts(self):
        with patch.object(imports, "request") as network:
            with self.assertRaises(imports.ImportErrorSafe):
                imports.handle("connect", {**self.body, "confirmed": False})
            network.assert_not_called()
        for url in ("http://example.edu", "https://user:pass@example.edu", "https://example.edu:8443", "https://example.edu/#token"):
            with self.assertRaises(imports.ImportErrorSafe):
                imports.https_url(url)
        with patch("study_imports.socket.getaddrinfo", return_value=[(2, 1, 6, "", ("127.0.0.1", 443))]):
            with self.assertRaises(imports.ImportErrorSafe):
                imports.public_addresses("moodle.example.edu")

    def test_read_only_connection_uses_only_selected_host(self):
        responses = [
            (json.dumps({"userid": 12, "username": "student", "token": "never return"}).encode(), "application/json", ""),
            (json.dumps([{"id": 5, "fullname": "Course A", "teachers": ["private"]}]).encode(), "application/json", ""),
        ]
        with patch.object(imports, "request", side_effect=responses) as network:
            out = imports.handle("connect", self.body)
        self.assertEqual(out, {"site": self.site, "courses": [{"id": 5, "name": "Course A"}]})
        self.assertEqual([x.args[2]["wsfunction"] for x in network.call_args_list],
                         ["core_webservice_get_site_info", "core_enrol_get_users_courses"])
        self.assertTrue(all(x.args[0] == self.site + "/webservice/rest/server.php" for x in network.call_args_list))

    def test_file_import_rechecks_course_and_rejects_foreign_paths(self):
        good = self.site + "/pluginfile.php/42/mod_resource/content/1/lecture.pdf"
        def item(url, name="lecture.pdf", size=100):
            return {"type": "file", "filename": name, "filesize": size, "fileurl": url}
        contents = [{"modules": [{"name": "Lecture", "contents": [
            item(good + "?token=bad"), item("https://external.example/file.pdf"),
            item(self.site + "/pluginfile.php/a/%2e%2e/file.pdf"),
            item(good, "evil.exe"), item(good, "large.pdf", imports.MAX_FILE + 1)
        ]}]}]
        data = b"%PDF-1.7\nSynthetic"
        with patch.object(imports, "request", side_effect=[(json.dumps(contents).encode(), "", ""), (json.dumps(contents).encode(), "", ""), (data, "application/pdf", "")]) as network:
            files = imports.handle("files", {**self.body, "course": 5})["files"]
            self.assertEqual(len(files), 1)
            self.assertEqual(files[0]["url"], good.replace("/pluginfile.php/", "/webservice/pluginfile.php/"))
            result = imports.handle("download", {**self.body, "course": 5, **files[0]})
            self.assertEqual(base64.b64decode(result["data"]), data)
            self.assertNotIn("bad", network.call_args.args[0])
            self.assertIn("token=test_only_not_a_credential", network.call_args.args[0])
        with patch.object(imports, "moodle_call", return_value=contents):
            with self.assertRaises(imports.ImportErrorSafe):
                imports.handle("download", {**self.body, "course": 5, "url": "https://external.example/a.pdf", "name": "lecture.pdf"})

    def test_calendar_replaces_only_readable_events(self):
        now = int(time.time())
        with patch.object(imports, "moodle_call", return_value={"events": [
            {"id": 1, "name": "Assignment due", "timestart": now, "visible": 1},
            {"id": 2, "name": "hidden", "timestart": now, "visible": 0},
            {"id": 3, "name": "outside", "timestart": now + 999999},
        ], "warnings": []}) as call:
            result = imports.handle("calendar", {**self.body, "start": now - 60, "end": now + 60, "courses": [5]})
            self.assertEqual(result["events"], [{"id": 1, "title": "Assignment due", "start": now}])
            self.assertEqual(call.call_args.args[2], "core_calendar_get_calendar_events")
            self.assertEqual(call.call_args.kwargs["events[courseids][0]"], 5)

    def test_cloud_import_download_only_and_rejects_html(self):
        url = "https://storage.example/download?key=temporary"
        with patch.object(imports, "request", return_value=(b"Notes", "text/plain", 'attachment; filename="notes.txt"')) as network:
            result = imports.handle("cloud", {"confirmed": True, "url": url})
            self.assertEqual(result["name"], "notes.txt")
            self.assertEqual(base64.b64decode(result["data"]), b"Notes")
            self.assertEqual(network.call_args.kwargs, {"redirects": 3})
        with patch.object(imports, "request", return_value=(b"<html>Login</html>", "text/html", 'attachment; filename="notes.txt"')):
            with self.assertRaises(imports.ImportErrorSafe):
                imports.handle("cloud", {"confirmed": True, "url": url})


if __name__ == "__main__":
    unittest.main()
