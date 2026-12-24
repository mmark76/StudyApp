import io
import json
import unittest
from unittest.mock import patch

from claude_direct import ChatGptConnectionError, ClaudeDirect


class FakeVault:
    def exists(self):
        return True

    def load(self):
        return "mock-only-not-a-real-key"


class ClaudeDirectTests(unittest.TestCase):
    def setUp(self):
        self.api = ClaudeDirect(FakeVault())

    def test_denies_missing_consent_and_history(self):
        with patch.object(self.api, "_request") as send:
            for body in [{"question": "sample", "model": "claude-sonnet-5"},
                         {"question": "sample", "history": [], "model": "claude-sonnet-5", "confirmExternalRequest": True}]:
                with self.assertRaises(ChatGptConnectionError):
                    self.api.handle("ask", body)
            send.assert_not_called()

    def test_only_explicit_check_networks_and_filters_text_models(self):
        data = {"data": [{"id": name, "type":"model"} for name in ["claude-sonnet-5", "claude-opus-5", "gpt-image-1",
                                                  "gpt-4o-realtime-preview", "text-embedding-3-small"]]}
        with patch.object(self.api, "_request", return_value=data) as send:
            self.assertTrue(self.api.handle("status", {})["configured"])
            send.assert_not_called()
            models = self.api.handle("models", {"confirmProviderCheck": True})
            self.assertEqual([x["slug"] for x in models["models"]], ["claude-opus-5", "claude-sonnet-5"])

    def test_bearer_only_uses_fixed_api_url_and_payload(self):
        result = {"stop_reason": "end_turn", "content": [{"type": "text", "text": "Synthetic answer"}]}
        with patch("claude_direct.build_opener") as build:
            build.return_value.open.return_value = io.BytesIO(json.dumps(result).encode())
            self.assertEqual(self.api.handle("ask", {"question": "Synthetic question", "model": "claude-sonnet-5",
                "confirmExternalRequest": True})["answer"], "Synthetic answer")
            request = build.return_value.open.call_args.args[0]
            self.assertEqual(request.full_url, "https://api.anthropic.com/v1/messages")
            self.assertEqual(request.get_header("X-api-key"), "mock-only-not-a-real-key")
            self.assertEqual(json.loads(request.data), {"model": "claude-sonnet-5", "max_tokens": 2000, "messages": [{"role": "user", "content": "Synthetic question"}]})

    def test_structured_samples_keep_separate_developer_instructions(self):
        result = {"stop_reason": "end_turn", "content": [{"type": "text", "text": "[]"}]}
        with patch.object(self.api, "_request", return_value=result) as send:
            self.api.handle("create-key-points", {"confirmExternalRequest": True, "model": "claude-sonnet-5",
                "language": "en", "passages": [{"title": "Synthetic", "page": 1, "text": "Sample text", "format": "txt"}]})
            payload = send.call_args.args[1]
            self.assertIn("system", payload)
            self.assertEqual([x["role"] for x in payload["messages"]], ["user"])
            self.assertNotIn("tools", payload)
