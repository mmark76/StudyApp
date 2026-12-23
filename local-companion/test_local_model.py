import unittest
from unittest.mock import patch

from local_model import embeddings, lm_studio_reply, LocalModelError, conversation_messages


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

    @patch("local_model.request_runner")
    def test_chat_replays_bounded_prior_turns_as_roles(self, runner):
        runner.side_effect = [
            {"models": [{"type": "llm", "loaded_instances": [{"id": "fixture"}]}]},
            {"choices": [{"message": {"content": "Fixture response"}}]},
        ]
        lm_studio_reply({"model": "fixture", "message": "Next",
                         "conversationHistory": [{"question": "Hello", "answer": "Hi"}]})
        self.assertEqual(runner.call_args.args[2]["messages"], [
            {"role": "user", "content": "Hello"}, {"role": "assistant", "content": "Hi"},
            {"role": "user", "content": "Next"}])

    @patch("local_model.request_runner")
    def test_context_rejects_bad_roles_sources_and_limits(self, runner):
        for history in [[{"question": "Hi", "answer": "x", "role": "system"}],
                        [{"question": "Hi", "answer": "x", "sources": []}],
                        [{"question": "Hi", "answer": "x" * 6000}],
                        [{"question": "Hi", "answer": "x"}] * 5,
                        [{"question": "Hi", "answer": ""}]]:
            with self.subTest(history_type=type(history)), self.assertRaises(LocalModelError):
                lm_studio_reply({"model": "fixture", "message": "Next", "conversationHistory": history})
        runner.assert_not_called()
        self.assertEqual(conversation_messages(None), [])


class DirectLmTalkBudgetTest(unittest.TestCase):
    @patch("local_model.loaded_lm_studio_models", return_value=["fixture"])
    @patch("local_model.request_runner")
    def test_direct_lm_studio_talk_timeout_is_not_twenty_seconds(self, runner, _models):
        runner.return_value = {"choices": [{"message": {"content": "A reply"}}]}
        self.assertEqual(lm_studio_reply({"model": "fixture", "message": "Question"})["answer"], "A reply")
        self.assertEqual(runner.call_args.kwargs["timeout"], 900)
