import http.client
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

import chat_history
import server


class HistoryEndpointTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        path = Path(self.temp.name)
        self.store = chat_history.ChatHistory(path / "settings", lambda: path)
        self.httpd = server.StudyAppLocalServer(("127.0.0.1", 0), server.Handler)
        self.port = self.httpd.server_port
        self.patch_port = patch.object(server, "PORT", self.port)
        self.patch_store = patch.object(server, "CHAT_HISTORY", self.store)
        self.patch_port.start()
        self.patch_store.start()
        self.patch_windows = patch.object(server, "windows_features_supported", return_value=True)
        self.patch_windows.start()
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join()
        self.patch_store.stop()
        self.patch_windows.stop()
        self.patch_port.stop()
        self.temp.cleanup()

    def post(self, action, body, origin=None, host=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        headers = {"Content-Type": "application/json", "Origin": origin or f"http://127.0.0.1:{self.port}"}
        if host is not None:
            headers["Host"] = host
        try:
            connection.request("POST", f"/api/chat-history/{action}", json.dumps(body), headers)
            response = connection.getresponse()
            return response.status, json.loads(response.read())
        finally:
            connection.close()

    def test_loopback_origin_host_and_explicit_preferences(self):
        for action in ("status", "configure", "append", "read", "clear", "open-folder"):
            self.assertEqual(self.post(action, {}, origin="https://other.example")[0], 403)
            self.assertEqual(self.post(action, {}, host="other.example")[0], 403)
        self.assertEqual(self.post("configure", {"enabled": True})[0], 400)
        self.assertEqual(self.post("clear", {})[0], 400)
        self.assertEqual(self.post("open-folder", {})[0], 400)
        self.assertFalse(self.store.status()["enabled"])
        status, result = self.post("configure", {"confirmed": True, "enabled": True})
        self.assertEqual(status, 200)
        self.assertTrue(result["enabled"])

    def test_chatgpt_partition_is_server_checked_and_not_caller_selected(self):
        status, config = self.post("configure", {"confirmed": True, "enabled": True})
        self.assertEqual(status, 200)
        body = {"provider": "chatgpt", "connectionId": "exact-connection-a", "id": "a" * 32,
                "generation": config["generation"], "question": "Synthetic question", "answer": "Synthetic answer"}
        with patch.object(server.CONNECTION, "status", return_value={"connected": True, "planUsageAuthorized": True, "connectionId": "exact-connection-b"}):
            self.assertEqual(self.post("append", body)[0], 400)
            self.assertEqual(self.post("read", {"provider": "chatgpt", "connectionId": "exact-connection-a"})[0], 400)
        with patch.object(server.CONNECTION, "status", return_value={"connected": True, "planUsageAuthorized": True, "connectionId": "exact-connection-a"}):
            self.assertEqual(self.post("append", body), (200, {"saved": True}))
            status, result = self.post("read", {"provider": "chatgpt", "connectionId": "exact-connection-a"})
            self.assertEqual(status, 200)
            self.assertEqual(result["turns"], [{key: body[key] for key in ("id", "question", "answer")}])
        with patch.object(server.CONNECTION, "status", return_value={"connected": False, "planUsageAuthorized": False}):
            self.assertEqual(self.post("read", {"provider": "chatgpt", "connectionId": "exact-connection-a"})[0], 400)
        self.assertEqual(self.post("read", {"provider": "ollama"})[1]["turns"], [])


if __name__ == "__main__":
    unittest.main()
