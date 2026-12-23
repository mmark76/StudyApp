"""Bounded no-proxy transport to the installed loopback model runners."""
from __future__ import annotations

import http.client
import json
import math
from time import monotonic

EMBEDDING_MODEL = "text-embedding-nomic-embed-text-v1.5"
MAX_RESPONSE_BYTES = 2_000_000


class LocalModelError(Exception):
    pass


class LocalModelTimeout(LocalModelError):
    pass

MAX_CONVERSATION_TURNS = 4
MAX_CONVERSATION_CHARACTERS = 6_000


def conversation_messages(history: object) -> list[dict[str, str]]:
    """Validate bounded ordinary question/answer pairs and assign trusted roles."""
    if history is None:
        return []
    if not isinstance(history, list) or not 1 <= len(history) <= MAX_CONVERSATION_TURNS:
        raise LocalModelError("The conversation context is invalid or too long.")
    messages = []
    total = 0
    for turn in history:
        if (not isinstance(turn, dict) or set(turn) != {"question", "answer"}
                or any(not isinstance(value, str) or not value.strip() for value in turn.values())):
            raise LocalModelError("The conversation context is invalid or too long.")
        total += len(turn["question"]) + len(turn["answer"])
        if total > MAX_CONVERSATION_CHARACTERS:
            raise LocalModelError("The conversation context is invalid or too long.")
        messages.extend([{"role": "user", "content": turn["question"]},
                         {"role": "assistant", "content": turn["answer"]}])
    return messages


TALK_INFERENCE_TIMEOUT = 900


def talk_deadline() -> float:
    return monotonic() + TALK_INFERENCE_TIMEOUT


def remaining_talk_timeout(deadline: float | None = None) -> float:
    remaining = TALK_INFERENCE_TIMEOUT if deadline is None else deadline - monotonic()
    if remaining <= 0:
        raise LocalModelTimeout("The local Talk Bar inference time limit was reached.")
    return remaining


def talk_timeout_message(provider: str) -> str:
    return f"{provider} did not finish in 15 minutes. Try a faster local model or a shorter question."


def request_runner(port: int, path: str, body: dict | None = None, *, timeout: int = 20) -> dict:
    # HTTPConnection does not use environment proxies or follow redirects.
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        if body is None:
            connection.request("GET", path)
        else:
            connection.request("POST", path, json.dumps(body), {"Content-Type": "application/json"})
        response = connection.getresponse()
        if response.status != 200:
            raise LocalModelError("The local runner rejected this request.")
        data = response.read(MAX_RESPONSE_BYTES + 1)
        value = json.loads(data) if len(data) <= MAX_RESPONSE_BYTES else None
        if not isinstance(value, dict):
            raise LocalModelError("The local runner returned an invalid response.")
        return value
    except TimeoutError:
        raise LocalModelTimeout("The local model took too long to respond.") from None
    except (OSError, ValueError, http.client.HTTPException):
        raise LocalModelError("The local runner did not respond with usable data.") from None
    finally:
        connection.close()


def embeddings(body: dict) -> dict:
    inputs = body.get("input")
    if (
        not isinstance(inputs, list) or not 1 <= len(inputs) <= 16
        or any(not isinstance(item, str) or not item.strip() or len(item) > 1_000 for item in inputs)
    ):
        raise LocalModelError("Select a valid batch of local excerpts.")
    result = request_runner(1234, "/v1/embeddings", {"model": EMBEDDING_MODEL, "input": inputs})
    rows = result.get("data")
    if not isinstance(rows, list) or len(rows) != len(inputs):
        raise LocalModelError("LM Studio returned invalid embeddings.")
    vectors = {}
    for row in rows:
        index = row.get("index") if isinstance(row, dict) else None
        vector = row.get("embedding") if isinstance(row, dict) else None
        if (
            type(index) is not int or index in vectors or not 0 <= index < len(inputs)
            or not isinstance(vector, list) or len(vector) != 768
            or any(type(value) not in (int, float) or not -1e6 <= value <= 1e6 or not math.isfinite(value) for value in vector)
        ):
            raise LocalModelError("LM Studio returned invalid embeddings.")
        vectors[index] = vector
    return {"vectors": [vectors[index] for index in range(len(inputs))]}


def loaded_lm_studio_models() -> list[str]:
    result = request_runner(1234, "/api/v1/models")
    models = result.get("models")
    if not isinstance(models, list):
        raise LocalModelError("LM Studio model status could not be verified.")
    identifiers = set()
    for model in models:
        if not isinstance(model, dict) or model.get("type") != "llm":
            continue
        instances = model.get("loaded_instances")
        if isinstance(instances, list):
            for instance in instances:
                value = instance.get("id") if isinstance(instance, dict) else None
                if isinstance(value, str) and 0 < len(value) <= 200:
                    identifiers.add(value)
    return sorted(identifiers)


def lm_studio_reply(body: dict) -> dict:
    model = body.get("model")
    message = body.get("message")
    if not isinstance(model, str) or not isinstance(message, str) or not message.strip() or len(message) > 4_000:
        raise LocalModelError("Select a model and enter a valid question.")
    history = conversation_messages(body.get("conversationHistory"))
    if model not in loaded_lm_studio_models():
        raise LocalModelError("This model is no longer loaded in LM Studio.")
    try:
        result = request_runner(1234, "/v1/chat/completions", {
            "model": model,
            "messages": [*history, {"role": "user", "content": message}],
            "max_tokens": 512,
            "stream": False,
        }, timeout=TALK_INFERENCE_TIMEOUT)
    except LocalModelTimeout:
        raise LocalModelError(talk_timeout_message("LM Studio")) from None
    choices = result.get("choices")
    first = choices[0] if isinstance(choices, list) and choices else None
    response = first.get("message") if isinstance(first, dict) else None
    content = response.get("content") if isinstance(response, dict) else None
    if not isinstance(content, str) or not content.strip():
        raise LocalModelError("LM Studio did not return a text response.")
    return {"answer": content[:12_000]}
