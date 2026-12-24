import io
import json
import unittest
from unittest.mock import patch

from openai_direct import ChatGptConnectionError, OpenAiDirect


class FakeVault:
    def exists(self):
        return True

    def load(self):
        return "mock-only-not-a-real-key"


class OpenAiDirectTests(unittest.TestCase):
    def setUp(self):
        self.api = OpenAiDirect(FakeVault())

    def test_denies_missing_consent_and_history(self):
        with patch.object(self.api, "_request") as send:
            for body in [{"question": "sample", "model": "gpt-4.1-mini"},
                         {"question": "sample", "history": [], "model": "gpt-4.1-mini", "confirmExternalRequest": True}]:
                with self.assertRaises(ChatGptConnectionError):
                    self.api.handle("ask", body)
            send.assert_not_called()

    def test_only_explicit_check_networks_and_filters_text_models(self):
        data = {"data": [{"id": name} for name in ["gpt-4.1-mini", "gpt-5.2", "gpt-image-1",
                                                  "gpt-4o-realtime-preview", "text-embedding-3-small"]]}
        with patch.object(self.api, "_request", return_value=data) as send:
            self.assertTrue(self.api.handle("status", {})["configured"])
            send.assert_not_called()
            models = self.api.handle("models", {"confirmProviderCheck": True})
            self.assertEqual([x["slug"] for x in models["models"]], ["gpt-4.1-mini", "gpt-5.2"])

    def test_bearer_only_uses_fixed_api_url_and_payload(self):
        result = {"status": "completed", "output": [{"type": "message",
            "content": [{"type": "output_text", "text": "Synthetic answer"}]}]}
        with patch("openai_direct.build_opener") as build:
            build.return_value.open.return_value = io.BytesIO(json.dumps(result).encode())
            self.assertEqual(self.api.handle("ask", {"question": "Synthetic question", "model": "gpt-4.1-mini",
                "confirmExternalRequest": True})["answer"], "Synthetic answer")
            request = build.return_value.open.call_args.args[0]
            self.assertEqual(request.full_url, "https://api.openai.com/v1/responses")
            self.assertEqual(request.get_header("Authorization"), "Bearer mock-only-not-a-real-key")
            self.assertEqual(json.loads(request.data), {"model": "gpt-4.1-mini", "store": False,
                "max_output_tokens": 2000, "input": [{"role": "user", "content": "Synthetic question"}]})

    def test_structured_samples_keep_separate_developer_instructions(self):
        result = {"status": "completed", "output": [{"type": "message",
            "content": [{"type": "output_text", "text": "[]"}]}]}
        with patch.object(self.api, "_request", return_value=result) as send:
            self.api.handle("create-key-points", {"confirmExternalRequest": True, "model": "gpt-4.1-mini",
                "language": "en", "passages": [{"title": "Synthetic", "page": 1, "text": "Sample text", "format": "txt"}]})
            payload = send.call_args.args[1]
            self.assertFalse(payload["store"])
            self.assertEqual([x["role"] for x in payload["input"]], ["developer", "user"])
            self.assertNotIn("tools", payload)

    def test_roadmap_requests_strict_schema_with_correct_step_fields(self):
        result = {"status": "completed", "output": [{"type": "message",
            "content": [{"type": "output_text", "text": "{}"}]}]}
        passages = [{"title": "Synthetic", "page": n, "text": "Test material for study."}
                    for n in (1, 2)]
        with patch.object(self.api, "_request", return_value=result) as send:
            self.api.handle("create-study-roadmap", {"confirmExternalRequest": True,
                "model": "gpt-4.1-mini", "language": "en", "passages": passages})
            payload = send.call_args.args[1]
            self.assertFalse(payload["store"])
            fmt = payload["text"]["format"]
            self.assertTrue(fmt["strict"])
            self.assertEqual(fmt["type"], "json_schema")
            schema = fmt["schema"]
            self.assertFalse(schema["additionalProperties"])
            self.assertEqual(set(schema["required"]), {"contents", "chapters", "sections",
                "concepts", "references", "diagrams", "keywords", "keyPhrases"})
            for key, array in schema["properties"].items():
                item = array["items"]
                self.assertFalse(item["additionalProperties"])
                expected = {"text", "source", "quote"} if key in ("keywords", "keyPhrases") else {"title", "objective", "action", "source", "quote"}
                self.assertEqual(set(item["required"]), expected)
                self.assertEqual(item["properties"]["source"]["enum"], [1, 2])
