import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from openai_connection import ChatGptConnectionError, ChatGptPlanConnection
from test_openai_connection import FakeOpener, MemoryVault


class ProgressAiSuggestionsTests(unittest.TestCase):
    def test_strict_numeric_snapshot_without_tools_or_storage(self):
        with tempfile.TemporaryDirectory() as temporary:
            link = ChatGptPlanConnection(MemoryVault({"planUsageAuthorized": True}), Path(temporary))
            metrics = {"days": 30, "flashcards": {"sessions": 1, "reviewed": 10},
                       "quiz": {"sessions": 1, "reviewed": 6, "correct": 5},
                       "review": {"sessions": 0, "reviewed": 0}}
            body = {}
            with patch.object(link, "_models", return_value=[{"slug": "model-a"}]), \
                 patch.object(link, "_access_token", return_value="synthetic"), \
                 patch("openai_connection.build_opener", return_value=FakeOpener(body)):
                link.progress_suggestions(metrics, "el")
            self.assertFalse(body["store"])
            self.assertNotIn("tools", body)
            self.assertEqual(body["truncation"], "disabled")
            self.assertEqual(json.loads(body["input"][1]["content"]), metrics)
            with patch.object(link, "_send_response") as send:
                for invalid in [{**metrics, "history": []}, {**metrics, "days": True},
                                {**metrics, "quiz": {"sessions": 1, "reviewed": 6, "correct": 7}},
                                {**metrics, "review": {"sessions": 0, "reviewed": 4}},
                                {**metrics, "review": {"sessions": 1, "reviewed": "4"}}]:
                    with self.assertRaises(ChatGptConnectionError):
                        link.progress_suggestions(invalid, "en")
                send.assert_not_called()
