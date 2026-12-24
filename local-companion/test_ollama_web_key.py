from email.message import Message
from http import HTTPStatus
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import json
import os
import unittest
from unittest.mock import Mock, patch

import credential_vault
from credential_vault import CredentialVaultError, OllamaWebKeyVault, normalize_web_key
import studyapp_ollama as ollama
import studyapp_lm_study as lm
import server


KEY = "synthetic-web-key-for-test-only"


class FakeDpapi:
    def protect(self, data):
        return b"fixture:" + data[::-1]

    def unprotect(self, data):
        if not data.startswith(b"fixture:"):
            raise CredentialVaultError("fixture error")
        return data[len(b"fixture:"):][::-1]


class VaultTests(unittest.TestCase):
    def assert_roundtrip(self):
        with TemporaryDirectory() as temp, patch.dict(os.environ, {"LOCALAPPDATA": temp}):
            saved = OllamaWebKeyVault()
            chatgpt = credential_vault.CredentialVault()
            chatgpt._path.parent.mkdir(parents=True)
            chatgpt._path.write_bytes(b"separate protected fixture")
            saved.store(KEY)
            self.assertTrue(saved.exists())
            self.assertNotIn(KEY.encode(), saved._path.read_bytes())
            self.assertEqual(OllamaWebKeyVault().load(), KEY)
            saved.store("replacement-synthetic-key")
            self.assertEqual(OllamaWebKeyVault().load(), "replacement-synthetic-key")
            self.assertEqual(chatgpt._path.read_bytes(), b"separate protected fixture")
            self.assertTrue(OllamaWebKeyVault().remove())
            self.assertFalse(OllamaWebKeyVault().exists())
            self.assertFalse(saved.remove())
            self.assertEqual(chatgpt._path.read_bytes(), b"separate protected fixture")
            self.assertEqual(list(saved._directory.glob("*.tmp")), [])

    def test_synthetic_vault_roundtrip_and_isolation(self):
        with patch.object(credential_vault, "WindowsDpapi", return_value=FakeDpapi()):
            self.assert_roundtrip()

    @unittest.skipUnless(os.name == "nt", "Real current-user DPAPI requires Windows")
    def test_real_windows_dpapi_roundtrip_and_isolation(self):
        self.assert_roundtrip()

    @unittest.skipUnless(os.name == "nt", "Real current-user DPAPI requires Windows")
    def test_real_windows_all_web_provider_records_are_separate(self):
        with TemporaryDirectory() as temp, patch.dict(os.environ, {"LOCALAPPDATA": temp}):
            providers = ("ollama", "tavily", "exa", "brave")
            vaults = {provider: OllamaWebKeyVault(provider) for provider in providers}
            self.assertEqual(len({vault._path for vault in vaults.values()}), 4)
            for provider, vault in vaults.items():
                vault.store(provider + "-test-key")
                self.assertNotIn((provider + "-test-key").encode(), vault._path.read_bytes())
            self.assertTrue(vaults["exa"].remove())
            for provider in ("ollama", "tavily", "brave"):
                self.assertEqual(vaults[provider].load(), provider + "-test-key")

    def test_key_validation(self):
        self.assertEqual(normalize_web_key(" \n" + KEY + "\n "), KEY)
        for value in (None, {}, "", " ", "two keys", "key\r\nInjected: header", "κλειδί", "a" * 4097):
            with self.assertRaises(CredentialVaultError):
                normalize_web_key(value)

    def test_linked_key_is_not_overwritten_or_removed(self):
        with TemporaryDirectory() as temp, patch.dict(os.environ, {"LOCALAPPDATA": temp}), \
                patch.object(credential_vault, "WindowsDpapi", return_value=FakeDpapi()):
            vault = OllamaWebKeyVault()
            vault._directory.mkdir(parents=True)
            other = Path(temp) / "unrelated.txt"
            other.write_bytes(b"retain this")
            os.link(other, vault._path)
            for action in (lambda: vault.store(KEY), vault.load, vault.remove):
                with self.assertRaises(CredentialVaultError):
                    action()
            self.assertEqual(other.read_bytes(), b"retain this")
            self.assertTrue(vault._path.exists())


class ResolutionTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        for p in (patch.dict(os.environ, {"LOCALAPPDATA": self.temp.name, "OLLAMA_API_KEY": "synthetic-environment-key"}),
                  patch.object(credential_vault, "WindowsDpapi", return_value=FakeDpapi())):
            p.start()
            self.addCleanup(p.stop)
        self.vault = OllamaWebKeyVault()
        self.patcher = patch.object(ollama, "WEB_KEY_VAULT", self.vault)
        self.patcher.start()
        self.addCleanup(self.patcher.stop)

    def test_save_reload_remove_and_only_search_contacts_service(self):
        with patch.object(ollama.http.client, "HTTPSConnection") as https:
            self.assertEqual(ollama.web_key_status()["configured"], True)
            self.assertEqual(ollama.web_key_status()["stored"], False)
            saved = ollama.save_web_key(KEY)
            self.assertEqual(saved, {"configured": True, "stored": True, "environment": True, "canStore": os.name == "nt"})
            self.assertNotIn(KEY, json.dumps(saved))
            https.assert_not_called()
            self.assertEqual(OllamaWebKeyVault().load(), KEY)
            connection = https.return_value
            response = connection.getresponse.return_value
            response.status = 200
            response.read.return_value = json.dumps({"results": [
                {"title":"public source", "url":"https://example.com/public", "content":"public excerpt"},
                {"title":"unexpected echo", "url":"https://example.com/echo", "content":KEY},
            ]}).encode()
            rows = ollama.search_web("public query")
            https.assert_called_once_with("ollama.com", timeout=12)
            method, path, body, headers = connection.request.call_args.args
            self.assertEqual((method, path), ("POST", "/api/web_search"))
            self.assertEqual(json.loads(body), {"query":"public query", "max_results":3})
            self.assertEqual(headers["Authorization"], "Bearer " + KEY)
            self.assertEqual(len(rows), 1)
            self.assertNotIn(KEY, json.dumps(rows))
            https.reset_mock()
            removed = ollama.remove_web_key()
            self.assertEqual(removed, {"configured": True, "stored": False, "environment": True, "canStore": os.name == "nt"})
            https.assert_not_called()
            ollama.search_web("another query")
            self.assertEqual(connection.request.call_args.args[3]["Authorization"], "Bearer synthetic-environment-key")

    def test_one_key_serves_both_local_models_without_provider_fallback(self):
        with patch.dict(os.environ, {"OLLAMA_API_KEY": ""}), \
                patch.object(ollama.http.client, "HTTPSConnection") as https, \
                patch.object(ollama, "local_port", return_value=11435) as local_port, \
                patch.object(ollama, "check_model", return_value={"capabilities": ["completion"]}), \
                patch.object(ollama, "chat", return_value={"content": "Ollama answer"}) as chat, \
                patch.object(lm, "loaded_lm_studio_models", return_value=["lm-fixture"]), \
                patch.object(lm, "complete", return_value={"content": "LM Studio answer"}) as lm_complete:
            self.assertFalse(lm.models()["webReady"])
            body = {"message": "Private question", "agent": False,
                    "passages": [{"title":"Private.pdf", "page":1, "text":"Private excerpt"}],
                    "selectedPdfs": ["Private.pdf"], "webQuery":"public query", "confirmWeb":True}
            for provider, model in ((ollama, "ollama-fixture"), (lm, "lm-fixture")):
                with self.assertRaises(ollama.LocalModelError):
                    provider.ask({**body, "model": model})
            https.assert_not_called()
            self.assertTrue(ollama.save_web_key(KEY)["configured"])
            self.assertTrue(lm.models()["webReady"])
            connection = https.return_value
            response = connection.getresponse.return_value
            response.status = 200
            response.read.return_value = json.dumps({"results":[{"title":"Public source",
                "url":"https://example.com/public", "content":"Public excerpt"}]}).encode()
            for provider, model in ((ollama, "ollama-fixture"), (lm, "lm-fixture")):
                https.reset_mock()
                with self.assertRaisesRegex(ollama.LocalModelError, "Confirm the specific web query"):
                    provider.ask({**body, "model": model, "confirmWeb":False})
                https.assert_not_called()
                local_only = {k:v for k,v in body.items() if k not in ("webQuery", "confirmWeb")}
                provider.ask({**local_only, "model": model})
                https.assert_not_called()
                result = provider.ask({**body, "model": model})
                self.assertEqual(len(result["sources"]), 2)
                self.assertNotIn(KEY, json.dumps(result))
                https.assert_called_once_with("ollama.com", timeout=12)
                method, path, payload, headers = connection.request.call_args.args
                self.assertEqual((method, path), ("POST", "/api/web_search"))
                self.assertEqual(json.loads(payload), {"query":"public query", "max_results":3})
                self.assertEqual(headers["Authorization"], "Bearer " + KEY)
            self.assertEqual(chat.call_args.args[1], "ollama-fixture")
            self.assertEqual(lm_complete.call_args.args[0], "lm-fixture")
            self.assertNotIn(KEY, str(chat.call_args_list))
            self.assertNotIn(KEY, str(lm_complete.call_args_list))
            self.assertEqual(local_port.call_count, 3)  # LM Studio never requires an Ollama runner.
            self.assertFalse(ollama.remove_web_key()["configured"])
            self.assertFalse(lm.models()["webReady"])

    def test_damaged_saved_key_blocks_fallback_until_removed(self):
        self.vault._directory.mkdir(parents=True)
        self.vault._path.write_bytes(b"invalid fixture")
        self.assertEqual(ollama.web_key_status()["configured"], False)
        self.assertEqual(ollama.web_key_status()["stored"], True)
        with patch.object(ollama.http.client, "HTTPSConnection") as https:
            with self.assertRaises(ollama.LocalModelError):
                ollama.search_web("public query")
            https.assert_not_called()
            self.assertTrue(ollama.remove_web_key()["configured"])

    def test_no_environment_or_saved_key_after_remove(self):
        with patch.dict(os.environ, {"OLLAMA_API_KEY": ""}):
            self.assertFalse(ollama.web_ready())
            self.assertTrue(ollama.save_web_key(KEY)["configured"])
            self.assertFalse(ollama.remove_web_key()["configured"])


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.handler = object.__new__(server.Handler)
        self.handler.headers = Message()
        self.handler.headers["Host"] = "127.0.0.1:8767"
        self.handler.headers["Origin"] = "http://127.0.0.1:8767"
        self.handler.headers["Sec-Fetch-Site"] = "same-origin"
        self.handler.headers["Content-Type"] = "application/json"
        self.handler._json = Mock()
        self.handler._read_json = Mock()
        self.result = {"configured": True, "stored": True, "environment": False, "canStore": True}
        for patcher in (patch.object(server, "os", SimpleNamespace(name="nt")),
                        patch.object(ollama, "save_web_key", return_value=self.result),
                        patch.object(ollama, "remove_web_key", return_value={**self.result, "configured":False,"stored":False}),
                        patch.object(ollama, "web_key_status", return_value=self.result)):
            patcher.start()
            self.addCleanup(patcher.stop)

    def call(self, action, body):
        self.handler._json.reset_mock()
        self.handler._read_json.return_value = body
        self.handler._ollama_web_key("/api/local-model/ollama/web-key/" + action)
        return self.handler._json.call_args

    def test_fixed_boolean_status_and_no_raw_echo(self):
        self.assertEqual(self.call("save", {"key":KEY}).args[0], self.result)
        ollama.save_web_key.assert_called_once_with(KEY)
        self.handler._read_json.assert_called_with(8192)
        ollama.web_key_status.return_value = {**self.result, "unexpected": KEY}
        self.assertEqual(self.call("status", {}).args[0], self.result)
        self.assertFalse(self.call("remove", {}).args[0]["stored"])
        self.assertEqual(self.call("save", {"key":KEY, "path":"elsewhere"}).args[1], HTTPStatus.BAD_REQUEST)
        ollama.save_web_key.assert_called_once()

    def test_alternative_provider_key_endpoint_is_isolated(self):
        self.handler._read_json.return_value = {"key": KEY}
        self.handler._ollama_web_key("/api/local-model/exa/web-key/save")
        ollama.save_web_key.assert_called_once_with(KEY, "exa")
        self.assertEqual(self.handler._json.call_args.args[0], self.result)
        self.handler._read_json.return_value = {}
        self.handler._ollama_web_key("/api/local-model/brave/web-key/status")
        ollama.web_key_status.assert_called_once_with("brave")
        self.handler._ollama_web_key("/api/local-model/unknown/web-key/status")
        self.assertEqual(self.handler._json.call_args.args[1], HTTPStatus.FORBIDDEN)

    def test_connection_check_requires_consent_and_no_other_content(self):
        with patch.object(ollama, "verify_web_search", return_value={"verified": True}) as verify:
            for body in ({}, {"confirmed": False}, {"confirmed": 1}, {"confirmed": True, "query": "private"}):
                self.assertEqual(self.call("check", body).args[1], HTTPStatus.BAD_REQUEST)
            verify.assert_not_called()
            self.assertEqual(self.call("check", {"confirmed": True}).args[0], {"verified": True})
            verify.assert_called_once_with("ollama")
            self.handler.headers.replace_header("Sec-Fetch-Site", "cross-site")
            self.assertEqual(self.call("check", {"confirmed": True}).args[1], HTTPStatus.FORBIDDEN)
            verify.assert_called_once()

    def test_fixed_error_never_echoes_a_key(self):
        ollama.save_web_key.side_effect = CredentialVaultError(KEY)
        result = self.call("save", {"key":KEY})
        self.assertEqual(result.args[1], HTTPStatus.BAD_REQUEST)
        self.assertNotIn(KEY, json.dumps(result.args[0]))

    def test_cross_site_and_nonwindows_saves_refused(self):
        self.handler.headers.replace_header("Sec-Fetch-Site", "cross-site")
        self.assertEqual(self.call("save", {"key":KEY}).args[1], HTTPStatus.FORBIDDEN)
        self.handler.headers.replace_header("Sec-Fetch-Site", "same-origin")
        self.handler.headers.replace_header("Origin", "https://example.com")
        self.assertEqual(self.call("save", {"key":KEY}).args[1], HTTPStatus.FORBIDDEN)
        self.handler.headers.replace_header("Origin", "http://127.0.0.1:8767")
        with patch.object(server, "os", SimpleNamespace(name="posix")), patch.object(ollama, "web_key_can_store", return_value=False):
            self.assertEqual(self.call("save", {"key":KEY}).args[1], HTTPStatus.FORBIDDEN)
        ollama.save_web_key.assert_not_called()


