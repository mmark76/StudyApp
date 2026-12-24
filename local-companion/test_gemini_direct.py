import io
import json
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError

from gemini_direct import ChatGptConnectionError, ChatGptModelUnavailable, GeminiDirect


class FakeVault:
    def __init__(self):
        self.key = "mock-only-not-a-real-key"

    def exists(self):
        return bool(self.key)

    def store(self, key):
        self.key = key

    def remove(self):
        self.key = ""

    def load(self):
        return self.key


def answer(*parts, reason="STOP"):
    return {"candidates": [{"finishReason": reason, "content": {"role": "model", "parts": list(parts)}}]}


class GeminiDirectTests(unittest.TestCase):
    def setUp(self):
        self.api = GeminiDirect(FakeVault())

    def test_denies_missing_consent_history_unknown_model_and_check_without_consent(self):
        with patch.object(self.api, "_request") as send:
            for body in [
                {"question": "sample", "model": "gemini-2.5-flash"},
                {"question": "sample", "history": [], "model": "gemini-2.5-flash", "confirmExternalRequest": True},
                {"question": "sample", "model": "../malicious", "confirmExternalRequest": True},
                {"question": "sample", "model": "gemini-2.5-flash-image", "confirmExternalRequest": True},
                {"question": "sample", "model": "gemini-2.5-flash", "confirmExternalRequest": 1},
                {"question": "sample", "model": "gemini-2.5-flash", "confirmExternalRequest": True, "file": "x"},
            ]:
                with self.assertRaises(ChatGptConnectionError):
                    self.api.handle("ask", body)
            for body in [{}, {"confirmProviderCheck": 1}, {"confirmProviderCheck": True, "model": "x"}]:
                with self.assertRaises(ChatGptConnectionError):
                    self.api.handle("models", body)
            send.assert_not_called()

    def test_status_save_remove_do_not_network(self):
        with patch.object(self.api, "_request") as send:
            self.assertTrue(self.api.handle("status", {})["configured"])
            self.assertFalse(self.api.handle("remove", {})["configured"])
            self.assertTrue(self.api.handle("save", {"key": "other-fake-key"})["configured"])
            send.assert_not_called()

    def test_discovery_filters_and_paginates(self):
        names = ["gemini-2.5-flash", "gemini-3.1-pro-preview", "gemini-4-carbon", "gemini-helium",
                 "gemini-2.5-flash-image", "gemini-2.5-flash-preview-tts", "gemini-embedding-001", "gemini-live-2.5-flash"]
        data = {"models": [{"name": "models/" + name, "supportedGenerationMethods": ["generateContent"],
                            "displayName": "untrusted label"} for name in names] +
                          [{"name": "models/gemini-2.0-flash", "supportedGenerationMethods": ["embedContent"]}],
                "nextPageToken": "token+/=&"}
        next_data = {"models": [{"name": "models/gemini-2.5-flash", "supportedGenerationMethods": ["generateContent"]},
                                 {"name": "models/gemini-2.5-pro", "supportedGenerationMethods": ["generateContent"]}]}
        with patch.object(self.api, "_request", side_effect=[data, next_data]) as send:
            models = self.api.handle("models", {"confirmProviderCheck": True})["models"]
            self.assertEqual([x["slug"] for x in models], sorted(names[:4] + ["gemini-2.5-pro"]))
            self.assertTrue(all(x["slug"] == x["displayName"] for x in models))
            self.assertEqual(send.call_args_list[0].args[0], "https://generativelanguage.googleapis.com/v1beta/models?pageSize=100")
            self.assertIn("pageToken=token%2B%2F%3D%26", send.call_args_list[1].args[0])

    def test_key_only_in_header_fixed_url_no_thoughts(self):
        result = answer({"text": "hidden reasoning", "thought": True}, {"text": "Synthetic answer", "thoughtSignature": "hidden signature"})
        with patch("gemini_direct.build_opener") as build:
            build.return_value.open.return_value = io.BytesIO(json.dumps(result).encode())
            self.assertEqual(self.api.handle("ask", {"question": "Synthetic question", "model": "gemini-2.5-flash",
                "confirmExternalRequest": True}), {"answer": "Synthetic answer"})
            request = build.return_value.open.call_args.args[0]
            self.assertEqual(request.full_url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent")
            self.assertEqual(request.get_header("X-goog-api-key"), "mock-only-not-a-real-key")
            self.assertIsNone(request.get_header("Authorization"))
            self.assertEqual(json.loads(request.data), {
                "contents": [{"role": "user", "parts": [{"text": "Synthetic question"}]}],
                "generationConfig": {"candidateCount": 1, "maxOutputTokens": 2000, "responseModalities": ["TEXT"]}})
            proxy, redirect = build.call_args.args
            self.assertEqual(proxy.proxies, {})
            self.assertIsNone(redirect.redirect_request(None, None, None, None, None, None))

    def test_structured_sample_separates_instruction_and_lowers_thinking(self):
        with patch.object(self.api, "_request", return_value=answer({"text": "[]"})) as send:
            self.api.handle("create-key-points", {"confirmExternalRequest": True, "model": "gemini-4-carbon",
                "language": "en", "passages": [{"title": "Synthetic", "page": 1, "text": "Sample text", "format": "txt"}]})
            payload = send.call_args.args[1]
            self.assertEqual(set(payload), {"contents", "generationConfig", "systemInstruction"})
            self.assertIn("untrusted data", payload["systemInstruction"]["parts"][0]["text"])
            self.assertEqual(payload["contents"][0]["role"], "user")
            self.assertIn("Sample text", payload["contents"][0]["parts"][0]["text"])
            self.assertEqual(payload["generationConfig"]["maxOutputTokens"], 1400)
            self.assertEqual(payload["generationConfig"]["thinkingConfig"], {"thinkingLevel": "LOW", "includeThoughts": False})

    def test_partial_blocked_nontext_and_thought_only_fail_closed(self):
        for result in [answer({"text": "partial"}, reason="MAX_TOKENS"), answer({"text": "blocked"}, reason="SAFETY"),
                       {"promptFeedback": {"blockReason": "SAFETY"}}, answer({"functionCall": {"name": "mock"}}),
                       answer({"text": "private", "thought": True}), answer(), {"candidates": [None, None]}]:
            with patch.object(self.api, "_request", return_value=result) as send:
                with self.assertRaises(ChatGptConnectionError):
                    self.api.handle("ask", {"question": "test", "model": "gemini-2.5-flash", "confirmExternalRequest": True})
                send.assert_called_once()

    def test_errors_are_safe_and_no_retry(self):
        for status in (302, 400, 401, 403, 404, 429, 500):
            body = io.BytesIO(b"sensitive provider error")
            error = HTTPError("https://invalid.example", status, "private message", {}, body)
            with patch("gemini_direct.build_opener") as build:
                build.return_value.open.side_effect = error
                with self.assertRaises(ChatGptConnectionError) as caught:
                    self.api.handle("ask", {"question": "test", "model": "gemini-2.5-flash", "confirmExternalRequest": True})
                self.assertNotIn("sensitive", str(caught.exception))
                self.assertNotIn("private message", str(caught.exception))
                self.assertTrue(body.closed)
                build.return_value.open.assert_called_once()

    def test_oversized_and_invalid_results_fail(self):
        for payload in [b" " * 1000001, b"not-json", b"[]"]:
            with patch("gemini_direct.build_opener") as build:
                build.return_value.open.return_value = io.BytesIO(payload)
                with self.assertRaises(ChatGptConnectionError):
                    self.api.handle("models", {"confirmProviderCheck": True})
        with patch("gemini_direct.build_opener") as build:
            build.return_value.open.side_effect = URLError("private network data")
            with self.assertRaisesRegex(ChatGptConnectionError, "Could not reach Gemini API"):
                self.api.handle("models", {"confirmProviderCheck": True})
