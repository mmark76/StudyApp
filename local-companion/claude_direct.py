"""Direct, separately billed Claude API transport. No ChatGPT OAuth credentials or OpenAI transport."""
import json
import re
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from credential_vault import CredentialVaultError, ClaudeApiKeyVault
from openai_connection import ChatGptConnectionError, ChatGptModelUnavailable, ChatGptPlanConnection

_MODELS = "https://api.anthropic.com/v1/models?limit=100"
_RESPONSES = "https://api.anthropic.com/v1/messages"
_TEXT_MODEL = re.compile(r"claude-[a-z0-9][a-z0-9.-]{1,79}\Z")
_MAX_RESPONSE = 1_000_000


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class ClaudeDirect:
    # Reuse only the audited request builders. They consume no OAuth state;
    # every builder delegates to this class's independently authenticated transport.
    create_key_points = ChatGptPlanConnection.create_key_points
    create_learning_goals = ChatGptPlanConnection.create_learning_goals
    create_important_terms = ChatGptPlanConnection.create_important_terms
    create_quiz = ChatGptPlanConnection.create_quiz
    create_flashcards = ChatGptPlanConnection.create_flashcards
    create_study_roadmap = ChatGptPlanConnection.create_study_roadmap
    explain_review_card = ChatGptPlanConnection.explain_review_card
    progress_suggestions = ChatGptPlanConnection.progress_suggestions
    summarize_parts = ChatGptPlanConnection.summarize_parts

    def __init__(self, vault=None):
        self._vault = vault if vault is not None else ClaudeApiKeyVault()

    def status(self):
        return {"configured": self._vault.exists()}

    def handle(self, action, body):
        if action == "status" and not body:
            return self.status()
        if action == "save" and set(body) == {"key"}:
            self._vault.store(body["key"])
            return self.status()
        if action == "remove" and not body:
            self._vault.remove()
            return self.status()
        if action == "models" and body == {"confirmProviderCheck": True}:
            result = self._request(_MODELS)
            data = result.get("data")
            if not isinstance(data, list):
                raise ChatGptConnectionError("Claude API returned an invalid model list.")
            ids = {x["id"] for x in data if isinstance(x, dict) and isinstance(x.get("id"), str)
                   and _TEXT_MODEL.fullmatch(x["id"]) and x.get("type") == "model" and x.get("lifecycle") != "retired" and x.get("lifecycle_status") != "retired"}
            return {"models": [{"slug": item, "displayName": item} for item in sorted(ids)[:100]]}
        if body.get("confirmExternalRequest") is not True:
            raise ChatGptConnectionError("Confirm the separately billed Claude API request first.")
        model = body.get("model")
        remaining = set(body) - {"confirmExternalRequest", "model"}
        if action == "ask" and remaining == {"question"}:
            question = body["question"]
            if not isinstance(question, str) or not question.strip() or len(question) > 12000:
                raise ChatGptConnectionError("Enter a question of up to 12,000 characters.")
            return self._send_response(question.strip(), model)
        builders = {"create-key-points": self.create_key_points, "create-learning-goals": self.create_learning_goals,
                    "create-important-terms": self.create_important_terms, "create-quiz": self.create_quiz,
                    "create-flashcards": self.create_flashcards, "create-study-roadmap": self.create_study_roadmap}
        if action in builders and remaining == {"passages", "language"}:
            return builders[action](body["passages"], body["language"], model)
        if action == "explain-review-card" and remaining == {"card", "language"}:
            return self.explain_review_card(body["card"], body["language"], model)
        if action == "progress-suggestions" and remaining == {"snapshot", "language"}:
            return self.progress_suggestions(body["snapshot"], body["language"], model)
        if action == "summarize-parts" and remaining == {"phase", "parts"}:
            return self.summarize_parts(body["phase"], body["parts"], model)
        raise ChatGptConnectionError("Unknown or invalid Claude API action.")

    def _request(self, url, payload=None):
        key = self._vault.load()
        request = Request(url, method="GET" if payload is None else "POST",
                          headers={"x-api-key": key, "anthropic-version": "2026-10-21", "Content-Type": "application/json"},
                          data=None if payload is None else json.dumps(payload).encode("utf-8"))
        try:
            with build_opener(ProxyHandler({}), _NoRedirect()).open(request, timeout=60) as response:
                raw = response.read(_MAX_RESPONSE + 1)
            if len(raw) > _MAX_RESPONSE:
                raise ValueError("Too large")
            data = json.loads(raw)
            if not isinstance(data, dict):
                raise ValueError("Malformed response")
            return data
        except HTTPError as error:
            status = error.code
            error.close()
            if status in {401, 403}:
                raise ChatGptConnectionError("Claude API rejected this key or its project permissions.") from None
            if status == 404:
                raise ChatGptModelUnavailable("The selected Claude API model is unavailable for this project.") from None
            if status == 429:
                raise ChatGptConnectionError("Claude API limit reached. Check the project's usage or billing.") from None
            if status in {400, 422}:
                raise ChatGptConnectionError("Claude API did not accept the request or selected model.") from None
            raise ChatGptConnectionError("Claude API is temporarily unavailable.") from None
        except (URLError, OSError):
            raise ChatGptConnectionError("Could not reach Claude API.") from None
        except (ValueError, UnicodeError):
            raise ChatGptConnectionError("Claude API returned an invalid response.") from None

    def _send_response(self, prompt, model=None, developer_instruction=None, max_output_tokens=None):
        if not isinstance(model, str) or not _TEXT_MODEL.fullmatch(model):
            raise ChatGptModelUnavailable("Select an available Claude API text model.")
        payload = {"model": model, "messages": [{"role": "user", "content": prompt}], "max_tokens": max_output_tokens or 2000}
        if developer_instruction:
            payload["system"] = developer_instruction
        result = self._request(_RESPONSES, payload)
        if result.get("stop_reason") not in ("end_turn", "stop_sequence") or not isinstance(result.get("content"), list):
            raise ChatGptConnectionError("Claude API did not return a complete answer.")
        text = [part["text"] for part in result["content"] if isinstance(part, dict)
                and part.get("type") == "text" and isinstance(part.get("text"), str)]
        answer = "".join(text)
        if not answer.strip():
            raise ChatGptConnectionError("Claude API did not return answer text.")
        return {"answer": answer}
