"""Study turns using LM Studio's OpenAI-compatible loopback API."""
import json
import re

from local_model import EMBEDDING_MODEL, LocalModelError, LocalModelTimeout, embeddings, loaded_lm_studio_models, remaining_talk_timeout, request_runner, talk_deadline, talk_timeout_message
from studyapp_ollama import PLAN_TOOL, run_tool, study_messages, study_reply, study_request, web_ready


def models() -> dict:
    return {"models": loaded_lm_studio_models(), "webReady": web_ready()}


def embed(body: dict) -> dict:
    pinned = body.get("model")
    if pinned is not None and pinned != EMBEDDING_MODEL:
        raise LocalModelError("Re-select these files after changing the LM Studio embedding model.")
    try:
        result = embeddings(body)
    except LocalModelError:
        raise LocalModelError(f"Load {EMBEDDING_MODEL} in the LM Studio model server for PDF search.") from None
    return {"model": EMBEDDING_MODEL, **result}


def complete(model: str, messages: list[dict], *, agent: bool = False, deadline: float | None = None, max_tokens: int = 768) -> dict:
    payload = {"model": model, "messages": messages, "stream": False, "max_tokens": max_tokens}
    if agent:
        payload["tools"] = [PLAN_TOOL]
        payload["tool_choice"] = "auto"
    try:
        response = request_runner(1234, "/v1/chat/completions", payload, timeout=remaining_talk_timeout(deadline))
    except LocalModelTimeout:
        raise LocalModelError(talk_timeout_message("LM Studio")) from None
    except LocalModelError:
        if agent:
            raise LocalModelError("LM Studio could not run the study agent. Check the server and choose a tool-capable model.") from None
        raise
    choices = response.get("choices")
    choice = choices[0] if isinstance(choices, list) and choices else None
    message = choice.get("message") if isinstance(choice, dict) else None
    if not isinstance(message, dict):
        raise LocalModelError("LM Studio did not return a usable reply.")
    return message


def execute_tools(calls: object) -> tuple[list[dict], list[dict]]:
    if not isinstance(calls, list) or not 1 <= len(calls) <= 2:
        raise LocalModelError("The study agent reached its tool limit.")
    normalized, results, seen = [], [], set()
    for call in calls:
        function = call.get("function") if isinstance(call, dict) else None
        call_id = call.get("id") if isinstance(call, dict) else None
        if (not isinstance(function, dict) or call.get("type") != "function" or not isinstance(call_id, str)
                or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", call_id) or call_id in seen):
            raise LocalModelError("LM Studio returned an invalid study tool request.")
        name, raw = function.get("name"), function.get("arguments")
        try:
            args = json.loads(raw) if isinstance(raw, str) and len(raw) <= 512 else None
        except ValueError:
            args = None
        if not isinstance(args, dict):
            raise LocalModelError("LM Studio returned invalid study tool arguments.")
        result = run_tool(name, args)
        seen.add(call_id)
        normalized.append({"id": call_id, "type": "function", "function": {"name": name, "arguments": json.dumps(args)}})
        results.append({"role": "tool", "tool_call_id": call_id, "content": json.dumps(result)})
    return normalized, results


def ask(body: dict) -> dict:
    question, agent, selected, web_query, filenames = study_request(body)
    if body.get("conversationHistory") is not None:
        raise LocalModelError("Conversation context is only available for ordinary chat.")
    model = body.get("model")
    if not isinstance(model, str) or model not in loaded_lm_studio_models():
        raise LocalModelError("Select a loaded conversation model in LM Studio.")
    messages, sources = study_messages(question, selected, web_query, filenames, body.get("webProvider", "ollama"))
    deadline = talk_deadline()
    answer = complete(model, messages, agent=agent, deadline=deadline, max_tokens=4096 if selected and not agent else 768)
    calls = answer.get("tool_calls")
    if calls:
        if not agent:
            raise LocalModelError("Study agent is turned off.")
        normalized, results = execute_tools(calls)
        follow_up = [*messages, {"role": "assistant", "content": answer.get("content") or "", "tool_calls": normalized}, *results]
        answer = complete(model, follow_up, deadline=deadline)
        if answer.get("tool_calls"):
            raise LocalModelError("The study agent reached its tool limit.")
    return study_reply(answer, sources, "LM Studio")
