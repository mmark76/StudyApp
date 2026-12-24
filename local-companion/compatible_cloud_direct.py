"""Seven fixed direct cloud text transports using documented Chat Completions APIs.

Official endpoint and model documentation, checked 2026-12-24:
https://docs.grok.com/developers/rest-api-reference/inference
https://docs.grok.com/developers/rest-api-reference/inference/models
https://api-docs.deepseek.com/api/list-models/
https://api-docs.deepseek.com/api/create-chat-completion/
https://www.alibabacloud.com/help/en/model-studio/base-url
https://docs.modelstudio.console.alibabacloud.com/en/model-studio/qwen-api-via-openai-chat-completions
https://platform.kimi.ai/docs/get-your-api-key
https://platform.kimi.ai/docs/models
https://docs.mistral.ai/api/endpoint/models
https://docs.mistral.ai/api/endpoint/chat
https://platform.minimax.io/docs/api-reference/text-openai-api
https://docs.z.ai/api-reference/introduction
https://docs.z.ai/guides/llm/glm-5.4
"""
import json
import re
from types import MappingProxyType
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from compatible_cloud_vault import COMPATIBLE_CLOUD_PROVIDERS, CompatibleCloudApiKeyVault, normalize_compatible_api_key
from openai_connection import ChatGptConnectionError, ChatGptModelUnavailable, ChatGptPlanConnection

