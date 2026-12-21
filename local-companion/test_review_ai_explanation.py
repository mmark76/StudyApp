import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from openai_connection import ChatGptConnectionError, ChatGptPlanConnection
from test_openai_connection import FakeOpener, MemoryVault


class ReviewAiExplanationTests(unittest.TestCase):
    def test_only_card_text_without_tools_or_storage(self):
        with tempfile.TemporaryDirectory() as temporary:
            link = ChatGptPlanConnection(MemoryVault({"planUsageAuthorized": True}), Path(temporary))
            card = {"question": "Why?", "answer": "Because."}
            body = {}
            with patch.object(link, "_models", return_value=[{"slug": "model-a"}]), \
                 patch.object(link, "_access_token", return_value="synthetic"), \
                 patch("openai_connection.build_opener", return_value=FakeOpener(body)):
                link.explain_review_card(card, "el", "model-a")
            self.assertFalse(body["store"])
            self.assertNotIn("tools", body)
            self.assertEqual(body["truncation"], "disabled")
            self.assertEqual(json.loads(body["input"][1]["content"]), card)
            with patch.object(link, "_send_response") as send:
                for invalid in [{**card, "history": []}, {**card, "answer": "x" * 1601}, {}]:
                    with self.assertRaises(ChatGptConnectionError):
                        link.explain_review_card(invalid, "en", "model-a")
                send.assert_not_called()
