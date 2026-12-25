import json
import unittest
from unittest.mock import patch

import studyapp_ollama as ollama


class OllamaTests(unittest.TestCase):
    def setUp(self):
        self.payload = {"model": "qwen3:8b", "message": "Synthetic question", "agent": False}
        # Never inspect the developer/current user\u2019s saved web credential in tests.
        vault = patch.object(ollama, "WEB_KEY_VAULT")
        saved = vault.start()
        saved.exists.return_value = False
        self.addCleanup(vault.stop)

    @patch.object(ollama, "request_runner")
    def test_cloud_enabled_does_not_receive_a_question(self, runner):
        runner.return_value = {"cloud": {"disabled": False}}
        with self.assertRaisesRegex(ollama.LocalModelError, "Start Ollama"):
            ollama.ask(self.payload)
        self.assertEqual([call.args[1] for call in runner.call_args_list], ["/api/status", "/api/status"])

    @patch.object(ollama, "request_runner")
    def test_embeddings_stay_local_and_pin_the_model(self, runner):
        runner.side_effect = [
            {"cloud": {"disabled": True}}, {"models": [{"name": "bge-m3:latest"}]},
            {"capabilities": ["embedding"]}, {"embeddings": [[1, 0], [0, 1]]},
        ]
        result = ollama.embed({"input": ["One", "Two"], "model": "bge-m3:latest"})
        self.assertEqual(result, {"model": "bge-m3:latest", "vectors": [[1, 0], [0, 1]]})
        self.assertEqual(runner.call_args.args, (11435, "/api/embed", {"model": "bge-m3:latest", "input": ["One", "Two"], "truncate": True}))

    @patch.object(ollama.http.client, "HTTPSConnection")
    @patch.object(ollama, "request_runner")
    @patch.dict(ollama.os.environ, {"OLLAMA_API_KEY": "synthetic-test-key"})
    def test_pdf_agent_and_web_have_separate_data_paths(self, runner, https):
        call = {"function": {"name": "plan_study_session", "arguments": {"minutes": 30}}}
        runner.side_effect = [
            {"cloud": {"disabled": True}}, {"capabilities": ["completion", "tools"]},
            {"cloud": {"disabled": True}}, {"message": {"tool_calls": [call]}},
            {"cloud": {"disabled": True}}, {"message": {"content": "Synthetic combined answer."}},
        ]
        remote = https.return_value
        remote.getresponse.return_value.status = 200
        remote.getresponse.return_value.read.return_value = json.dumps({"results": [
            {"title": "Public source", "url": "https://example.org/study", "content": "Public snippet"},
            {"title": "Invalid link", "url": "javascript:void(0)", "content": "Invalid snippet"},
        ]}).encode()
        pdf = {"title": "Local synthetic.pdf", "page": 2, "text": "Synthetic private PDF excerpt"}
        reply = ollama.ask({**self.payload, "agent": True, "passages": [pdf], "webQuery": "public query", "confirmWeb": True})
        https.assert_called_once_with("ollama.com", timeout=12)
        method, endpoint, body, _ = remote.request.call_args.args
        self.assertEqual((method, endpoint), ("POST", "/api/web_search"))
        self.assertEqual(json.loads(body), {"query": "public query", "max_results": 3})
        local = [call.args[2] for call in runner.call_args_list if call.args[1] == "/api/chat"]
        self.assertEqual(set(local[0]), {"model", "messages", "stream", "tools"})
        first_message, = local[0]["messages"]
        self.assertEqual(first_message["role"], "user")
        self.assertEqual(json.loads(first_message["content"]), {"question": self.payload["message"], "sources": reply["sources"]})
        self.assertEqual(json.loads(local[1]["messages"][-1]["content"]),
                         {"recall_minutes": 7, "practice_minutes": 15, "review_minutes": 8})
        self.assertNotIn("tools", local[1])
        self.assertEqual([(source["type"], source["id"]) for source in reply["sources"]], [("pdf", 1), ("web", 2)])

    @patch.object(ollama, "request_runner")
    @patch.object(ollama.http.client, "HTTPSConnection")
    def test_no_web_call_without_explicit_confirmation(self, https, runner):
        with self.assertRaisesRegex(ollama.LocalModelError, "Confirm"):
            ollama.ask({**self.payload, "webQuery": "unconfirmed"})
        https.assert_not_called()
        runner.assert_not_called()

    def test_unknown_tools_and_bad_arguments_are_refused(self):
        for tool, args in [("open_file", {"file": "example"}), ("plan_study_session", {"minutes": True})]:
            with self.subTest(tool=tool), self.assertRaises(ollama.LocalModelError):
                ollama.run_tool(tool, args)

    @patch.object(ollama, "local_only", return_value=True)
    @patch.object(ollama, "request_runner", side_effect=ollama.LocalModelTimeout())
    def test_slow_chat_reports_answer_timeout(self, runner, _policy):
        with self.assertRaisesRegex(ollama.LocalModelError, "did not finish in 15 minutes"):
            ollama.chat(11435, "qwen3:8b", [], [])
        self.assertEqual(runner.call_args.kwargs["timeout"], 900)

    @patch("local_model.monotonic", side_effect=[0, 0, 200])
    @patch.object(ollama, "request_runner")
    def test_agent_has_one_time_budget_and_survives_old_cutoff(self, runner, _clock):
        call = {"function": {"name": "plan_study_session", "arguments": {"minutes": 30}}}
        runner.side_effect = [
            {"cloud": {"disabled": True}}, {"capabilities": ["completion", "tools"]},
            {"cloud": {"disabled": True}}, {"message": {"tool_calls": [call]}},
            {"cloud": {"disabled": True}}, {"message": {"content": "Answer after 200 seconds"}},
        ]
        self.assertEqual(ollama.ask({**self.payload, "agent": True})["answer"], "Answer after 200 seconds")
        calls = [call for call in runner.call_args_list if call.args[1] == "/api/chat"]
        self.assertEqual([call.kwargs["timeout"] for call in calls], [900, 700])

    def test_sampled_pdf_summary_passes_question_and_excerpts_without_instructions(self):
        passages = [{"title": "sample.pdf", "page": page, "text": "Excerpt"} for page in [1, 3, 5, 7, 9]]
        request = {"message": "Summarize", "agent": False, "passages": passages, "pdfOverview": "sampled"}
        question, _, sources, query, filenames = ollama.study_request(request)
        messages, sources = ollama.study_messages(question, sources, query, filenames)
        self.assertEqual(len(messages), 1)
        self.assertEqual(messages[0]["role"], "user")
        self.assertEqual(json.loads(messages[0]["content"]), {"question": "Summarize", "sources": sources})
        self.assertEqual(len(sources), 5)

    @patch.object(ollama, "request_runner")
    def test_sampled_summary_has_its_own_schema_timeout_and_no_tools(self, runner):
        runner.side_effect = [
            {"cloud": {"disabled": True}}, {"capabilities": ["completion", "thinking"]},
            {"cloud": {"disabled": True}}, {"message": {"content": '{"summary":{"text":"Summary","sourceIds":[1]},"mainPoints":[{"text":"Point","sourceIds":[1]}]}'}},
        ]
        request = {**self.payload, "task": "sampled-summary", "pdfOverview": "sampled",
                   "passages": [{"title": "sample.pdf", "page": 2, "text": "Excerpt"}]}
        reply = ollama.ask(request)
        self.assertEqual(json.loads(reply["answer"])["mainPoints"], ["Point [S1]"])
        self.assertEqual(reply["sources"][0]["id"], 1)
        payload = runner.call_args.args[2]
        self.assertEqual(runner.call_args.kwargs["timeout"], 900)
        self.assertEqual(payload["format"]["properties"]["mainPoints"]["type"], "array")
        self.assertEqual(payload["format"]["properties"]["summary"]["properties"]["sourceIds"]["items"]["enum"], [1])
        self.assertIs(payload["think"], False)
        self.assertNotIn("tools", payload)

    @patch.object(ollama, "local_only", return_value=True)
    @patch.object(ollama, "request_runner")
    def test_summary_separates_timeout_from_incomplete_output(self, runner, _policy):
        runner.side_effect = ollama.LocalModelTimeout()
        with self.assertRaises(ollama.SampledSummaryTimeout):
            ollama.sampled_summary(11435, "gemma3:4b", [], False, [1])
        self.assertNotIn("think", runner.call_args.args[2])
        runner.side_effect = None
        runner.return_value = {"message": {"content": "{}"}, "done_reason": "length"}
        with self.assertRaises(ollama.SampledSummaryFormatError):
            ollama.sampled_summary(11435, "gemma3:4b", [], False, [1])

    def test_structured_summary_preserves_only_model_selected_source_ids(self):
        value = {"summary": {"text": "Summary", "sourceIds": [3, 1, 3]},
                 "mainPoints": [{"text": "Point", "sourceIds": [2]}]}
        result = json.loads(ollama.validated_sampled_summary(json.dumps(value), [1, 2, 3]))
        self.assertEqual(result, {"summary": "Summary [S3] [S1]", "mainPoints": ["Point [S2]"]})
        value["summary"]["text"] = "Already cited [S1]"
        self.assertEqual(json.loads(ollama.validated_sampled_summary(json.dumps(value), [1, 2, 3]))["summary"],
                         "Already cited [S1] [S3]")

    def test_structured_summary_rejects_missing_or_unknown_citations_and_inline_markers(self):
        for text, ids in [("Summary", []), ("Summary", [4]), ("Summary", ["1"]),
                          ("Summary", [True]), ("Summary [S9]", [1]), ("Summary [S2]", [1]), ("Summary [S1, page 99]", [1])]:
            with self.subTest(text=text, ids=ids):
                value = {"summary": {"text": text, "sourceIds": ids},
                         "mainPoints": [{"text": "Point", "sourceIds": [1]}]}
                with self.assertRaises(ollama.SampledSummaryFormatError) as error:
                    ollama.validated_sampled_summary(json.dumps(value), [1, 2, 3])
                self.assertEqual(error.exception.code, "sampled-summary-citations")

    def test_structured_summary_rejects_malformed_and_empty_results(self):
        for content in ["not JSON", '{"summary":"uncited","mainPoints":[]}', '{"summary":{}, "mainPoints":[{}]}']:
            with self.subTest(content=content), self.assertRaises(ollama.SampledSummaryFormatError) as error:
                ollama.validated_sampled_summary(content, [1])
            self.assertEqual(error.exception.code, "sampled-summary-format")
        empty = {"summary": {"text": "", "sourceIds": [1]},
                 "mainPoints": [{"text": "Point", "sourceIds": [1]}]}
        with self.assertRaises(ollama.SampledSummaryFormatError) as error:
            ollama.validated_sampled_summary(json.dumps(empty), [1])
        self.assertEqual(error.exception.code, "sampled-summary-incomplete")

    @patch.object(ollama, "local_port", return_value=11435)
    @patch.object(ollama, "check_model", return_value={"capabilities": ["completion", "thinking"]})
    @patch.object(ollama, "local_only", return_value=True)
    @patch.object(ollama, "request_runner")
    def test_full_summary_batch_has_bounded_output_and_globally_valid_references(self, runner, _policy, _model, _port):
        runner.return_value = {"message": {"content": json.dumps({
            "summary": {"text": "Summary", "sourceIds": [7, 11]},
            "mainPoints": [{"text": "Point", "sourceIds": [11]}]})}}
        body = {"phase": "extract", "parts": [
            {"text": "First", "sourceIds": [7], "location": "page 3"},
            {"text": "Last", "sourceIds": [11], "location": "page 8"}],
            "model": "qwen3:4b", "language": "en", "final": False}
        result = ollama.complete_summary(body)
        self.assertEqual(json.loads(result["answer"])["summary"], "Summary [S7] [S11]")
        payload = runner.call_args.args[2]
        self.assertEqual(payload["format"]["properties"]["summary"]["properties"]["sourceIds"]["items"]["enum"], [7, 11])
        self.assertEqual(payload["options"]["num_predict"], 600)
        self.assertEqual(payload["format"]["properties"]["mainPoints"]["maxItems"], 4)
        self.assertFalse(payload["think"])
        self.assertNotIn("tools", payload)
        self.assertEqual(runner.call_args.kwargs["timeout"], 900)
        self.assertEqual(json.loads(payload["messages"][0]["content"])["sources"], body["parts"])

        # Only the actual original IDs present in intermediate summaries may
        # be cited by the final model request.
        body.update(phase="combine", final=True, parts=[{"text": result["answer"], "sourceIds": [7, 11]}])
        ollama.complete_summary(body)
        payload = runner.call_args.args[2]
        self.assertEqual(payload["options"]["num_predict"], 1400)
        self.assertEqual(payload["format"]["properties"]["summary"]["properties"]["sourceIds"]["items"]["enum"], [7, 11])
        runner.return_value = {"message": {"content": '{"summary":{"text":"Wrong","sourceIds":[8]},"mainPoints":[{"text":"Wrong","sourceIds":[8]}]}'}}
        with self.assertRaises(ollama.SampledSummaryFormatError) as error:
            ollama.complete_summary(body)
        self.assertEqual(error.exception.code, "sampled-summary-citations")

    @patch("local_model.loaded_lm_studio_models", return_value=["local-model"])
    @patch.object(ollama, "request_runner")
    def test_lm_studio_full_summary_preserves_source_ids_and_local_endpoint(self, runner, _models):
        body = {"phase": "extract", "parts": [
            {"text": "First file", "sourceIds": [1], "location": "page 1"},
            {"text": "Other file", "sourceIds": [2], "location": "document text"}],
            "model": "local-model", "language": "en", "final": True}
        runner.return_value = {"choices": [{"finish_reason": "stop", "message": {"content": json.dumps({
            "summary": {"text": "Summary", "sourceIds": [1, 2]},
            "mainPoints": [{"text": "Point", "sourceIds": [2]}]})}}]}
        result = ollama.complete_summary(body, "lm-studio")
        self.assertEqual(json.loads(result["answer"])["summary"], "Summary [S1] [S2]")
        args = runner.call_args.args
        self.assertEqual(args[:2], (1234, "/v1/chat/completions"))
        self.assertNotIn("tools", args[2])
        self.assertEqual(json.loads(args[2]["messages"][0]["content"])["sources"], body["parts"])
        runner.return_value = {"choices": [{"finish_reason": "length", "message": {"content": "{}"}}]}
        with self.assertRaises(ollama.SampledSummaryFormatError):
            ollama.complete_summary(body, "lm-studio")

    @patch.object(ollama, "local_port")
    def test_full_summary_rejects_bad_inputs_before_contacting_runner(self, port):
        body = {"phase": "extract", "model": "qwen3:4b", "language": "en", "final": False}
        good = {"text": "Synthetic", "sourceIds": [7], "location": "page 1"}
        for parts in [[good] * 2, [{**good, "text": "x" * 1001}],
                      [{**good, "sourceIds": [True]}], [good] * 7]:
            with self.subTest(parts=len(parts)), self.assertRaises(ollama.LocalModelError):
                ollama.complete_summary({**body, "parts": parts})
        intermediate = json.dumps({"summary": "Example [S7]", "mainPoints": ["Point [S7]"]})
        with self.assertRaises(ollama.SampledSummaryFormatError):
            ollama.complete_summary({**body, "phase": "combine",
                                     "parts": [{"text": intermediate, "sourceIds": [7, 8]}]})
        port.assert_not_called()

    @patch.object(ollama, "local_port", return_value=11435)
    @patch.object(ollama, "check_model", return_value={"capabilities": ["completion"]})
    @patch.object(ollama, "local_only", return_value=False)
    @patch.object(ollama, "request_runner")
    def test_full_summary_refuses_cloud_enabled_runner(self, runner, _policy, _model, _port):
        with self.assertRaises(ollama.SampledSummaryFormatError) as error:
            ollama.complete_summary({"phase": "extract", "parts": [{"text": "Synthetic", "sourceIds": [1], "location": "page 1"}],
                                     "model": "qwen3:4b", "language": "en", "final": True})
        self.assertEqual(error.exception.code, "local-summary-provider")
        runner.assert_not_called()

    def test_attachment_question_passes_selected_filenames_as_data(self):
        question = "Ποια PDF έχω επιλέξει;"
        for selected in ([], ["Μάθημα.pdf"]):
            with self.subTest(selected=selected):
                message, _, passages, query, filenames = ollama.study_request({
                    "message": question, "agent": False, "selectedPdfs": selected
                })
                messages, sources = ollama.study_messages(message, passages, query, filenames)
                self.assertEqual(len(messages), 1)
                self.assertEqual(messages[0]["role"], "user")
                self.assertEqual(json.loads(messages[0]["content"]), {"question": question, "selectedPdfs": selected})
                self.assertEqual(sources, [])

    def test_plain_question_has_no_source_instructions_or_wrapper(self):
        for question in ("hi", "What is recursion?", "φτιαξε δομημενη μελέτη"):
            with self.subTest(question=question):
                messages, sources = ollama.study_messages(question, [], None)
                self.assertEqual(messages, [{"role": "user", "content": question}])
                self.assertEqual(sources, [])

    def test_only_final_answer_is_shown_when_reasoning_is_marked(self):
        answer = {"content": "<think>Synthetic hidden text</think>\n\nHello!", "thinking": "Synthetic hidden field"}
        self.assertEqual(ollama.study_reply(answer, [], "Ollama")["answer"], "Hello!")
        with self.assertRaisesRegex(ollama.LocalModelError, "no final answer"):
            ollama.study_reply({"content": "<think>Unfinished reasoning"}, [], "Ollama")

    def test_document_excerpts_preserve_format_and_part(self):
        for fmt in ("docx", "pptx", "txt", "markdown"):
            excerpt = {"title": "source", "page": 2, "text": "source text", "format": fmt}
            self.assertEqual(ollama.pdf_sources([excerpt]), [
                {"type": "document", "title": "source", "part": 2, "text": "source text", "format": fmt}
            ])
        with self.assertRaises(ollama.LocalModelError):
            ollama.pdf_sources([{"title": "source", "page": 2, "text": "source text", "format": "exe"}])

    @patch.object(ollama, "request_runner")
    def test_ordinary_chat_sends_recent_turns_without_sources(self, runner):
        runner.side_effect = [
            {"cloud": {"disabled": True}}, {"capabilities": ["completion"]},
            {"cloud": {"disabled": True}}, {"message": {"content": "Reply"}},
        ]
        ollama.ask({**self.payload, "conversationHistory": [{"question": "Hi", "answer": "Hello"}]})
        self.assertEqual(runner.call_args.args[2]["messages"], [
            {"role": "user", "content": "Hi"}, {"role": "assistant", "content": "Hello"},
            {"role": "user", "content": self.payload["message"]}])

    @patch.object(ollama, "request_runner")
    def test_context_cannot_enter_source_or_study_requests(self, runner):
        context = [{"question": "Hi", "answer": "Hello"}]
        for extra in [{"agent": True}, {"passages": [{"title": "local.pdf", "page": 1, "text": "Text"}]},
                      {"webQuery": "public", "confirmWeb": True}]:
            with self.assertRaises(ollama.LocalModelError):
                ollama.ask({**self.payload, **extra, "conversationHistory": context})
        runner.assert_not_called()