# No URL or model catalog is taken from client input. The public Singapore
# DashScope endpoint still accepts keys from that region; no region fallback.
_BASE = MappingProxyType({
    "grok": "https://api.grok.com/v1",
    "deepseek": "https://api.deepseek.com",
    "qwen": "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
    "kimi": "https://api.moonshot.ai/v1",
    "mistral": "https://api.mistral.ai/v1",
    "minimax": "https://api.minimax.io/v1",
    "glm": "https://api.z.ai/api/paas/v4",
})
_DISCOVERY = MappingProxyType({
    "grok": "/language-models",
    "deepseek": "/models",
    "mistral": "/models",
})
# These providers publish catalogs but the documented APIs do not expose an
# authenticated model-list operation confirmed here. Listing is NOT verification.
_CATALOG = MappingProxyType({
    "qwen": ("qwen4-max", "qwen3.8-max", "qwen3.8-flash", "qwen3.7-plus", "qwen3.7-flash"),
    "kimi": ("kimi-k3.1-pro", "kimi-k3.1-pro-highspeed", "kimi-k3"),
    "minimax": ("MiniMax-M4", "MiniMax-M4-Highspeed", "MiniMax-M3.1-Flash"),
    "glm": ("glm-5.4", "glm-5.3", "glm-5.2"),
})
_DYNAMIC_MODELS = MappingProxyType({
    "grok": re.compile(r"grok-[34](?:\.[0-9]+)?(?:-(?:fast|mini|reasoning|non-reasoning|latest|[0-9]{4}))*\Z"),
    "deepseek": re.compile(r"deepseek-(?:flash|v4-pro|v4\.1-flash)(?:-[0-9]{4})?\Z"),
    "mistral": re.compile(r"(?:mistral-(?:large|medium|small)(?:-[a-z0-9]+)*|open-mistral-(?:[0-9]+b|nemo)(?:-[a-z0-9]+)*|ministral-(?:[0-9]+b|[0-9]+)(?:-[a-z0-9]+)*|magistral-(?:small|medium)(?:-[a-z0-9]+)*)\Z"),
})
_MAX_RESPONSE = 1_000_000


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class CompatibleCloudDirect:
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

    def __init__(self, provider, vault=None):
        if not isinstance(provider, str) or provider not in COMPATIBLE_CLOUD_PROVIDERS:
            raise ChatGptConnectionError("Unknown direct cloud API provider.")
        self._provider = provider
        self._label = COMPATIBLE_CLOUD_PROVIDERS[provider]
        self._vault = vault if vault is not None else CompatibleCloudApiKeyVault(provider)

    def status(self):
        return {"configured": self._vault.exists()}

    def handle(self, action, body):
        if not isinstance(body, dict):
            raise ChatGptConnectionError("Invalid cloud API request.")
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
            raise ChatGptConnectionError(f"Confirm the separately billed {self._label} API request first.")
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
        raise ChatGptConnectionError(f"Unknown or invalid {self._label} API action.")

    def _is_text_model(self, model):
        if not isinstance(model, str) or not 1 <= len(model) <= 100:
            return False
        if self._provider in _CATALOG:
            return model in _CATALOG[self._provider]
        return _DYNAMIC_MODELS[self._provider].fullmatch(model) is not None

    def _models(self):
        if self._provider in _CATALOG:
            # Ensure a locally valid saved key exists without sending or exposing it.
            normalize_compatible_api_key(self._vault.load())
            ids = _CATALOG[self._provider]
            return {"models": [{"slug": item, "displayName": item} for item in ids], "verified": False}
        result = self._request("models")
        field = "models" if self._provider == "grok" else "data"
        entries = result.get(field)
        if not isinstance(entries, list):
            raise ChatGptConnectionError(f"{self._label} API returned an invalid model list.")
        ids = set()
        for item in entries:
            if not isinstance(item, dict):
                continue
            if self._provider == "mistral":
                capabilities = item.get("capabilities")
                if (not isinstance(capabilities, dict) or capabilities.get("completion_chat") is not True
                        or item.get("owned_by") != "mistralai" or item.get("archived") is True
                        or item.get("internal") is True):
                    continue
            else:
                input_modalities = item.get("input_modalities")
                output_modalities = item.get("output_modalities")
                if (not isinstance(input_modalities, list) or "text" not in input_modalities
                        or not isinstance(output_modalities, list) or "text" not in output_modalities):
                    continue
            aliases = item.get("aliases", [])
            for slug in [item.get("id"), *(aliases if isinstance(aliases, list) else [])]:
                if self._is_text_model(slug):
                    ids.add(slug)
        return {"models": [{"slug": item, "displayName": item} for item in sorted(ids)[:100]], "verified": True}

    def _request(self, operation, payload=None):
        # Only named operations mapped to fixed provider-owned paths.
        if operation == "models" and self._provider in _DISCOVERY and payload is None:
            url = _BASE[self._provider] + _DISCOVERY[self._provider]
        elif operation == "chat" and isinstance(payload, dict):
            url = _BASE[self._provider] + "/chat/completions"
        else:
            raise ChatGptConnectionError("Invalid direct cloud API operation.")
        key = normalize_compatible_api_key(self._vault.load())
        request = Request(url, method="GET" if payload is None else "POST",
                          headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
                          data=None if payload is None else json.dumps(payload).encode("utf-8"))
        try:
            with build_opener(ProxyHandler({}), _NoRedirect()).open(request, timeout=60 if operation == "models" else 180) as response:
                raw = response.read(_MAX_RESPONSE + 1)
            if len(raw) > _MAX_RESPONSE:
                raise ValueError("Too large")
            data = json.loads(raw)
            if not isinstance(data, dict):
                raise ValueError("Malformed response")
            # Some providers return an error envelope even with HTTP 200.
            if data.get("error"):
                raise ChatGptConnectionError(f"{self._label} API rejected the request. Check the key, model or account limits.")
            base_resp = data.get("base_resp")
            if self._provider == "minimax" and isinstance(base_resp, dict) and base_resp.get("status_code") != 0:
                raise ChatGptConnectionError("MiniMax API rejected the request. Check the key, model or account limits.")
            return data
        except HTTPError as error:
            status = error.code
            error.close()
            if status in {401, 403}:
                raise ChatGptConnectionError(f"{self._label} API rejected this key or its project permissions.") from None
            if status == 404 and operation == "chat":
                raise ChatGptModelUnavailable(f"The selected {self._label} API model is unavailable for this account.") from None
            if status in {402, 429}:
                raise ChatGptConnectionError(f"{self._label} API account or usage limit reached. Check the account's usage or billing.") from None
            if status in {400, 422}:
                raise ChatGptConnectionError(f"{self._label} API did not accept the request or selected model.") from None
            raise ChatGptConnectionError(f"{self._label} API is temporarily unavailable.") from None
        except (URLError, OSError):
            raise ChatGptConnectionError(f"Could not reach {self._label} API.") from None
        except (ValueError, UnicodeError):
            raise ChatGptConnectionError(f"{self._label} API returned an invalid response.") from None

    def _send_response(self, prompt, model=None, developer_instruction=None, max_output_tokens=None):
        if not self._is_text_model(model):
            raise ChatGptModelUnavailable(f"Select an available {self._label} API text model.")
        limit = 2000 if max_output_tokens is None else max_output_tokens
        if type(limit) is not int or not 1 <= limit <= 3500:
            raise ChatGptConnectionError(f"Invalid {self._label} API answer limit.")
        if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 120000:
            raise ChatGptConnectionError(f"Invalid {self._label} API prompt.")
        messages = [{"role": "system", "content": developer_instruction}] if developer_instruction else []
        messages.append({"role": "user", "content": prompt})
        cap = "max_completion_tokens" if self._provider == "grok" else "max_tokens"
        # Always-thinking models may spend their shared output budget on reasoning.
        # Reserve a bounded allowance so short study-tool requests can still finish
        # their visible answer. Do not retry a truncated or billed request.
        reasoning_reserve = 4096 if (
            self._provider in {"kimi", "minimax", "glm"} or
            (self._provider == "mistral" and (model.startswith(("mistral-large-4", "magistral-")) or model == "mistral-large-latest"))
        ) else 0
        payload = {"model": model, "messages": messages, cap: limit + reasoning_reserve, "stream": False}
        # Only use provider- and model-documented reasoning options. Grok's
        # cap bounds visible output, not reasoning tokens. No tools enabled.
        if self._provider == "deepseek":
            payload["thinking"] = {"type": "disabled"}
        elif self._provider == "qwen":
            payload["enable_thinking"] = False
        elif self._provider == "grok" and model in {"grok-4.7", "grok-4.7-latest"}:
            payload["reasoning_effort"] = "low"
        elif self._provider == "kimi" and model.startswith("kimi-k3.1-pro"):
            payload["reasoning_effort"] = "low"
        elif self._provider == "minimax":
            payload["reasoning_effort"] = "low"
        elif self._provider == "mistral" and (model.startswith("mistral-large-4") or model == "mistral-large-latest"):
            payload["reasoning_effort"] = "low"
        result = self._request("chat", payload)
        choices = result.get("choices")
        if not isinstance(choices, list) or len(choices) != 1 or not isinstance(choices[0], dict):
            raise ChatGptConnectionError(f"{self._label} API did not return a complete answer.")
        choice = choices[0]
        if choice.get("finish_reason") == "length":
            raise ChatGptConnectionError(f"{self._label} API reached its answer limit. Try a shorter prompt or another model.")
        if choice.get("finish_reason") != "stop":
            raise ChatGptConnectionError(f"{self._label} API did not return a complete answer.")
        message = choice.get("message")
        if (not isinstance(message, dict) or message.get("role") != "assistant"
                or message.get("tool_calls") or message.get("function_call") or message.get("refusal")):
            raise ChatGptConnectionError(f"{self._label} API did not return answer text.")
        answer = message.get("content")
        # Mistral native chat returns typed thinking/text chunks; never expose thought blocks.
        if self._provider == "mistral" and isinstance(answer, list):
            chunks = []
            for part in answer:
                if isinstance(part, dict) and part.get("type") == "thinking":
                    continue
                if not isinstance(part, dict) or part.get("type") != "text" or not isinstance(part.get("text"), str):
                    raise ChatGptConnectionError("Mistral API returned a non-text answer.")
                chunks.append(part["text"])
            answer = "".join(chunks)
        if not isinstance(answer, str) or not answer.strip() or answer.lstrip().startswith("<think>"):
            raise ChatGptConnectionError(f"{self._label} API did not return answer text.")
        return {"answer": answer}
