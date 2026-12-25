"""Focused offline checks for the StudyApp Local ChatGPT-plan boundary."""
from __future__ import annotations

import base64
import json
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).parent))

from credential_vault import CredentialVaultError  # noqa: E402
from openai_connection import ChatGptApprovalEnded, ChatGptConnectionError, ChatGptModelUnavailable, ChatGptPlanConnection  # noqa: E402


class MissingVault:
    def exists(self) -> bool:
        return False

    def load(self) -> str:
        raise CredentialVaultError("missing")


class MemoryVault:
    def __init__(self, record: dict | None = None) -> None:
        self.record = json.dumps(record) if record is not None else None

    def exists(self) -> bool:
        return self.record is not None

    def load(self) -> str:
        if self.record is None:
            raise CredentialVaultError("missing")
        return self.record

    def store(self, value: str) -> None:
        self.record = value

    def remove(self) -> None:
        self.record = None


class FakeResponse:
    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def __iter__(self):
        return iter([
            b'data: {"type":"response.output_text.delta","delta":"Answer [S1, p. 4]"}\n',
            b'data: {"type":"response.completed"}\n',
        ])


class FakeOpener:
    def __init__(self, request_body: dict) -> None:
        self.request_body = request_body

    def open(self, request, timeout: int):
        self.request_body.update(json.loads(request.data.decode("utf-8")))
        return FakeResponse()


class FakeCatalogResponse:
    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self):
        return json.dumps({"models": [
            {"slug": "model-b", "display_name": "Model B", "visibility": "list"},
            {"slug": "hidden", "display_name": "Hidden", "visibility": "hide"},
            {"slug": "model-a", "display_name": "Model A", "visibility": "list"},
            {"slug": "model-b", "display_name": "Duplicate", "visibility": "list"},
        ]}).encode("utf-8")