class OllamaWebSearchDiagnosticsTest(unittest.TestCase):
    def setUp(self):
        key = patch.object(ollama, "_web_key", return_value=KEY)
        key.start()
        self.addCleanup(key.stop)
        http = patch.object(ollama.http.client, "HTTPSConnection")
        self.connect = http.start()
        self.addCleanup(http.stop)
        self.connection = self.connect.return_value
        self.response = self.connection.getresponse.return_value
        self.response.status = 200

    def test_upstream_http_status_errors_never_read_or_disclose_the_body(self):
        for status, expected in ((401, "denied access"), (403, "denied access"), (402, "payment"),
                                 (429, "request limit"), (408, "timed out"), (504, "timed out"),
                                 (503, "temporarily unavailable"), (404, "rejected the request")):
            with self.subTest(status=status):
                self.response.status = status
                self.response.read.return_value = KEY.encode()
                with self.assertRaisesRegex(ollama.LocalModelError, expected) as caught:
                    ollama.search_web("alan turing")
                self.assertIn(f"HTTP {status}", str(caught.exception))
                self.assertNotIn(KEY, str(caught.exception))
        self.response.read.assert_not_called()

    def test_check_all_four_providers_uses_only_fixed_query_and_safe_result(self):
        for provider, host in (("ollama", "ollama.com"), ("tavily", "api.tavily.com"),
                               ("exa", "api.exa.ai"), ("brave", "api.search.brave.com")):
            with self.subTest(provider=provider):
                self.connect.reset_mock()
                self.response.status = 200
                self.response.read.return_value = b'{"grounding":{"generic":[]}}' if provider == "brave" else b'{"results":[]}'
                self.assertEqual(ollama.verify_web_search(provider), {"verified": True})
                self.connect.assert_called_once_with(host, timeout=12)
                payload = json.loads(self.connection.request.call_args.args[2])
                self.assertEqual(payload.get("q", payload.get("query")), ollama.WEB_SEARCH_CHECK_QUERY)
                for status, reason in ((401, "auth"), (402, "payment"), (429, "limit"), (503, "unavailable")):
                    self.response.status = status
                    self.response.read.reset_mock()
                    self.assertEqual(ollama.verify_web_search(provider), {"verified": False, "reason": reason, "httpStatus": status})
                    self.response.read.assert_not_called()
                self.response.status = 200
                self.response.read.return_value = KEY.encode()
                self.assertEqual(ollama.verify_web_search(provider), {"verified": False, "reason": "invalid"})

    def test_timeout_and_network_failure_do_not_echo_transport_details(self):
        for failure, expected in ((TimeoutError(KEY), "timed out"), (OSError(KEY), "Could not connect")):
            with self.subTest(failure=type(failure)):
                self.connection.getresponse.side_effect = failure
                with self.assertRaisesRegex(ollama.LocalModelError, expected) as caught:
                    ollama.search_web("alan turing")
                self.assertNotIn(KEY, str(caught.exception))
        self.assertEqual(self.connection.close.call_count, 2)

    def test_null_means_no_matches_but_invalid_payloads_are_diagnosed(self):
        self.response.read.return_value = b'{"results":null}'
        self.assertEqual(ollama.search_web("alan turing"), [])
        for payload in (b"not json", b"{}", b'{"results":"wrong"}'):
            with self.subTest(payload=payload):
                self.response.read.return_value = payload
                with self.assertRaisesRegex(ollama.LocalModelError, "invalid"):
                    ollama.search_web("alan turing")
        self.response.read.return_value = b"x" * (ollama.MAX_WEB_RESPONSE + 1)
        with self.assertRaisesRegex(ollama.LocalModelError, "oversized"):
            ollama.search_web("alan turing")



class MultipleWebProviderTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        env = {"LOCALAPPDATA": self.temp.name, "OLLAMA_API_KEY": "ollama-env-fixture",
               "TAVILY_API_KEY": "", "EXA_API_KEY": "", "BRAVE_SEARCH_API_KEY": ""}
        for patcher in (patch.dict(os.environ, env),
                        patch.object(credential_vault, "WindowsDpapi", return_value=FakeDpapi())):
            patcher.start()
            self.addCleanup(patcher.stop)
        factory = patch.object(ollama, "create_web_key_vault", side_effect=OllamaWebKeyVault)
        factory.start()
        self.addCleanup(factory.stop)
        vault = patch.object(ollama, "WEB_KEY_VAULT", OllamaWebKeyVault())
        vault.start()
        self.addCleanup(vault.stop)

    def test_isolated_credentials_and_environment_fallback_no_network(self):
        with patch.object(ollama.http.client, "HTTPSConnection") as https:
            self.assertTrue(ollama.web_key_status()["configured"])
            for provider in ("tavily", "exa", "brave"):
                self.assertFalse(ollama.web_key_status(provider)["configured"])
                self.assertTrue(ollama.save_web_key(provider + "-saved-fixture", provider)["configured"])
                vault = OllamaWebKeyVault(provider)
                self.assertEqual(vault.load(), provider + "-saved-fixture")
                self.assertNotIn((provider + "-saved-fixture").encode(), vault._path.read_bytes())
            self.assertEqual(OllamaWebKeyVault()._path.name, "ollama-web-search.key.dpapi")
            self.assertFalse(OllamaWebKeyVault().exists())
            with patch.dict(os.environ, {"EXA_API_KEY": "exa-env-fixture"}):
                self.assertEqual(ollama._web_key("exa"), "exa-saved-fixture")
                self.assertTrue(ollama.remove_web_key("exa")["configured"])
                self.assertEqual(ollama._web_key("exa"), "exa-env-fixture")
            self.assertFalse(ollama.web_key_status("exa")["configured"])
            self.assertEqual(ollama._web_key("tavily"), "tavily-saved-fixture")
            self.assertEqual(ollama._web_key("brave"), "brave-saved-fixture")
            self.assertEqual(ollama._web_key(), "ollama-env-fixture")
            https.assert_not_called()

    def test_provider_specific_payloads_and_no_fallback_with_private_local_passages(self):
        expected = {
            "tavily": ("api.tavily.com", "/search", "Authorization", "Bearer tavily-key", {
                "query": "public query", "search_depth": "basic", "max_results": 3,
                "include_answer": False, "include_raw_content": False, "auto_parameters": False, "include_images": False
            }, {"results": [{"title": "Public", "url": "https://example.com/public", "content": "Public excerpt"},
                            {"title": "Echo", "url": "https://example.com/echo", "content": "tavily-key"}]}),
            "exa": ("api.exa.ai", "/search", "x-api-key", "exa-key", {
                "query": "public query", "type": "lite", "numResults": 3, "contents": {"highlights": {"maxCharacters": 1200}}
            }, {"results": [{"title": "Public", "url": "https://example.com/public", "highlights": ["Public excerpt"]},
                            {"title": "Echo", "url": "https://example.com/echo", "highlights": ["exa-key"]}]}),
            "brave": ("api.search.brave.com", "/res/v1/llm/context", "X-Subscription-Token", "brave-key", {
                "q": "public query", "count": 3, "maximum_number_of_urls": 3, "maximum_number_of_tokens": 1024,
                "maximum_number_of_tokens_per_url": 512, "enable_local": False, "country": "ALL", "spellcheck": False
            }, {"grounding": {"generic": [{"title": "Public", "url": "https://example.com/public", "snippets": ["Public excerpt"]},
                                          {"title": "Echo", "url": "https://example.com/echo", "snippets": ["brave-key"]}]}}),
        }
        with patch.object(ollama.http.client, "HTTPSConnection") as https, \
                patch.object(ollama, "local_port", return_value=11435), \
                patch.object(ollama, "check_model", return_value={"capabilities": ["completion"]}), \
                patch.object(ollama, "chat", return_value={"content": "Ollama answer"}), \
                patch.object(lm, "loaded_lm_studio_models", return_value=["lm-fixture"]), \
                patch.object(lm, "complete", return_value={"content": "LM Studio answer"}):
            body = {"message": "Private question", "agent": False,
                    "passages": [{"title": "Private.pdf", "page": 1, "text": "Private excerpt"}],
                    "selectedPdfs": ["Private.pdf"], "webQuery": "public query", "confirmWeb": True}
            connection = https.return_value
            response = connection.getresponse.return_value
            response.status = 200
            for provider, (host, path, header, credential, payload, result) in expected.items():
                with self.subTest(provider=provider):
                    with self.assertRaises(ollama.LocalModelError):
                        ollama.ask({**body, "model": "fixture", "webProvider": provider})
                    https.assert_not_called()
                    ollama.save_web_key(provider + "-key", provider)
                    response.read.return_value = json.dumps(result).encode()
                    for inference, model in ((ollama, "fixture"), (lm, "lm-fixture")):
                        https.reset_mock()
                        with self.assertRaisesRegex(ollama.LocalModelError, "Confirm"):
                            inference.ask({**body, "model": model, "webProvider": provider, "confirmWeb": False})
                        https.assert_not_called()
                        reply = inference.ask({**body, "model": model, "webProvider": provider})
                        https.assert_called_once_with(host, timeout=12)
                        method, url, raw, headers = connection.request.call_args.args
                        self.assertEqual((method, url), ("POST", path))
                        self.assertEqual(json.loads(raw), payload)
                        self.assertEqual(headers, {"Content-Type": "application/json", header: credential})
                        self.assertEqual(len(reply["sources"]), 2)
                        self.assertEqual(reply["sources"][1]["url"], "https://example.com/public")
                        self.assertNotIn(provider + "-key", json.dumps(reply))
                    https.reset_mock()
            for invalid in ("unknown", {}, None):
                with self.assertRaises(ollama.LocalModelError):
                    ollama.ask({**body, "model": "fixture", "webProvider": invalid})
            https.assert_not_called()

    def test_alternative_errors_never_read_upstream_body_or_leak_credentials(self):
        with patch.object(ollama.http.client, "HTTPSConnection") as https:
            connection = https.return_value
            response = connection.getresponse.return_value
            for provider in ("tavily", "exa", "brave"):
                ollama.save_web_key(provider + "-key", provider)
                for status, expected in ((401, "denied access"), (403, "denied access"), (402, "payment"), (429, "request limit"), (503, "temporarily unavailable")):
                    response.status = status
                    with self.assertRaisesRegex(ollama.LocalModelError, expected) as caught:
                        ollama.search_web("public query", provider)
                    self.assertNotIn(provider + "-key", str(caught.exception))
            response.read.assert_not_called()


