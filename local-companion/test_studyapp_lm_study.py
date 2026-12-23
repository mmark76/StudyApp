import json
import unittest
from unittest.mock import patch

import studyapp_lm_study as lm
from local_model import LocalModelError


class LMStudioStudyTests(unittest.TestCase):
    @patch.object(lm, "request_runner")
    @patch.object(lm, "loaded_lm_studio_models", return_value=["local-model"])
    @patch("studyapp_ollama.search_web")
    def test_selected_pdf_web_sources_and_confirmed_tool_round_trip(self, search, _models, runner):
        search.return_value = [{"type": "web", "title": "Public source", "url": "https://example.org", "text": "Public excerpt"}]
        runner.side_effect = [
            {"choices": [{"message": {"tool_calls": [{"id": "call-test", "type": "function", "function": {
                "name": "plan_study_session", "arguments": '{"minutes":40}'}}]}}]},
            {"choices": [{"message": {"content": "Local answer [1] [2]"}}]},
        ]
        result = lm.ask({"model": "local-model", "agent": True, "message": "Private study question",
                         "passages": [{"title": "Local.pdf", "page": 2, "text": "Private excerpt"}],
                         "webQuery": "public query", "confirmWeb": True})
        search.assert_called_once_with("public query")
        requests = [item.args for item in runner.call_args_list]
        self.assertTrue(all(item[:2] == (1234, "/v1/chat/completions") for item in requests))
        first_message, = requests[0][2]["messages"]
        self.assertEqual(first_message["role"], "user")
        self.assertEqual(json.loads(first_message["content"]), {"question": "Private study question", "sources": result["sources"]})
        tool = requests[1][2]["messages"][-1]
        self.assertEqual(tool["tool_call_id"], "call-test")
        self.assertEqual(json.loads(tool["content"]), {"recall_minutes": 10, "practice_minutes": 20, "review_minutes": 10})
        self.assertNotIn("tools", requests[1][2])
        self.assertEqual([(source["id"], source["type"]) for source in result["sources"]], [(1, "pdf"), (2, "web")])

    @patch.object(lm, "loaded_lm_studio_models", return_value=["local-model"])
    @patch.object(lm, "request_runner")
    def test_unloaded_model_is_rejected_before_chat(self, runner, _models):
        with self.assertRaisesRegex(LocalModelError, "loaded conversation model"):
            lm.ask({"model": "unknown", "agent": False, "message": "Question"})
        runner.assert_not_called()

    @patch.object(lm, "embeddings", return_value={"vectors": [[1, 0]]})
    def test_pdf_embeddings_keep_provider_model(self, embed):
        result = lm.embed({"input": ["Example"]})
        self.assertEqual(result, {"model": lm.EMBEDDING_MODEL, "vectors": [[1, 0]]})
        embed.assert_called_once_with({"input": ["Example"]})
        with self.assertRaisesRegex(LocalModelError, "Re-select"):
            lm.embed({"model": "different-provider", "input": ["Example"]})

    def test_unknown_tool_cannot_run(self):
        with self.assertRaisesRegex(LocalModelError, "unsupported study tool"):
            lm.execute_tools([{"id": "one", "type": "function", "function": {"name": "unknown", "arguments": "{}"}}])


class TalkBudgetTest(unittest.TestCase):
    @patch.object(lm, "request_runner")
    def test_lm_studio_study_uses_fifteen_minutes_and_reports_expiry(self, runner):
        runner.return_value = {"choices": [{"message": {"content": "A reply"}}]}
        self.assertEqual(lm.complete("fixture", [])["content"], "A reply")
        self.assertEqual(runner.call_args.kwargs["timeout"], 900)
        runner.side_effect = lm.LocalModelTimeout()
        with self.assertRaisesRegex(lm.LocalModelError, "15 minutes"):
            lm.complete("fixture", [])
