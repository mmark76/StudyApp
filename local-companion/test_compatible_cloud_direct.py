"""Offline regression tests for direct cloud transports. No real API keys or calls."""
import io
import os
import tempfile
import shutil
import json
import unittest
from unittest.mock import patch, Mock
from urllib.error import HTTPError, URLError

from compatible_cloud_direct import CompatibleCloudDirect, COMPATIBLE_CLOUD_PROVIDERS, _NoRedirect, _MAX_RESPONSE
from compatible_cloud_vault import CompatibleCloudApiKeyVault, normalize_compatible_api_key
from credential_vault import CredentialVaultError
from openai_connection import ChatGptConnectionError, ChatGptModelUnavailable


MODELS = {
    "grok": ("grok-4.7", "https://api.grok.com/v1"),
    "deepseek": ("deepseek-v4-pro", "https://api.deepseek.com"),
    "qwen": ("qwen4-max", "https://dashscope-intl.aliyuncs.com/compatible-mode/v1"),
    "kimi": ("kimi-k3.1-pro", "https://api.moonshot.ai/v1"),
    "mistral": ("mistral-large-4-0", "https://api.mistral.ai/v1"),
    "minimax": ("MiniMax-M4", "https://api.minimax.io/v1"),
    "glm": ("glm-5.4", "https://api.z.ai/api/paas/v4"),
}


class FakeVault:
    def __init__(self, provider):
        self.key = "offline-test-" + provider
        self.loads = 0

    def exists(self):
        return self.key is not None

    def load(self):
        self.loads += 1
        if self.key is None:
            raise CredentialVaultError("No API key stored.")
        return self.key

    def store(self, key):
        self.key = normalize_compatible_api_key(key)

    def remove(self):
        self.key = None


def completion(text="answer", reason="stop", **extra):
    return {"choices": [{"finish_reason": reason, "message": {"role": "assistant", "content": text, **extra}}]}