class LocalJsonResponseDisconnectTest(unittest.TestCase):
    def handler(self):
        handler = object.__new__(server.Handler)
        handler.close_connection = False
        for name in ("send_response", "send_header", "end_headers", "wfile"):
            setattr(handler, name, Mock())
        return handler

    def test_disconnect_sending_either_headers_or_body_closes_connection(self):
        for error in (ConnectionAbortedError, BrokenPipeError, ConnectionResetError):
            for target in ("end_headers", "body"):
                with self.subTest(error=error, target=target):
                    handler = self.handler()
                    write = handler.end_headers if target == "end_headers" else handler.wfile.write
                    write.side_effect = error("browser disconnected")
                    handler._json({"error": "local provider could not complete"}, HTTPStatus.SERVICE_UNAVAILABLE)
                    self.assertTrue(handler.close_connection)
                    if target == "end_headers":
                        handler.wfile.write.assert_not_called()

    def test_unrelated_write_and_nonserializable_body_errors_propagate(self):
        handler = self.handler()
        handler.wfile.write.side_effect = OSError("genuine write failure")
        with self.assertRaisesRegex(OSError, "genuine write failure"):
            handler._json({"error": "backend failure"})
        self.assertFalse(handler.close_connection)
        with self.assertRaises(TypeError):
            handler._json({"notSerializable": object()})


if __name__ == "__main__":
    unittest.main()
