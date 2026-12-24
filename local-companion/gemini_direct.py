"""Direct Google Gemini Developer API transport; no OAuth or other provider credentials."""
import json
import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from credential_vault import CredentialVaultError, GeminiApiKeyVault
from openai_connection import ChatGptConnectionError, ChatGptModelUnavailable, ChatGptPlanConnection

_MODELS = "https://generativelanguage.googleapis.com/v1beta/models"
_TEXT_MODEL = re.compile(r"gemini-(?:[1-9][0-9]*(?:\.[0-9]+)?-)?(?:flash(?:-lite)?|pro|carbon|neon|hydrogen|helium)(?:-(?:preview|exp|latest|[0-9]+))*\Z")
# These exact published model names support the respective thinking level.
_THINKING_LEVEL = {
    "gemini-4-carbon": "LOW", "gemini-4-neon": "LOW", "gemini-4-hydrogen": "LOW",
    "gemini-helium": "MINIMAL", "gemini-3.8-flash": "LOW", "gemini-3.6-flash": "MINIMAL",
    "gemini-3.5-flash-lite": "MINIMAL", "gemini-3.1-pro-preview": "LOW",
    "gemini-3.1-flash-lite-preview": "MINIMAL",
}
_MAX_RESPONSE = 1_000_000


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class GeminiDirect:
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
        self._vault = vault if vault is not None else GeminiApiKeyVault()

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
        if action == "models" and set(body) == {"confirmProviderCheck"} and body["confirmProviderCheck"] is True:
            return self._models()
        if body.get("confirmExternalRequest") is not True:
            raise ChatGptConnectionError("Confirm the separately billed Gemini API request first.")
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
        raise ChatGptConnectionError("Unknown or invalid Gemini API action.")

    def _models(self):
        ids = set()
        tokens = set()
        token = None
        # The provider paginates model metadata. Bound both pages and response size.
        for _ in range(5):
            query = {"pageSize": 100}
            if token:
                query["pageToken"] = token
            data = self._request(_MODELS + "?" + urlencode(query))
            models = data.get("models")
            if not isinstance(models, list):
                raise ChatGptConnectionError("Gemini API returned an invalid model list.")
            for item in models:
                if not isinstance(item, dict):
                    continue
                name = item.get("name")
                methods = item.get("supportedGenerationMethods")
                if (isinstance(name, str) and name.startswith("models/")
                        and isinstance(methods, list) and "generateContent" in methods
                        and self._is_text_model(name[7:])):
                    ids.add(name[7:])
            token = data.get("nextPageToken")
            if token is None or token == "":
                break
            if not isinstance(token, str) or len(token) > 2048 or token in tokens:
                raise ChatGptConnectionError("Gemini API returned an invalid model list.")
            tokens.add(token)
        return {"models": [{"slug": item, "displayName": item} for item in sorted(ids)[:100]]}

    @staticmethod
    def _is_text_model(model):
        return isinstance(model, str) and 0 < len(model) <= 100 and _TEXT_MODEL.fullmatch(model) is not None

    def _request(self, url, payload=None):
        key = self._vault.load()
        request = Request(url, method="GET" if payload is None else "POST",
                          headers={"x-goog-api-key": key, "Content-Type": "application/json"},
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
                raise ChatGptConnectionError("Gemini API rejected this key or its project permissions.") from None
            if status == 404 and payload is not None:
                raise ChatGptModelUnavailable("The selected Gemini API model is unavailable for this project.") from None
            if status in {402, 429}:
                raise ChatGptConnectionError("Gemini API account or usage limit reached. Check the project's usage or billing.") from None
            if status in {400, 422}:
                raise ChatGptConnectionError("Gemini API did not accept the request, API key or selected model.") from None
            raise ChatGptConnectionError("Gemini API is temporarily unavailable.") from None
        except (URLError, OSError):
            raise ChatGptConnectionError("Could not reach Gemini API.") from None
        except (ValueError, UnicodeError):
            raise ChatGptConnectionError("Gemini API returned an invalid response.") from None

    def _send_response(self, prompt, model=None, developer_instruction=None, max_output_tokens=None):
        if not self._is_text_model(model):
            raise ChatGptModelUnavailable("Select an available Gemini API text model.")
        limit = 2000 if max_output_tokens is None else max_output_tokens
        if type(limit) is not int or not 1 <= limit <= 3500:
            raise ChatGptConnectionError("Invalid Gemini API answer limit.")
        if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 120000:
            raise ChatGptConnectionError("Invalid Gemini API prompt.")
        config = {"candidateCount": 1, "maxOutputTokens": limit, "responseModalities": ["TEXT"]}
        if model in _THINKING_LEVEL:
            config["thinkingConfig"] = {"thinkingLevel": _THINKING_LEVEL[model], "includeThoughts": False}
        payload = {"contents": [{"role": "user", "parts": [{"text": prompt}]}],
                   "generationConfig": config}
        if developer_instruction:
            payload["systemInstruction"] = {"parts": [{"text": developer_instruction}]}
        result = self._request(_MODELS + "/" + model + ":generateContent", payload)
        candidates = result.get("candidates")
        if not isinstance(candidates, list) or len(candidates) != 1 or not isinstance(candidates[0], dict):
            raise ChatGptConnectionError("Gemini API did not return a complete answer.")
        candidate = candidates[0]
        if candidate.get("finishReason") == "MAX_TOKENS":
            raise ChatGptConnectionError("Gemini API reached its answer limit. Try a shorter prompt or another Gemini model.")
        if candidate.get("finishReason") != "STOP":
            raise ChatGptConnectionError("Gemini API did not return a complete answer.")
        content = candidate.get("content")
        parts = content.get("parts") if isinstance(content, dict) else None
        if not isinstance(parts, list):
            raise ChatGptConnectionError("Gemini API did not return answer text.")
        text = []
        for part in parts:
            if not isinstance(part, dict):
                raise ChatGptConnectionError("Gemini API returned an invalid answer.")
            if part.get("thought") is True:
                continue
            if not isinstance(part.get("text"), str) or set(part) - {"text", "thought", "thoughtSignature"}:
                raise ChatGptConnectionError("Gemini API returned a non-text answer.")
            text.append(part["text"])
        answer = "".join(text)
        if not answer.strip():
            raise ChatGptConnectionError("Gemini API did not return answer text.")
        return {"answer": answer}
