import unittest
from unittest.mock import patch

from local_model import embeddings, lm_studio_reply, LocalModelError


class LocalModelTests(unittest.TestCase):
    @patch("local_model.request_runner")
    def test_embeddings_preserve_requested_order(self, runner):
        first = [1] + [0] * 767
        second = [0, 1] + [0] * 766
        runner.return_value = {"data": [{"index": 1, "embedding": second}, {"index": 0, "embedding": first}]}
        self.assertEqual(embeddings({"input": ["first", "second"]}), {"vectors": [first, second]})
        runner.assert_called_once_with(1234, "/v1/embeddings", {
            "model": "text-embedding-nomic-embed-text-v1.5",
            "input": ["first", "second"],
        })

    @patch("local_model.request_runner")
    def test_invalid_batch_does_not_contact_runner(self, runner):
        with self.assertRaises(LocalModelError):
            embeddings({"input": ["a" * 1001]})
        runner.assert_not_called()

    @patch("local_model.request_runner")
    def test_chat_checks_loaded_model_and_sends_explicit_text_only(self, runner):
        runner.side_effect = [
            {"models": [{"type": "llm", "loaded_instances": [{"id": "fixture"}]}]},
            {"choices": [{"message": {"content": "Fixture response"}}]},
        ]
        self.assertEqual(lm_studio_reply({
            "model": "fixture", "message": "Explain this", "files": ["ignored.pdf"],
        }), {"answer": "Fixture response"})
        self.assertEqual(runner.call_args.args, (
            1234, "/v1/chat/completions", {
                "model": "fixture", "messages": [{"role": "user", "content": "Explain this"}],
                "max_tokens": 512, "stream": False,
            },
        ))

    @patch("local_model.request_runner")
    def test_embed_only_model_cannot_be_used_for_chat(self, runner):
        runner.return_value = {"models": [{"type": "embedding", "loaded_instances": [{"id": "fixture"}]}]}
        with self.assertRaises(LocalModelError):
            lm_studio_reply({"model": "fixture", "message": "Explain this"})
        runner.assert_called_once_with(1234, "/api/v1/models")
