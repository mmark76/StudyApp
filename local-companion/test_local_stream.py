import io
import json
import unittest
from unittest.mock import Mock, patch

import local_stream as stream


class StreamingTests(unittest.TestCase):
    def response(self, raw):
        run = stream.Run()
        connection = Mock()
        response = connection.getresponse.return_value
        response.status = 200
        response.readline = io.BytesIO(raw).readline
        return run, connection

    def test_ollama_stream_removes_split_inline_and_separate_reasoning(self):
        frames = [
            {"message": {"content": "<thi", "thinking": "secret"}},
            {"message": {"content": "nk>hidden"}},
            {"message": {"content": "</thi"}},
            {"message": {"content": "nk>Αρχή "}},
            {"message": {"content": "τέλος"}, "done": True, "done_reason": "stop"},
        ]
        run, connection = self.response(b"".join((json.dumps(x, ensure_ascii=False)+"\n").encode() for x in frames))
        with patch.object(stream.http.client, "HTTPConnection", return_value=connection):
            result = stream.stream_reply(run, "ollama", 11435, "/api/chat", {"stream": True})
        self.assertEqual(result, {"content": "Αρχή τέλος"})
        self.assertEqual([run.events.get_nowait()["text"] for _ in range(run.events.qsize())], ["Αρχή ", "τέλος"])
        connection.close.assert_called_once()

    def test_lm_studio_requires_explicit_stop_and_done(self):
        raw = b'data: {"choices":[{"delta":{"reasoning_content":"hidden","content":"Answer"},"finish_reason":null}]}\n\n'
        end = b'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'
        run, connection = self.response(raw + end)
        with patch.object(stream.http.client, "HTTPConnection", return_value=connection):
            self.assertEqual(stream.stream_reply(run, "lm-studio", 1234, "/v1/chat/completions", {"stream": True}), {"content":"Answer"})
        for truncated in (raw, raw + b'data: [DONE]\n', raw + b'data: malformed\n'):
            run, connection = self.response(truncated)
            with self.subTest(truncated=truncated), patch.object(stream.http.client, "HTTPConnection", return_value=connection):
                with self.assertRaises(stream.StreamFailure):
                    stream.stream_reply(run, "lm-studio", 1234, "/v1/chat/completions", {})

    def test_upstream_error_does_not_disclose_body(self):
        run, connection = self.response(b'{"error":"fake-secret"}\n')
        with patch.object(stream.http.client, "HTTPConnection", return_value=connection):
            with self.assertRaises(stream.StreamFailure) as error:
                stream.stream_reply(run, "ollama", 11435, "/api/chat", {})
        self.assertNotIn("fake-secret", str(error.exception))

    def test_cancellation_only_shuts_exact_run_socket(self):
        first_id, second_id = "1" * 32, "2" * 32
        first, second = stream.register(first_id), stream.register(second_id)
        try:
            a, b = Mock(), Mock()
            first.attach(a)
            second.attach(b)
            stream.cancel(first_id)
            a.shutdown.assert_called_once()
            self.assertTrue(first.cancelled.is_set())
            b.shutdown.assert_not_called()
            self.assertFalse(second.cancelled.is_set())
        finally:
            stream.remove(first_id, first)
            stream.remove(second_id, second)

    def test_ordinary_local_request_retains_model_checks_and_sources(self):
        body = {"model": "fixture", "message": "Public question", "agent": False,
                "passages": [], "webQuery": "public query", "confirmWeb": True}
        run = stream.Run()
        web = [{"type": "web", "title": "Public", "url": "https://example.test", "text": "source"}]
        with patch.object(stream.ollama, "local_port", return_value=11435), \
                patch.object(stream.ollama, "check_model") as check, \
                patch.object(stream.ollama, "local_only", return_value=True), \
                patch.object(stream.ollama, "search_web", return_value=web) as search, \
                patch.object(stream, "stream_reply", return_value={"content": "Answer"}) as reply:
            result = stream.prepare(run, "ollama", body)
            check.assert_called_once_with(11435, "fixture", "completion")
            search.assert_called_once_with("public query")
            self.assertEqual(result["sources"][0]["id"], 1)
            self.assertEqual(reply.call_args.args[4]["stream"], True)
        with patch.object(stream.ollama, "search_web") as search:
            with self.assertRaises(stream.LocalModelError):
                stream.prepare(run, "ollama", {**body, "confirmWeb": False})
            search.assert_not_called()

    def test_fragmented_reasoning_nesting_and_missing_end_fail_closed(self):
        sanitizer = stream.VisibleText()
        segments = ["<thi", "nking mode='x'>secret <ana", "lysis>nested</analysis>",
                    "still private</thinking>", "Visible answer"]
        self.assertEqual("".join(sanitizer.feed(item) for item in segments), "Visible answer")
        sanitizer.finish()
        sanitizer = stream.VisibleText()
        self.assertEqual(sanitizer.feed("<think>private"), "")
        with self.assertRaises(stream.StreamFailure):
            sanitizer.finish()

    def test_actual_loopback_http_stream_emits_before_done(self):
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        from threading import Event, Thread
        gate = Event()
        run = stream.Run()
        class Fixture(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass
            def do_POST(self):
                self.rfile.read(int(self.headers["Content-Length"]))
                self.send_response(200)
                self.send_header("Content-Type", "application/x-ndjson")
                self.end_headers()
                first = '{"message":{"content":"Αρχή"},"done":false}\n'.encode()
                for byte in first:
                    self.wfile.write(bytes([byte]))
                self.wfile.flush()
                if gate.wait(5):
                    self.wfile.write(b'{"message":{"content":" end"},"done":true}\n')
        with ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server:
            listener = Thread(target=server.serve_forever, daemon=True)
            listener.start()
            results = []
            worker = Thread(target=lambda: results.append(stream.stream_reply(run, "ollama", server.server_port, "/api/chat", {})), daemon=True)
            worker.start()
            try:
                self.assertEqual(run.events.get(timeout=5), {"type":"text", "text":"Αρχή"})
                self.assertFalse(results)
                gate.set()
                worker.join(5)
                self.assertEqual(results, [{"content":"Αρχή end"}])
            finally:
                gate.set()
                run.cancel()
                server.shutdown()
                worker.join(5)
                listener.join(5)

    def test_selected_web_provider_is_used_by_the_streaming_route(self):
        for provider in ("tavily", "exa", "brave"):
            body = {"model": "fixture", "message": "Public question", "agent": False,
                    "passages": [], "webQuery": "public query", "confirmWeb": True, "webProvider": provider}
            web = [{"type": "web", "title": "Public", "url": "https://example.test", "text": "source"}]
            for runner in ("ollama", "lm-studio"):
                with self.subTest(provider=provider, runner=runner), \
                        patch.object(stream.ollama, "local_port", return_value=11435), \
                        patch.object(stream.ollama, "check_model"), \
                        patch.object(stream.ollama, "local_only", return_value=True), \
                        patch.object(stream, "loaded_lm_studio_models", return_value=["fixture"]), \
                        patch.object(stream.ollama, "search_web", return_value=web) as search, \
                        patch.object(stream, "stream_reply", return_value={"content": "Answer"}):
                    result = stream.prepare(stream.Run(), runner, body)
                    search.assert_called_once_with("public query", provider)
                    self.assertEqual(result["sources"][0]["id"], 1)

    def test_stream_transport_invalid_data_and_http_rejection_are_distinct(self):
        for raw, expected in ((b'not-json-secret\n', "invalid streaming data"),
                              (b'\xff\n', "invalid streaming data")):
            run, connection = self.response(raw)
            with self.subTest(raw=raw), patch.object(stream.http.client, "HTTPConnection", return_value=connection):
                with self.assertRaises(stream.StreamFailure) as error:
                    stream.stream_reply(run, "ollama", 11435, "/api/chat", {})
                self.assertIn(expected, str(error.exception))
                self.assertNotIn("secret", str(error.exception))
        run, connection = self.response(b"")
        connection.getresponse.return_value.readline = Mock(side_effect=ConnectionResetError("private-path-secret"))
        with patch.object(stream.http.client, "HTTPConnection", return_value=connection):
            with self.assertRaises(stream.StreamFailure) as error:
                stream.stream_reply(run, "ollama", 11435, "/api/chat", {})
            self.assertIn("connection was interrupted", str(error.exception))
            self.assertNotIn("private-path-secret", str(error.exception))
        run, connection = self.response(b"")
        connection.getresponse.return_value.status = 500
        with patch.object(stream.http.client, "HTTPConnection", return_value=connection):
            with self.assertRaises(stream.StreamFailure) as error:
                stream.stream_reply(run, "ollama", 11435, "/api/chat", {})
            self.assertIn("HTTP 500", str(error.exception))

    def test_unexpected_error_identifies_stage_without_raw_details(self):
        for stage, message in (("web", "web search results"), ("inference", "Ollama response")):
            run = stream.Run()
            run.stage = stage
            with patch.object(stream, "prepare", side_effect=RuntimeError("secret key or private path")):
                stream.work("1" * 32, run, "ollama", {})
            event = run.events.get_nowait()
            self.assertEqual(event["type"], "error")
            self.assertIn(message, event["message"])
            self.assertNotIn("secret", event["message"])
