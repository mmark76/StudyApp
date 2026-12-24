"""Offline RunPod API checks: no RunPod account, network or GPU resources."""
import io
import json
import os
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError

from runpod_direct import RunPodDirect, RunPodApiKeyVault, validate_endpoint, _MAX_RESPONSE
from compatible_cloud_vault import CompatibleCloudApiKeyVault
from credential_vault import CredentialVaultError
from openai_connection import ChatGptConnectionError, ChatGptModelUnavailable


class FakeVault:
    def __init__(self):
        self.connection = None

    def exists(self):
        return self.connection is not None

    def store_connection(self, endpoint, key):
        self.connection = (endpoint, key)

    def load_connection(self):
        if not self.connection:
            raise CredentialVaultError("No saved endpoint.")
        return self.connection

    def remove(self):
        self.connection = None


def completion(text="answer", reason="stop", **extra):
    return {"choices": [{"finish_reason": reason, "message": {"role": "assistant", "content": text, **extra}}]}


class RunPodDirectTests(unittest.TestCase):
    def setUp(self):
        self.patcher = patch("runpod_direct.build_opener")
        self.builder = self.patcher.start()
        self.addCleanup(self.patcher.stop)
        self.opener = self.builder.return_value
        self.vault = FakeVault()
        self.direct = RunPodDirect(self.vault, windows=True)

    def save(self, endpoint="abc123456789xy", key="rpa_synthetic-restricted-key"):
        return self.direct.handle("save", {"endpointId": endpoint, "key": key, "confirmOwnEndpoint": True})

    def response(self, value):
        self.opener.open.return_value = io.BytesIO(json.dumps(value).encode("utf-8"))

    def model(self):
        self.response({"object": "list", "data": [
            {"id": "Qwen/Qwen3-8B", "object": "model"},
            {"id": "unsafe/../id", "object": "model"},
            {"id": "https://other.invalid", "object": "model"},
            {"id": "not-a-model", "object": "not-model"},
        ]})
        result = self.direct.handle("models", {"confirmProviderCheck": True})
        self.assertEqual(len(result["models"]), 1)
        self.assertEqual(result["models"][0]["displayName"], "Qwen/Qwen3-8B")
        self.assertTrue(result["verified"])
        slug = result["models"][0]["slug"]
        self.assertNotEqual(slug, "Qwen/Qwen3-8B")
        return slug

    def ask(self, slug, message="Synthetic question"):
        return self.direct.handle("ask", {"question": message, "model": slug, "confirmExternalRequest": True})

    def test_strict_ids_and_explicit_save_no_online_activity(self):
        self.assertEqual(self.direct.handle("status", {}), {"configured": False})
        for endpoint in ["https://api.runpod.ai/v2/abc123456789xy/openai/v1", "../something", "abc%2Fdefg",
                         "gpt-oss-120b", "b1dd8hy2hqo1nb", "abcdefgh?x=y", "abcdefgh\r\nheader",
                         "abc", "AUpperCase", "a" * 33]:
            with self.assertRaises(CredentialVaultError):
                self.save(endpoint)
        with self.assertRaises(ChatGptConnectionError):
            self.direct.handle("save", {"endpointId": "abc123456789xy", "key": "rpa_synthetic-restricted-key"})
        with self.assertRaises(ChatGptConnectionError):
            self.direct.handle("save", {"key": "rpa_synthetic-restricted-key"})
        with self.assertRaises(CredentialVaultError):
            self.save(key="has whitespace break")
        self.assertEqual(self.save(), {"configured": True})
        self.assertEqual(self.direct.handle("status", {}), {"configured": True})
        self.assertEqual(self.direct.handle("remove", {}), {"configured": False})
        self.opener.open.assert_not_called()

    def test_windows_gate(self):
        client = RunPodDirect(self.vault, windows=False)
        self.assertEqual(client.handle("status", {}), {"configured": False})
        for action, body in (("models", {"confirmProviderCheck": True}), ("save", {"endpointId": "abc123456789xy", "key": "rpa_synthetic-restricted-key", "confirmOwnEndpoint": True}), ("remove", {})):
            with self.assertRaises(ChatGptConnectionError):
                client.handle(action, body)
        self.opener.open.assert_not_called()

    def test_authenticated_model_list_and_only_selected_endpoint_inference(self):
        self.save()
        with self.assertRaises(ChatGptConnectionError):
            self.direct.handle("models", {})
        self.opener.open.assert_not_called()
        slug = self.model()
        req = self.opener.open.call_args.args[0]
        self.assertEqual(req.full_url, "https://api.runpod.ai/v2/abc123456789xy/openai/v1/models")
        self.assertEqual(req.get_method(), "GET")
        self.assertIsNone(req.data)
        self.assertEqual(req.get_header("Authorization"), "Bearer rpa_synthetic-restricted-key")
        self.assertEqual(self.builder.call_args.args[0].proxies, {})
        self.assertIsNone(self.builder.call_args.args[1].redirect_request(None, None, 301, None, None, "https://bad.invalid"))
        self.opener.open.reset_mock()
        with self.assertRaises(ChatGptConnectionError):
            self.direct.handle("ask", {"question": "test", "model": slug})
        with self.assertRaises(ChatGptModelUnavailable):
            self.ask("Qwen/Qwen3-8B")
        with self.assertRaises(ChatGptConnectionError):
            self.direct.handle("ask", {"question": "test", "model": slug, "url": "https://bad.invalid", "confirmExternalRequest": True})
        self.opener.open.assert_not_called()
        self.response(completion("visible", reasoning_content="hidden"))
        self.assertEqual(self.ask(slug), {"answer": "visible"})
        req = self.opener.open.call_args.args[0]
        self.assertEqual(req.full_url, "https://api.runpod.ai/v2/abc123456789xy/openai/v1/chat/completions")
        self.assertEqual(req.get_method(), "POST")
        self.assertEqual(req.get_header("Authorization"), "Bearer rpa_synthetic-restricted-key")
        self.assertEqual(json.loads(req.data), {"model": "Qwen/Qwen3-8B", "messages": [{"role": "user", "content": "Synthetic question"}], "max_tokens": 2000, "stream": False})
        self.assertEqual(self.opener.open.call_args.kwargs["timeout"], 300)
        self.assertIsNone(self.direct._active_connection)

    def test_stale_model_tokens_rejected_after_reload_and_replacement(self):
        self.save()
        first = self.model()
        second = self.model()
        self.assertNotEqual(first, second)
        self.opener.open.reset_mock()
        with self.assertRaises(ChatGptModelUnavailable):
            self.ask(first)
        self.save("xyz987654321ab", "rpa_other-synthetic-key")
        with self.assertRaises(ChatGptModelUnavailable):
            self.ask(second)
        self.opener.open.assert_not_called()
        third = self.model()
        self.response(completion())
        self.ask(third)
        request = self.opener.open.call_args.args[0]
        self.assertIn("/xyz987654321ab/openai/v1/chat/completions", request.full_url)
        self.assertEqual(request.get_header("Authorization"), "Bearer rpa_other-synthetic-key")
        # A concurrent external credential file replacement must also invalidate.
        self.vault.connection = ("abc123456789xy", "rpa_unexpected_replacement")
        self.opener.open.reset_mock()
        with self.assertRaises(ChatGptModelUnavailable):
            self.ask(third)
        self.opener.open.assert_not_called()

    def test_failed_model_check_invalidates_old_selection(self):
        self.save()
        old = self.model()
        self.opener.open.side_effect = URLError("private")
        with self.assertRaises(ChatGptConnectionError):
            self.direct.handle("models", {"confirmProviderCheck": True})
        self.opener.open.reset_mock()
        with self.assertRaises(ChatGptModelUnavailable):
            self.ask(old)
        self.opener.open.assert_not_called()

    def test_all_study_tool_builders_use_only_explicitly_consented_input(self):
        self.save()
        model = self.model()
        body = {"confirmExternalRequest": True, "model": model, "language": "en",
                "passages": [{"title": "Synthetic", "page": 1, "text": "Selected text only"}]}
        for action in ("create-key-points", "create-learning-goals", "create-important-terms", "create-quiz", "create-flashcards", "create-study-roadmap"):
            with self.subTest(action=action):
                self.response(completion("[]"))
                self.assertEqual(self.direct.handle(action, body), {"answer": "[]"})
                req = json.loads(self.opener.open.call_args.args[0].data)
                self.assertEqual(req["model"], "Qwen/Qwen3-8B")
                self.assertEqual(len(req["messages"]), 2)
                self.assertEqual(req["messages"][0]["role"], "system")
                self.assertIn("Selected text only", req["messages"][1]["content"])
                self.assertNotIn("tools", req)
                self.assertNotIn("key", req)
        self.response(completion("explanation"))
        self.assertEqual(self.direct.handle("explain-review-card", {"confirmExternalRequest": True, "model": model, "language": "en", "card": {"question": "Q", "answer": "A"}}), {"answer": "explanation"})
        self.response(completion("suggestion"))
        self.assertEqual(self.direct.handle("progress-suggestions", {"confirmExternalRequest": True, "model": model, "language": "en",
            "snapshot": {"days": 30, "review": {"sessions": 1, "reviewed": 1}, "flashcards": {"sessions": 0, "reviewed": 0}, "quiz": {"sessions": 0, "reviewed": 0, "correct": 0}}}), {"answer": "suggestion"})
        self.response(completion("summary"))
        self.assertEqual(self.direct.handle("summarize-parts", {"confirmExternalRequest": True, "model": model, "phase": "extract",
            "parts": [{"sourceId": "S1", "documentTitle": "Synthetic", "page": 1, "section": "", "citation": "[S1]", "text": "Selected text only"}]}), {"answer": "summary"})

    def test_errors_are_safe_and_no_paid_retry_or_nontext(self):
        self.save()
        slug = self.model()
        for status in (301, 401, 403, 402, 429, 404, 500):
            self.opener.open.reset_mock()
            self.opener.open.side_effect = HTTPError("https://bad.invalid/private-token", status, "raw secret", {}, io.BytesIO(b"secret"))
            with self.assertRaises((ChatGptConnectionError, ChatGptModelUnavailable)) as ctx:
                self.ask(slug)
            self.assertNotIn("secret", str(ctx.exception))
            self.assertNotIn("private-token", str(ctx.exception))
            self.assertEqual(self.opener.open.call_count, 1)
        self.opener.open.side_effect = None
        for response in (completion("partial", "length"), completion("partial", "tool_calls"), completion("partial", tool_calls=[{}]), completion("partial", refusal="blocked"), completion(None), completion([]), {}, {"choices": []}, {"error": {"message": "secret"}}):
            self.response(response)
            with self.assertRaises(ChatGptConnectionError):
                self.ask(slug)
        self.opener.open.return_value = io.BytesIO(b"x" * (_MAX_RESPONSE + 1))
        with self.assertRaises(ChatGptConnectionError):
            self.ask(slug)


