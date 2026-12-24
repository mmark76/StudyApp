"""Synthetic HTTP entry-point checks for the direct API provider allowlist."""
import http.client
import json
import threading
import unittest
from unittest.mock import Mock, patch

import server


class DirectApiRoutingTests(unittest.TestCase):
    def setUp(self):
        self.httpd = server.StudyAppLocalServer(("127.0.0.1", 0), server.Handler)
        self.port = self.httpd.server_port
        self.patch_port = patch.object(server, "PORT", self.port)
        self.patch_port.start()
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join()
        self.patch_port.stop()

    def post(self, path, body, origin=None, site="same-origin", content_type="application/json"):
        client = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            client.request("POST", path, json.dumps(body), {
                "Origin": origin or f"http://127.0.0.1:{self.port}",
                "Sec-Fetch-Site": site,
                "Content-Type": content_type,
            })
            response = client.getresponse()
            return response.status, json.loads(response.read())
        finally:
            client.close()

    def test_exact_allowlisted_route_isolation(self):
        providers = ("openai-api", "claude-api", "gemini-api", "grok-api", "deepseek-api",
                     "qwen-api", "kimi-api", "mistral-api", "minimax-api", "glm-api", "runpod-api")
        self.assertEqual(set(server.DIRECT_APIS), set(providers))
        adapters = {provider: Mock() for provider in providers}
        for provider, adapter in adapters.items():
            adapter.handle.return_value = {"answer": "Synthetic " + provider}
        endpoints = {provider: (adapter, provider) for provider, adapter in adapters.items()}
        with patch.object(server, "DIRECT_APIS", endpoints):
            for provider in providers:
                if provider == "runpod-api" and server.os.name != "nt":
                    self.assertEqual(self.post("/api/runpod-api/status", {}), (200, {"answer": "Synthetic runpod-api"}))
                    self.assertEqual(self.post("/api/runpod-api/ask", {"confirmExternalRequest": True, "model": "synthetic-model", "question": "Synthetic"})[0], 403)
                    continue
                body = {"confirmExternalRequest": True, "model": "synthetic-model", "question": "Synthetic"}
                self.assertEqual(self.post(f"/api/{provider}/ask", body),
                                 (200, {"answer": "Synthetic " + provider}))
            for provider, adapter in adapters.items():
                if provider == "runpod-api" and server.os.name != "nt":
                    adapter.handle.assert_called_once_with("status", {})
                else:
                    adapter.handle.assert_called_once_with("ask", body)

    def test_cross_origin_and_non_json_cannot_reach_cloud_adapters(self):
        for provider in server.DIRECT_APIS:
            path = f"/api/{provider}/status"
            with patch.object(server.DIRECT_APIS[provider][0], "handle") as handle:
                for settings in ({"origin": "https://example.invalid"}, {"site": "cross-site"},
                                 {"content_type": "text/plain"}):
                    self.assertEqual(self.post(path, {}, **settings)[0], 403)
                handle.assert_not_called()


if __name__ == "__main__":
    unittest.main()