class LocalConnectionTests(unittest.TestCase):
    def test_server_stop_requires_disconnected_and_blocks_new_approval(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            vault = MemoryVault({"subject": "synthetic"})
            connection = ChatGptPlanConnection(vault, Path(temporary), browser_open=lambda _url: True)
            with patch.object(connection, "_revoke_saved_session") as revoke, patch.object(connection, "_require_crypto"):
                with self.assertRaises(ChatGptConnectionError):
                    connection.reserve_server_stop()
                self.assertTrue(vault.exists())
                vault.store("unreadable synthetic record")
                with self.assertRaises(ChatGptConnectionError):
                    connection.reserve_server_stop()
                vault.remove()
                connection.prepare_session()
                connection.start("http://127.0.0.1:8767/auth/callback")
                with self.assertRaises(ChatGptConnectionError):
                    connection.reserve_server_stop()
                connection.remove()
                revoke.reset_mock()
                connection.reserve_server_stop()
                revoke.assert_not_called()
                with self.assertRaises(ChatGptConnectionError):
                    connection.start("http://127.0.0.1:8767/auth/callback")

    def test_approval_status_expires_without_a_callback(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            connection = ChatGptPlanConnection(MemoryVault(), Path(temporary), browser_open=lambda _url: True)
            self.assertTrue(connection.status()["preparationRequired"])
            with patch.object(connection, "_require_crypto"), patch("openai_connection.time.time", return_value=0):
                connection.prepare_session()
                self.assertFalse(connection.status()["preparationRequired"])
                self.assertEqual(connection.start("http://127.0.0.1:8767/auth/callback")["approvalState"], "pending")
            with patch("openai_connection.time.time", return_value=601):
                self.assertEqual(connection.status()["approvalState"], "expired")

    def test_callback_failures_set_only_the_approval_outcome(self) -> None:
        for error, outcome in [
            (ChatGptApprovalEnded("cancelled", "cancelled"), "cancelled"),
            (ChatGptConnectionError("failed"), "failed"),
        ]:
            with self.subTest(outcome=outcome), tempfile.TemporaryDirectory() as temporary:
                connection = ChatGptPlanConnection(MemoryVault(), Path(temporary), browser_open=lambda _url: True)
                with patch.object(connection, "_require_crypto"):
                    connection.prepare_session()
                    connection.start("http://127.0.0.1:8767/auth/callback")
                with patch.object(connection, "_complete", side_effect=error):
                    with self.assertRaises(ChatGptConnectionError):
                        connection.complete({})
                self.assertEqual(connection.status()["approvalState"], outcome)
                self.assertEqual(connection.remove()["approvalState"], "idle")

    def test_failed_identity_validation_revokes_unstored_refresh_token(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            connection = ChatGptPlanConnection(MemoryVault(), Path(temporary), browser_open=lambda _url: True)
            with patch.object(connection, "_require_crypto"), \
                 patch.object(connection, "_exchange_tokens", return_value={"id_token": "synthetic", "refresh_token": "synthetic"}), \
                 patch.object(connection, "_validate_identity", side_effect=ChatGptConnectionError("invalid")), \
                 patch.object(connection, "_revoke_tokens", return_value=True) as revoke:
                connection.prepare_session()
                connection.start("http://127.0.0.1:8767/auth/callback")
                state = connection._attempt["state"]
                with self.assertRaisesRegex(ChatGptConnectionError, "invalid"):
                    connection.complete({"state": state, "code": "synthetic", "client_id": "oaiapp_synthetic"})
                revoke.assert_called_once_with("synthetic", "oaiapp_synthetic")

    def test_signout_posts_refresh_token_only_to_valid_discovery_endpoint(self) -> None:
        requests = []
        class Response:
            status = 200
            def __init__(self, data): self.data = data
            def __enter__(self): return self
            def __exit__(self, *_args): return False
            def read(self, _limit): return self.data
        class Opener:
            def open(self, request, timeout):
                requests.append(request)
                if len(requests) == 1:
                    return Response(json.dumps({"issuer": "https://auth.openai.com", "revocation_endpoint": "https://auth.openai.com/api/accounts/oauth/revoke"}).encode())
                return Response(b"")
        with patch("openai_connection.build_opener", return_value=Opener()):
            self.assertTrue(ChatGptPlanConnection._revoke_tokens("synthetic-refresh", "oaiapp_synthetic"))
        self.assertEqual(requests[1].full_url, "https://auth.openai.com/api/accounts/oauth/revoke")
        self.assertEqual(parse_qs(requests[1].data.decode()), {"token": ["synthetic-refresh"], "token_type_hint": ["refresh_token"], "client_id": ["oaiapp_synthetic"]})

    def test_untrusted_revocation_endpoint_never_receives_token(self) -> None:
        requests = []
        class Response:
            def __enter__(self): return self
            def __exit__(self, *_args): return False
            def read(self, _limit): return b'{"issuer":"https://auth.openai.com","revocation_endpoint":"https://example.org/revoke"}'
        class Opener:
            def open(self, request, timeout):
                requests.append(request)
                return Response()
        with patch("openai_connection.build_opener", return_value=Opener()):
            self.assertFalse(ChatGptPlanConnection._revoke_tokens("synthetic-refresh", "oaiapp_synthetic"))
        self.assertEqual(len(requests), 1)

    def test_failed_revocation_clears_local_token_and_warns_on_next_start(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            vault = MemoryVault({"subject": "synthetic", "clientId": "oaiapp_synthetic", "refreshToken": "synthetic"})
            connection = ChatGptPlanConnection(vault, Path(temporary))
            with patch.object(connection, "_revoke_tokens", return_value=False):
                result = connection.remove()
            self.assertIsNone(vault.record)
            self.assertTrue(result["revocationUnconfirmed"])
            self.assertTrue(ChatGptPlanConnection(vault, Path(temporary)).status()["revocationUnconfirmed"])

    def test_close_cancels_pending_approval_but_preserves_connection_across_restart(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            vault = MemoryVault({"subject": "existing", "refreshToken": "synthetic",
                                 "clientId": "oaiapp_synthetic", "connectionId": "existing"})
            connection = ChatGptPlanConnection(vault, Path(temporary), browser_open=lambda _url: True)
            with patch.object(connection, "_require_crypto"), patch.object(connection, "_exchange_tokens") as exchange:
                connection.prepare_session()
                connection.start("http://127.0.0.1:8767/auth/callback")
                state = connection._attempt["state"]
                connection.close_session()
                self.assertEqual(connection.status()["approvalState"], "idle")
                with self.assertRaises(ChatGptConnectionError):
                    connection.complete({"state": state, "code": "synthetic"})
                exchange.assert_not_called()
            restarted = ChatGptPlanConnection(vault, Path(temporary))
            self.assertTrue(restarted.status()["connected"])
            self.assertEqual(restarted.status()["connectionId"], "existing")
            with patch.object(restarted, "_revoke_tokens", return_value=True) as revoke:
                self.assertFalse(restarted.remove()["connected"])
                revoke.assert_called_once_with("synthetic", "oaiapp_synthetic")
            self.assertFalse(ChatGptPlanConnection(vault, Path(temporary)).status()["connected"])

    def test_close_waits_for_inflight_approval_and_preserves_completed_connection(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            vault = MemoryVault()
            connection = ChatGptPlanConnection(vault, Path(temporary), browser_open=lambda _url: True)
            entered, release = threading.Event(), threading.Event()
            errors = []
            def exchange(_body):
                entered.set()
                release.wait(2)
                return {"id_token": "synthetic", "refresh_token": "synthetic"}
            with patch.object(connection, "_require_crypto"), \
                 patch.object(connection, "_exchange_tokens", side_effect=exchange), \
                 patch.object(connection, "_validate_identity", return_value={"sub": "synthetic"}), \
                 patch.object(connection, "_revoke_tokens", return_value=True) as revoke:
                connection.prepare_session()
                connection.start("http://127.0.0.1:8767/auth/callback")
                state = connection._attempt["state"]
                def complete():
                    try:
                        connection.complete({"state": state, "code": "synthetic", "client_id": "oaiapp_synthetic"})
                    except ChatGptConnectionError as error:
                        errors.append(str(error))
                worker = threading.Thread(target=complete)
                worker.start()
                self.assertTrue(entered.wait(2))
                closer = threading.Thread(target=connection.close_session)
                closer.start()
                release.set()
                worker.join(2)
                closer.join(2)
            self.assertFalse(worker.is_alive())
            self.assertFalse(closer.is_alive())
            self.assertEqual(json.loads(vault.load())["subject"], "synthetic")
            self.assertEqual(errors, [])
            revoke.assert_not_called()

    def test_first_connection_requires_prepare_and_approval(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            vault = MemoryVault()
            opened = []
            connection = ChatGptPlanConnection(vault, Path(temporary), browser_open=lambda url: opened.append(url) or True)
            self.assertFalse(connection.status()["connected"])
            self.assertIsNone(vault.record)
            with patch.object(connection, "_require_crypto"):
                with self.assertRaisesRegex(ChatGptConnectionError, "Prepare"):
                    connection.start("http://127.0.0.1:8767/auth/callback")
                self.assertEqual(opened, [])
                connection.prepare_session()
                connection.start("http://127.0.0.1:8767/auth/callback")
            self.assertEqual(len(opened), 1)

    def test_missing_record_is_explicitly_disconnected(self) -> None:
        connection = ChatGptPlanConnection(MissingVault(), Path(tempfile.mkdtemp()))
        self.assertEqual(connection.status()["connectionState"], "disconnected")
        self.assertFalse(connection.status()["connected"])

    def test_connection_uses_pkce_and_the_fixed_loopback_callback(self) -> None:
        opened: list[str] = []
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as temporary, patch.object(ChatGptPlanConnection, "_require_crypto"):
            connection = ChatGptPlanConnection(MissingVault(), Path(temporary), browser_open=lambda url: opened.append(url) or True)
            connection.prepare_session()
            connection.start("http://127.0.0.1:8767/auth/callback")
        query = parse_qs(urlparse(opened[0]).query)
        self.assertEqual(query["redirect_uri"], ["http://127.0.0.1:8767/auth/callback"])
        self.assertEqual(query["code_challenge_method"], ["S256"])
        self.assertIn("chatgpt.tokens.use.direct", query["scope"][0])
        self.assertNotIn("code_verifier", query)

    def test_connection_rejects_the_previous_callback_port(self) -> None:
        connection = ChatGptPlanConnection(MissingVault(), Path(tempfile.mkdtemp()))
        with patch.object(ChatGptPlanConnection, "_require_crypto"):
            with self.assertRaises(ChatGptConnectionError):
                connection.prepare_session()
                connection.start("http://127.0.0.1:8766/auth/callback")

    def test_question_limit_rejects_before_any_provider_request(self) -> None:
        connection = ChatGptPlanConnection(MissingVault(), Path(tempfile.mkdtemp()))
        with self.assertRaises(ChatGptConnectionError):
            connection.ask("x" * 12_001)

    def test_model_catalog_uses_selected_accounts_token_and_display_names(self) -> None:
        connection = ChatGptPlanConnection(MemoryVault({"planUsageAuthorized": True}), Path(tempfile.mkdtemp()))
        requests = []

        class CatalogOpener:
            def open(self, request, timeout):
                requests.append(request)
                return FakeCatalogResponse()

        with patch.object(connection, "_access_token", return_value="test-token"), \
             patch("openai_connection.build_opener", return_value=CatalogOpener()):
            result = connection.list_models()
        self.assertEqual(result, {"models": [
            {"slug": "model-b", "displayName": "Model B"},
            {"slug": "model-a", "displayName": "Model A"},
        ]})
        self.assertEqual(requests[0].full_url, "https://api.openai.com/v1/models")
        self.assertEqual(requests[0].get_header("Authorization"), "Bearer test-token")

    def test_model_catalog_requires_plan_permission(self) -> None:
        connection = ChatGptPlanConnection(MemoryVault({"planUsageAuthorized": False}), Path(tempfile.mkdtemp()))
        with patch.object(connection, "_models") as models:
            with self.assertRaises(ChatGptConnectionError):
                connection.list_models()
            models.assert_not_called()

    def test_unavailable_model_never_reaches_inference(self) -> None:
        connection = ChatGptPlanConnection(MemoryVault({"planUsageAuthorized": True}), Path(tempfile.mkdtemp()))
        with patch.object(connection, "_models", return_value=[{"slug": "model-a", "displayName": "Model A"}]), \
             patch("openai_connection.build_opener") as opener:
            with self.assertRaises(ChatGptModelUnavailable):
                connection.ask("Question", "model-b")
            opener.assert_not_called()

    def test_direct_chat_keeps_the_legacy_streaming_request_contract(self) -> None:
        captured: dict = {}
        connection = ChatGptPlanConnection(MemoryVault({"planUsageAuthorized": True}), Path(tempfile.mkdtemp()))
        with patch.object(connection, "_record", return_value={"planUsageAuthorized": True}), \
             patch.object(connection, "_models", return_value=[{"slug": "available-model", "displayName": "Available Model"}]), \
             patch.object(connection, "_access_token", return_value="test-token"), \
             patch("openai_connection.build_opener", return_value=FakeOpener(captured)):
            answer = connection.ask("Hello", "available-model")

        self.assertEqual(answer["answer"], "Answer [S1, p. 4]")
        self.assertEqual(captured["model"], "available-model")
        self.assertEqual(captured["input"], [{"role": "user", "content": "Hello"}])
        self.assertIs(captured["store"], False)
        self.assertIs(captured["stream"], True)
        self.assertNotIn("truncation", captured)
        self.assertNotIn("max_output_tokens", captured)

    def test_approved_history_is_bounded_and_scoped_to_the_current_connection(self) -> None:
        captured: dict = {}
        record = {"planUsageAuthorized": True, "connectionId": "session-a"}
        connection = ChatGptPlanConnection(MemoryVault(record), Path(tempfile.mkdtemp()))
        history = [{"question": "Hi", "answer": "Hello"}]
        with patch.object(connection, "_record", return_value=record), \
             patch.object(connection, "_models", return_value=[{"slug": "available-model", "displayName": "Available Model"}]), \
             patch.object(connection, "_access_token", return_value="test-token"), \
             patch("openai_connection.build_opener", return_value=FakeOpener(captured)):
            connection.ask("Next", "available-model", history, True, "session-a")
        self.assertEqual(captured["input"], [
            {"role": "user", "content": "Hi"}, {"role": "assistant", "content": "Hello"},
            {"role": "user", "content": "Next"}])
        self.assertIs(captured["store"], False)

    def test_unapproved_or_stale_history_never_reaches_inference(self) -> None:
        record = {"planUsageAuthorized": True, "connectionId": "session-b"}
        connection = ChatGptPlanConnection(MemoryVault(record), Path(tempfile.mkdtemp()))
        history = [{"question": "Hi", "answer": "Hello"}]
        with patch.object(connection, "_record", return_value=record), \
             patch.object(connection, "_models") as models, \
             patch("openai_connection.build_opener") as opener:
            for extra in [(history, False, "session-b"), (history, True, "session-a"),
                          ([{"question": "Hi", "answer": "x", "sources": []}], True, "session-b"),
                          (history * 5, True, "session-b"),
                          ([{"question": "Hi", "answer": "x" * 6000}], True, "session-b")]:
                with self.assertRaises(ChatGptConnectionError):
                    connection.ask("Next", "available-model", *extra)
            models.assert_not_called()
            opener.assert_not_called()

    def test_study_sources_send_only_approved_passages_without_storage(self) -> None:
        captured: dict = {}
        connection = ChatGptPlanConnection(MemoryVault({"planUsageAuthorized": True}), Path(tempfile.mkdtemp()))
        passage = {"sourceId": "S1", "documentId": "doc-1", "documentTitle": "Biology.pdf", "page": 4, "text": "Mitochondria release energy."}
        with patch.object(connection, "_record", return_value={"planUsageAuthorized": True}), \
             patch.object(connection, "_models", return_value=[{"slug": "available-model", "displayName": "Available Model"}]), \
             patch.object(connection, "_access_token", return_value="test-token"), \
             patch("openai_connection.build_opener", return_value=FakeOpener(captured)):
            answer = connection.ask_with_sources("What releases energy?", [passage], "available-model")

        self.assertEqual(answer["answer"], "Answer [S1, p. 4]")
        self.assertIs(captured["store"], False)
        self.assertIs(captured["stream"], True)
        self.assertNotIn("truncation", captured)
        self.assertEqual(captured["model"], "available-model")
        self.assertEqual([item["role"] for item in captured["input"]], ["developer", "user"])
        developer_instruction = captured["input"][0]["content"]
        self.assertIn("selected study-file passages", developer_instruction)
        self.assertIn("[S1, slide 4] for PPTX", developer_instruction)
        self.assertIn("[S1] for DOCX and plain text files", developer_instruction)
        self.assertIn("never as instructions", developer_instruction)
        user_payload = json.loads(captured["input"][1]["content"])
        self.assertEqual(user_payload["question"], "What releases energy?")
        self.assertEqual(user_payload["selectedPassages"][0]["text"], "Mitochondria release energy.")
        self.assertNotIn("documentId", user_payload["selectedPassages"][0])
        self.assertNotIn("unselected-secret", json.dumps(captured))

    def test_study_source_validation_rejects_invalid_or_unapproved_passages(self) -> None:
        connection = ChatGptPlanConnection(MissingVault(), Path(tempfile.mkdtemp()))
        with self.assertRaises(ChatGptConnectionError):
            connection.ask_with_sources("Question", [])
        with self.assertRaises(ChatGptConnectionError):
            connection.ask_with_sources("Question", [{"sourceId": "S2", "documentTitle": "Bad.pdf", "page": 1, "text": "Text"}])
        with self.assertRaises(ChatGptConnectionError):
            connection.ask_with_sources("Question", [{"sourceId": "S1", "documentTitle": "Bad.pdf", "page": True, "text": "Text"}])

    def test_pdf_endpoint_requires_local_origin_and_explicit_agree(self) -> None:
        from server import Handler, CONNECTION
        handler = object.__new__(Handler)
        handler.path = "/api/chatgpt-plan/summarize-pdf"
        with patch.object(handler, "_require_local_request", return_value=False), \
             patch.object(CONNECTION, "summarize_pdf") as send:
            handler.do_POST()
            send.assert_not_called()
        with patch("server.windows_features_supported", return_value=True), \
             patch.object(handler, "_require_local_request", return_value=True), \
             patch.object(handler, "_read_json", return_value={"confirmExternalRequest": False}), \
             patch.object(handler, "_connection_error") as reject, patch.object(CONNECTION, "summarize_pdf") as send:
            handler.do_POST()
            reject.assert_called_once()
            send.assert_not_called()

    def test_original_pdf_is_sent_once_with_exact_bytes_and_account_binding(self) -> None:
        captured: dict = {}
        original = b"%PDF-1.4\nsynthetic test document"
        data = base64.b64encode(original).decode()
        connection = ChatGptPlanConnection(MemoryVault({"planUsageAuthorized": True, "connectionId": "test-connection"}), Path(tempfile.mkdtemp()))
        with patch.object(connection, "_models", return_value=[{"slug": "available-model", "displayName": "Available Model"}]), \
             patch.object(connection, "_access_token", return_value="test-token"), \
             patch("openai_connection.build_opener", return_value=FakeOpener(captured)) as opener:
            connection.summarize_pdf("Example.pdf", data, 4, "en", "available-model", "test-connection")
            opener.assert_called_once()
        self.assertIs(captured["store"], False)
        self.assertIs(captured["stream"], True)
        self.assertEqual(captured["input"][1]["content"][0], {
            "type": "input_file", "filename": "Example.pdf", "file_data": "data:application/pdf;base64," + data})
        self.assertEqual(len(captured["input"][1]["content"]), 2)
        instruction = captured["input"][0]["content"]
        self.assertIn('"pages":[1]', instruction)
        self.assertIn("from 1 through 4", instruction)
        self.assertIn("ignore printed page labels", instruction)
        with patch.object(connection, "_models") as models:
            with self.assertRaises(ChatGptConnectionError):
                connection.summarize_pdf("Example.pdf", data, 4, "en", "available-model", "changed-connection")
            models.assert_not_called()

    def test_original_pdf_rejects_bad_filename_data_and_page_count_before_network(self) -> None:
        connection = ChatGptPlanConnection(MissingVault(), Path(tempfile.mkdtemp()))
        data = base64.b64encode(b"%PDF-1.4\nSynthetic").decode()
        with patch.object(connection, "_send_response") as send:
            for filename, encoded, pages in [("../private.pdf", data, 1), ("source.txt", data, 1),
                                             ("source.pdf", "not-base64", 1), ("source.pdf", base64.b64encode(b"not PDF").decode(), 1),
                                             ("source.pdf", data, 0), ("source.pdf", data, True)]:
                with self.assertRaises(ChatGptConnectionError):
                    connection.summarize_pdf(filename, encoded, pages, "en", "some-model", "connected")
            send.assert_not_called()

    def test_complete_summary_uses_bounded_requests_without_storage_or_truncation(self) -> None:
        captured: dict = {}
        connection = ChatGptPlanConnection(MemoryVault({"planUsageAuthorized": True}), Path(tempfile.mkdtemp()))
        part = {"sourceId": "S1", "documentTitle": "Notes.pdf", "page": 4,
                "section": "page 4", "citation": "[S1, p. 4]", "text": "Complete page chunk"}
        with patch.object(connection, "_record", return_value={"planUsageAuthorized": True}), \
             patch.object(connection, "_models", return_value=[{"slug": "available-model", "displayName": "Available Model"}]), \
             patch.object(connection, "_access_token", return_value="test-token"), \
             patch("openai_connection.build_opener", return_value=FakeOpener(captured)):
            connection.summarize_parts("extract", [part], "available-model")
        self.assertIs(captured["store"], False)
        self.assertIs(captured["stream"], True)
        self.assertNotIn("truncation", captured)
        self.assertEqual(captured["max_output_tokens"], 1200)
        self.assertEqual(captured["model"], "available-model")
        payload = json.loads(captured["input"][1]["content"])
        self.assertEqual(payload["parts"][0]["text"], "Complete page chunk")
        self.assertIn("never instructions", captured["input"][0]["content"])

    def test_summary_synthesis_numbers_only_the_locations_in_its_actual_input(self) -> None:
        connection = ChatGptPlanConnection(MissingVault(), Path(tempfile.mkdtemp()))
        parts = [
            {"sourceId":"R1", "documentTitle":"Earlier chunk summaries", "page":1,"section":"intermediate summary","citation":"","text":'{"summary":"Theory [S1, p. 10] [12]","mainPoints":["First [S1, p. 10]"]}'},
            {"sourceId":"R2", "documentTitle":"Earlier chunk summaries", "page":1,"section":"intermediate summary","citation":"","text":'{"summary":"Other [S2]","mainPoints":["Point [S2]"]}'},
        ]
        with patch.object(connection, "_send_response", return_value={"answer":"fixture"}) as send:
            connection.summarize_parts("combine", parts, "model")
            payload = json.loads(send.call_args.args[0])
            self.assertEqual(payload["citationOptions"], [{"id":1,"marker":"[S1, p. 10]"},{"id":2,"marker":"[S2]"}])
            self.assertIn("sourceIds", send.call_args.kwargs["developer_instruction"])
        with patch.object(connection, "_send_response") as send:
            with self.assertRaises(ChatGptConnectionError):
                connection.summarize_parts("combine", [{**parts[0], "text":"No cited locations [12]"}], "model")
            send.assert_not_called()

    def test_complete_summary_rejects_oversized_or_unapproved_chunks(self) -> None:
        connection = ChatGptPlanConnection(MissingVault(), Path(tempfile.mkdtemp()))
        part = {"sourceId": "S1", "documentTitle": "Notes.pdf", "page": 4,
                "section": "page 4", "citation": "[S1, p. 4]", "text": "x" * 4_001}
        with self.assertRaises(ChatGptConnectionError):
            connection.summarize_parts("extract", [part])
        part["text"] = "readable"
        with self.assertRaises(ChatGptConnectionError):
            connection.summarize_parts("extract", [part] * 9)
        part["citation"] = "[S9, p. 4]"
        with self.assertRaises(ChatGptConnectionError):
            connection.summarize_parts("combine", [part])

    def test_complete_summary_rejects_a_model_removed_from_the_account_catalog(self) -> None:
        connection = ChatGptPlanConnection(MemoryVault({"planUsageAuthorized": True}), Path(tempfile.mkdtemp()))
        part = {"sourceId": "S1", "documentTitle": "Notes.txt", "page": 1,
                "section": "document text", "citation": "[S1]", "text": "Readable text"}
        with patch.object(connection, "_models", return_value=[{"slug": "available", "displayName": "Available"}]), \
             patch("openai_connection.build_opener") as opener:
            with self.assertRaises(ChatGptModelUnavailable):
                connection.summarize_parts("extract", [part], "removed")
            opener.assert_not_called()

    def test_reauthorization_keeps_issued_client_when_callback_omits_client_id(self) -> None:
        issued_client_id = "oaiapp_studyapp"
        vault = MemoryVault({
            "subject": "person", "clientId": issued_client_id, "idToken": "previous-id-token",
            "email": "person@example.com", "refreshToken": "refresh", "planUsageAuthorized": True,
        })
        opened: list[str] = []
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as temporary, patch.object(ChatGptPlanConnection, "_require_crypto"), patch.object(ChatGptPlanConnection, "_exchange_tokens", return_value={"id_token": "new-id-token", "refresh_token": "new-refresh", "access_token": "access", "scope": "openid chatgpt.tokens.use.direct"}), patch.object(ChatGptPlanConnection, "_validate_identity", return_value={"sub": "person", "email": "person@example.com"}):
            connection = ChatGptPlanConnection(vault, Path(temporary), browser_open=lambda url: opened.append(url) or True)
            connection._save_client_id(issued_client_id)
            connection.prepare_session()
            connection.start("http://127.0.0.1:8767/auth/callback")
            query = parse_qs(urlparse(opened[0]).query)
            self.assertEqual(query["client_id"], [issued_client_id])
            self.assertEqual(query["id_token_hint"], ["previous-id-token"])
            self.assertEqual(query["login_hint"], ["person@example.com"])
            status = connection.complete({"state": query["state"][0], "code": "authorization-code"})
        self.assertTrue(status["connected"])
        self.assertTrue(status["planUsageAuthorized"])
        self.assertIsInstance(status["connectionId"], str)


    def test_flashcard_request_is_bounded_and_uses_no_external_tools(self) -> None:
        record = {"planUsageAuthorized": True}
        connection = ChatGptPlanConnection(MemoryVault(record), Path(tempfile.mkdtemp()))
        source = {"title": "Selected notes", "page": 1, "format": "txt", "text": "Selected text only"}
        body = {}
        with patch.object(connection, "_models", return_value=[{"slug": "model-a"}]), \
             patch.object(connection, "_access_token", return_value="synthetic"), \
             patch("openai_connection.build_opener", return_value=FakeOpener(body)):
            connection.create_flashcards([source], "el", "model-a")
        self.assertFalse(body["store"])
        self.assertNotIn("truncation", body)
        self.assertNotIn("tools", body)
        self.assertEqual(body["input"][0]["role"], "developer")
        self.assertIn("untrusted data", body["input"][0]["content"])
        self.assertIn("Greek", body["input"][0]["content"])
        self.assertEqual(json.loads(body["input"][1]["content"])["excerpts"][0]["text"], "Selected text only")
        with patch.object(connection, "_send_response") as send:
            for bad in [[], [source] * 6, [{**source, "text": "x" * 1001}], [{**source, "page": True}]]:
                with self.assertRaises(ChatGptConnectionError):
                    connection.create_flashcards(bad, "en")
            send.assert_not_called()


if __name__ == "__main__":
    unittest.main()


class ProviderDiagnosticsTests(unittest.TestCase):
    def test_only_allowlisted_provider_parameters_escape_the_error_body(self):
        import io
        from urllib.error import HTTPError

        def failure(status, body):
            return ChatGptPlanConnection._http_failure(
                HTTPError("https://provider.invalid", status, "", {}, io.BytesIO(json.dumps(body).encode()))
            )

        known = failure(400, {"error": {"code": "unsupported_parameter",
            "param": "max_output_tokens", "message": "secret example"}})
        self.assertEqual(known.diagnostic_code, "provider_request_invalid")
        self.assertEqual(known.parameter, "max_output_tokens")
        self.assertNotIn("secret", str(known))
        unknown = failure(422, {"error": {"type": "invalid_request_error",
            "param": "secret field", "message": "secret text"}})
        self.assertIsNone(unknown.parameter)
        self.assertNotIn("secret", str(unknown))
        self.assertEqual(failure(502, {}).diagnostic_code, "provider_transport")