@unittest.skipUnless(os.name == "nt", "Native Windows DPAPI required")
class NativeRunPodVaultTests(unittest.TestCase):
    def test_bound_protected_record_replacement_and_no_provider_crossover(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, {"LOCALAPPDATA": folder}):
            vault = RunPodApiKeyVault()
            self.assertFalse(vault.exists())
            endpoint, key = "abc123456789xy", "rpa_synthetic-restricted-key"
            vault.store_connection(endpoint, key)
            self.assertTrue(vault.exists())
            self.assertEqual(vault.load_connection(), (endpoint, key))
            for plaintext in (endpoint, key):
                self.assertNotIn(plaintext.encode("ascii"), vault._path.read_bytes())
            self.assertNotEqual(vault._path, CompatibleCloudApiKeyVault("grok")._path)
            other = CompatibleCloudApiKeyVault("grok")
            other.store("synthetic-grok-key")
            other._path.write_bytes(vault._path.read_bytes())
            with self.assertRaises(CredentialVaultError):
                other.load()
            vault.store_connection("xyz987654321ab", "rpa_updated-synthetic-key")
            self.assertEqual(vault.load_connection(), ("xyz987654321ab", "rpa_updated-synthetic-key"))
            self.assertTrue(vault.remove())
            self.assertFalse(vault.exists())


if __name__ == "__main__":
    unittest.main()
