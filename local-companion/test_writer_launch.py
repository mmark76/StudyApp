import http.client
import json
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import server


class WriterLaunchTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = server.StudyAppLocalServer(("127.0.0.1", 0), server.Handler)
        cls.old_port = server.PORT
        server.PORT = cls.httpd.server_port
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown(); cls.httpd.server_close(); cls.thread.join()
        server.PORT = cls.old_port

    def post(self, body, origin=None, path="/api/writer/open"):
        conn = http.client.HTTPConnection("127.0.0.1", server.PORT, timeout=5)
        headers = {"Content-Type": "application/json", "Origin": origin or f"http://127.0.0.1:{server.PORT}"}
        try:
            conn.request("POST", path, json.dumps(body), headers)
            response = conn.getresponse()
            return response.status, json.loads(response.read())
        finally:
            conn.close()

    def test_launch_requires_local_origin_confirmation_and_expected_files(self):
        with tempfile.TemporaryDirectory() as name:
            folder = Path(name)
            (folder / "app").mkdir()
            (folder / "app" / "server.py").write_text("pass")
            (folder / "app" / "nlg_writer.py").write_text("pass")
            (folder / "Start Local Writer.bat").write_text("rem fixture")
            with patch.object(server.shutil, "which", return_value="python"), patch.object(server.subprocess, "Popen") as launch:
                self.assertEqual(self.post({"folder": str(folder), "confirmed": True}, origin="https://example.com")[0], 403)
                self.assertEqual(self.post({"folder": str(folder)})[0], 400)
                self.assertEqual(self.post({"folder": "relative", "confirmed": True})[0], 400)
                self.assertEqual(self.post({"folder": str(folder / "missing"), "confirmed": True})[0], 400)
                launch.assert_not_called()
                status, result = self.post({"folder": str(folder), "confirmed": True})
                self.assertEqual((status, result["state"]), (200, "START_REQUESTED"))
                args, kwargs = launch.call_args
                self.assertEqual(args[0], ["python", str((folder / "app" / "server.py").resolve()), "--open"])
                self.assertNotIn("shell", kwargs)

    def test_plugin_endpoints_require_local_origin_and_confirmation(self):
        with patch.object(server.WRITER_INSTALLER, "status", return_value={"supported": True, "tag": None}) as status, patch.object(server.WRITER_INSTALLER, "open_setup") as setup:
            for path in ("/api/writer/catalog", "/api/writer/install", "/api/writer/check-folder"):
                self.assertEqual(self.post({"confirmed": True}, origin="https://evil.example", path=path)[0], 403)
            self.assertEqual(self.post({}, path="/api/writer/catalog")[0], 400)
            self.assertEqual(self.post({}, path="/api/writer/install")[0], 400)
            self.assertEqual(self.post({"confirmed": True}, path="/api/writer/install")[0], 400)
            status.assert_not_called(); setup.assert_not_called()
            self.assertEqual(self.post({"confirmed": True}, path="/api/writer/catalog")[0], 200)
            result = self.post({"confirmed": True, "tag": "v0.1.0-alpha.8", "digest": "a" * 64}, path="/api/writer/install")
            self.assertEqual(result, (200, {"state": "SETUP_REQUESTED"}))
            setup.assert_called_once_with("v0.1.0-alpha.8", "a" * 64)

    def test_check_folder_never_launches(self):
        with tempfile.TemporaryDirectory() as name:
            folder = Path(name)
            (folder / "app").mkdir()
            (folder / "app" / "server.py").write_text("pass")
            (folder / "app" / "nlg_writer.py").write_text("pass")
            (folder / "Start Local Writer.bat").write_text("rem fixture")
            with patch.object(server.subprocess, "Popen") as launch:
                self.assertEqual(self.post({"folder": str(folder)}, path="/api/writer/check-folder"), (200, {"valid": True}))
                self.assertEqual(self.post({"folder": str(folder / "missing")}, path="/api/writer/check-folder")[0], 400)
                launch.assert_not_called()

if __name__ == "__main__":
    unittest.main()
