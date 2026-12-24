"""Direct, separately billed OpenAI API transport. No ChatGPT OAuth credentials."""
import json
import re
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from credential_vault import CredentialVaultError, OpenAiApiKeyVault
from openai_connection import ChatGptConnectionError, ChatGptModelUnavailable, ChatGptPlanConnection

_MODELS = "https://api.openai.com/v1/models"
_RESPONSES = "https://api.openai.com/v1/responses"
_TEXT_MODEL = re.compile(r"(?:gpt-4\.1(?:-mini|-nano)?|gpt-5(?:\.[1-9][0-9]*)?(?:-mini|-nano|-pro)?)(?:-20[0-9]{2}-[0-9]{2}-[0-9]{2})?\Z")
_MAX_RESPONSE = 1_000_000


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class OpenAiDirect:
    # Reuse only the audited request builders. They consume no OAuth state;
    # every builder delegates to this class's independently authenticated transport.
    create_key_points = ChatGptPlanConnection.create_key_points
    create_learning_goals = ChatGptPlanConnection.create_learning_goals
    create_important_terms = ChatGptPlanConnection.create_important_terms
    create_quiz = ChatGptPlanConnection.create_quiz
    create_flashcards = ChatGptPlanConnection.create_flashcards
    explain_review_card = ChatGptPlanConnection.explain_review_card
    progress_suggestions = ChatGptPlanConnection.progress_suggestions
    summarize_parts = ChatGptPlanConnection.summarize_parts

    def __init__(self, vault=None):
        self._vault = vault if vault is not None else OpenAiApiKeyVault()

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
                raise ChatGptConnectionError("OpenAI API returned an invalid model list.")
            ids = {x["id"] for x in data if isinstance(x, dict) and isinstance(x.get("id"), str)
                   and _TEXT_MODEL.fullmatch(x["id"])}
            return {"models": [{"slug": item, "displayName": item} for item in sorted(ids)[:100]]}
        if body.get("confirmExternalRequest") is not True:
            raise ChatGptConnectionError("Confirm the separately billed OpenAI API request first.")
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
        raise ChatGptConnectionError("Unknown or invalid OpenAI API action.")

    def create_study_roadmap(self, passages, language, model=None):
        prompt, instruction = ChatGptPlanConnection.study_roadmap_request(passages, language)
        source = {"type": "integer", "enum": list(range(1, len(passages) + 1))}
        quote = {"type": "string", "description": "Exact verbatim quote from the identified excerpt."}
        def strict_object(properties):
            return {"type": "object", "properties": properties, "required": list(properties), "additionalProperties": False}
        step = strict_object({"title": {"type": "string"}, "objective": {"type": "string"},
                              "action": {"type": "string"}, "source": source, "quote": quote})
        label = strict_object({"text": {"type": "string"}, "source": source, "quote": quote})
        arrays = {key: {"type": "array", "items": step, "maxItems": 2}
                  for key in ("contents", "chapters", "sections", "concepts", "references", "diagrams")}
        arrays.update({key: {"type": "array", "items": label, "maxItems": 3}
                       for key in ("keywords", "keyPhrases")})
        return self._send_response(prompt, model, instruction, 2450, response_schema=strict_object(arrays))

    def _request(self, url, payload=None):
        key = self._vault.load()
        request = Request(url, method="GET" if payload is None else "POST",
                          headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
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
                raise ChatGptConnectionError("OpenAI API rejected this key or its project permissions.") from None
            if status == 404:
                raise ChatGptModelUnavailable("The selected OpenAI API model is unavailable for this project.") from None
            if status == 429:
                raise ChatGptConnectionError("OpenAI API limit reached. Check the project's usage or billing.") from None
            if status in {400, 422}:
                raise ChatGptConnectionError("OpenAI API did not accept the request or selected model.") from None
            raise ChatGptConnectionError("OpenAI API is temporarily unavailable.") from None
        except (URLError, OSError):
            raise ChatGptConnectionError("Could not reach OpenAI API.") from None
        except (ValueError, UnicodeError):
            raise ChatGptConnectionError("OpenAI API returned an invalid response.") from None

    def _send_response(self, prompt, model=None, developer_instruction=None, max_output_tokens=None, response_schema=None):
        if not isinstance(model, str) or not _TEXT_MODEL.fullmatch(model):
            raise ChatGptModelUnavailable("Select an available OpenAI API text model.")
        messages = [{"role": "developer", "content": developer_instruction}] if developer_instruction else []
        messages.append({"role": "user", "content": prompt})
        payload = {"model": model, "input": messages, "store": False,
                   "max_output_tokens": max_output_tokens or 2000}
        if response_schema is not None:
            payload["text"] = {"format": {"type": "json_schema", "name": "study_roadmap",
                                           "strict": True, "schema": response_schema}}
        result = self._request(_RESPONSES, payload)
        if result.get("status") != "completed" or not isinstance(result.get("output"), list):
            raise ChatGptConnectionError("OpenAI API did not return a complete answer.")
        text = []
        for item in result["output"]:
            if not isinstance(item, dict) or item.get("type") != "message":
                continue
            for part in item.get("content") or []:
                if isinstance(part, dict) and part.get("type") == "output_text" and isinstance(part.get("text"), str):
                    text.append(part["text"])
        answer = "".join(text)
        if not answer.strip():
            raise ChatGptConnectionError("OpenAI API did not return answer text.")
        return {"answer": answer}