class CloudDirectTests(unittest.TestCase):
    def setUp(self):
        self.patch = patch("compatible_cloud_direct.build_opener")
        self.builder = self.patch.start()
        self.addCleanup(self.patch.stop)
        self.opener = self.builder.return_value

    def response(self, value):
        self.opener.open.return_value = io.BytesIO(json.dumps(value).encode("utf-8"))

    def direct(self, provider):
        return CompatibleCloudDirect(provider, vault=FakeVault(provider))

    def test_isolated_endpoint_key_and_request_for_each_provider(self):
        for provider, (model, base) in MODELS.items():
            with self.subTest(provider=provider):
                self.response(completion("visible", reasoning_content="hidden"))
                client = self.direct(provider)
                result = client.handle("ask", {"confirmExternalRequest": True, "question": "test", "model": model})
                self.assertEqual(result, {"answer": "visible"})
                request = self.opener.open.call_args.args[0]
                self.assertEqual(request.full_url, base + "/chat/completions")
                self.assertEqual(request.get_method(), "POST")
                self.assertEqual(request.get_header("Authorization"), "Bearer offline-test-" + provider)
                self.assertEqual(json.loads(request.data)["messages"], [{"role": "user", "content": "test"}])
                payload = json.loads(request.data)
                self.assertNotIn("tools", payload)
                self.assertIs(payload["stream"], False)
                cap = "max_completion_tokens" if provider == "grok" else "max_tokens"
                self.assertEqual(payload[cap], 6096 if provider in {"kimi", "mistral", "minimax", "glm"} else 2000)
                if provider in {"grok", "kimi", "mistral", "minimax"}:
                    self.assertEqual(payload["reasoning_effort"], "low")
                self.assertEqual(self.builder.call_args.args[0].proxies, {})
                self.assertIsInstance(self.builder.call_args.args[1], _NoRedirect)
                self.assertEqual(self.opener.open.call_args.kwargs["timeout"], 180)

    def test_study_builders_use_only_consented_selected_data(self):
        for provider, (model, _) in MODELS.items():
            client = self.direct(provider)
            body = {"confirmExternalRequest": True, "model": model, "language": "en",
                    "passages": [{"title": "Synthetic", "page": 1, "text": "Selected text only"}]}
            for action in ("create-key-points", "create-learning-goals", "create-important-terms", "create-quiz", "create-flashcards", "create-study-roadmap"):
                with self.subTest(provider=provider, action=action):
                    self.response(completion("[]"))
                    self.assertEqual(client.handle(action, body), {"answer": "[]"})
                    req = json.loads(self.opener.open.call_args.args[0].data)
                    self.assertEqual(len(req["messages"]), 2)
                    self.assertEqual(req["messages"][0]["role"], "system")
                    self.assertEqual(req["messages"][1]["role"], "user")
                    self.assertIn("Selected text only", req["messages"][1]["content"])
                    self.assertNotIn("key", req)
            self.response(completion("explanation"))
            self.assertEqual(client.handle("explain-review-card", {"confirmExternalRequest": True, "model": model, "language": "en", "card": {"question": "Q", "answer": "A"}}), {"answer": "explanation"})
            self.response(completion("suggestion"))
            self.assertEqual(client.handle("progress-suggestions", {"confirmExternalRequest": True, "model": model, "language": "en",
                "snapshot": {"days": 30, "review": {"sessions": 1, "reviewed": 1}, "flashcards": {"sessions": 0, "reviewed": 0}, "quiz": {"sessions": 0, "reviewed": 0, "correct": 0}}}), {"answer": "suggestion"})
            self.response(completion("summary"))
            self.assertEqual(client.handle("summarize-parts", {"confirmExternalRequest": True, "model": model, "phase": "extract",
                "parts": [{"sourceId": "S1", "documentTitle": "Synthetic", "page": 1, "section": "", "citation": "[S1]", "text": "Selected text only"}]}), {"answer": "summary"})

    def test_unauthorized_malformed_and_cross_provider_requests_never_go_online(self):
        for provider, (model, _) in MODELS.items():
            client = self.direct(provider)
            for body in (
                {"model": model, "question": "test"},
                {"confirmExternalRequest": 1, "model": model, "question": "test"},
                {"confirmExternalRequest": True, "model": model, "question": "test", "url": "https://bad.invalid"},
                {"confirmExternalRequest": True, "model": "https://bad.invalid", "question": "test"},
                {"confirmExternalRequest": True, "model": "gpt-5.6", "question": "test"},
            ):
                with self.assertRaises((ChatGptConnectionError, ChatGptModelUnavailable)):
                    client.handle("ask", body)
            with self.assertRaises(ChatGptConnectionError):
                client.handle("models", {})
            self.assertEqual(client._vault.loads, 0)
        self.opener.open.assert_not_called()
        with self.assertRaises(ChatGptConnectionError):
            CompatibleCloudDirect("https://bad.invalid")

    def test_static_catalogs_never_verify_key_online(self):
        for provider in ["qwen", "kimi", "minimax", "glm"]:
            client = self.direct(provider)
            result = client.handle("models", {"confirmProviderCheck": True})
            self.assertIs(result["verified"], False)
            self.assertIn(MODELS[provider][0], {entry["slug"] for entry in result["models"]})
            client.handle("remove", {})
            with self.assertRaises(CredentialVaultError):
                client.handle("models", {"confirmProviderCheck": True})
        self.opener.open.assert_not_called()

    def test_grok_metadata_filters_nontext_and_other_families(self):
        self.response({"models": [
            {"id": "grok-4.7", "input_modalities": ["text"], "output_modalities": ["text"], "aliases": ["grok-4.7-latest"]},
            {"id": "grok-4.6", "input_modalities": ["text"], "output_modalities": ["image"]},
            {"id": "grok-imagine", "input_modalities": ["text"], "output_modalities": ["text"]},
            {"id": "deepseek-flash", "input_modalities": ["text"], "output_modalities": ["text"]},
        ]})
        result = self.direct("grok").handle("models", {"confirmProviderCheck": True})
        self.assertIs(result["verified"], True)
        self.assertEqual([x["slug"] for x in result["models"]], ["grok-4.7", "grok-4.7-latest"])
        req = self.opener.open.call_args.args[0]
        self.assertEqual(req.full_url, "https://api.grok.com/v1/language-models")
        self.assertEqual(req.get_method(), "GET")
        self.assertIsNone(req.data)

    def test_deepseek_metadata_filters_nontext(self):
        self.response({"data": [
            {"id": "deepseek-flash", "input_modalities": ["text", "image"], "output_modalities": ["text"]},
            {"id": "deepseek-v4-pro", "input_modalities": ["text"], "output_modalities": ["text"]},
            {"id": "deepseek-random", "input_modalities": ["text"], "output_modalities": ["text"]},
        ]})
        result = self.direct("deepseek").handle("models", {"confirmProviderCheck": True})
        self.assertIs(result["verified"], True)
        self.assertEqual(len(result["models"]), 2)
        self.assertEqual(self.opener.open.call_args.args[0].full_url, "https://api.deepseek.com/models")

    def test_mistral_metadata_and_reasoning_chunks(self):
        self.response({"data": [
            {"id": "mistral-large-4-0", "owned_by": "mistralai", "capabilities": {"completion_chat": True}, "aliases": ["mistral-large-latest"]},
            {"id": "mistral-small-4", "owned_by": "other", "capabilities": {"completion_chat": True}},
            {"id": "mistral-large-4-embedding", "owned_by": "mistralai", "capabilities": {"completion_chat": False}},
            {"id": "glm-5.4", "owned_by": "mistralai", "capabilities": {"completion_chat": True}},
        ]})
        client = self.direct("mistral")
        result = client.handle("models", {"confirmProviderCheck": True})
        self.assertIs(result["verified"], True)
        self.assertEqual(len(result["models"]), 2)
        self.response(completion([{"type": "thinking", "thinking": [{"type": "text", "text": "hidden"}]}, {"type": "text", "text": "visible"}]))
        self.assertEqual(client._send_response("hello", "mistral-large-4-0", "instruction"), {"answer": "visible"})
        self.assertEqual(json.loads(self.opener.open.call_args.args[0].data)["messages"], [{"role": "system", "content": "instruction"}, {"role": "user", "content": "hello"}])

    def test_truncation_tools_nontext_and_refusals_never_return_partial_answer(self):
        client = self.direct("grok")
        for value in (completion("partial", "length"), completion("partial", "tool_calls"), completion("partial", tool_calls=[{}]), completion("partial", refusal="blocked"), completion(None), completion([]), {}, {"choices": []}):
            self.response(value)
            with self.assertRaises(ChatGptConnectionError):
                client._send_response("test", "grok-4.7")

    def test_errors_are_safe_no_redirect_or_retry(self):
        client = self.direct("qwen")
        for status in [301, 401, 403, 402, 429, 422, 500]:
            self.opener.open.reset_mock()
            self.opener.open.side_effect = HTTPError("https://bad.invalid/private-token", status, "raw secret", {}, io.BytesIO(b"secret"))
            with self.assertRaises(ChatGptConnectionError) as ctx:
                client._send_response("secret", "qwen4-max")
            self.assertNotIn("secret", str(ctx.exception))
            self.assertEqual(self.opener.open.call_count, 1)
        self.opener.open.side_effect = URLError("secret")
        with self.assertRaises(ChatGptConnectionError) as ctx:
            client._send_response("secret", "qwen4-max")
        self.assertNotIn("secret", str(ctx.exception))
        self.assertIsNone(_NoRedirect().redirect_request(None, None, 301, None, None, "https://bad.invalid"))

    def test_oversize_malformed_or_provider_envelope(self):
        client = self.direct("minimax")
        for raw in [b"x" * (_MAX_RESPONSE + 1), b"invalid json", b"[]", b'{"error":{"message":"secret"}}', b'{"base_resp":{"status_code":1004,"status_msg":"secret"}}']:
            self.opener.open.return_value = io.BytesIO(raw)
            with self.assertRaises(ChatGptConnectionError) as ctx:
                client._send_response("secret", "MiniMax-M4")
            self.assertNotIn("secret", str(ctx.exception))

    def test_keys_are_distinct_and_not_echoed_by_status(self):
        paths = {str(CompatibleCloudApiKeyVault(provider)._path) for provider in COMPATIBLE_CLOUD_PROVIDERS}
        self.assertEqual(len(paths), 7)
        for provider in MODELS:
            client = self.direct(provider)
            self.assertEqual(client.handle("status", {}), {"configured": True})
            self.assertEqual(client.handle("save", {"key": "other-fake-key-123"}), {"configured": True})
            self.assertEqual(client.handle("remove", {}), {"configured": False})
        self.opener.open.assert_not_called()
        for value in ["short", "secret\r\nheader-value", "has spaces fake key", 123, "a" * 4097]:
            with self.assertRaises(CredentialVaultError):
                normalize_compatible_api_key(value)
        with self.assertRaises(CredentialVaultError):
            CompatibleCloudApiKeyVault("../../bad")


@unittest.skipUnless(os.name == "nt", "Native Windows DPAPI required")
class NativeCompatibleVaultTests(unittest.TestCase):
    def test_native_dpapi_distinct_records_replace_remove_and_cross_copy_rejection(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, {"LOCALAPPDATA": folder}):
            vaults = {provider: CompatibleCloudApiKeyVault(provider) for provider in MODELS}
            for provider, vault in vaults.items():
                key = "synthetic-credential-for-" + provider
                self.assertFalse(vault.exists())
                vault.store(key)
                self.assertTrue(vault.exists())
                self.assertEqual(vault.load(), key)
                self.assertNotIn(key.encode("ascii"), vault._path.read_bytes())
            # A DPAPI record from one provider cannot be used with another provider.
            shutil.copyfile(vaults["grok"]._path, vaults["deepseek"]._path)
            with self.assertRaises(CredentialVaultError):
                vaults["deepseek"].load()
            vaults["deepseek"].store("synthetic-key-updated")
            self.assertEqual(vaults["deepseek"].load(), "synthetic-key-updated")
            for provider, vault in vaults.items():
                self.assertTrue(vault.remove())
                self.assertFalse(vault.exists())


if __name__ == "__main__":
    unittest.main()
