"""Bounded local Talk Bar streaming. Never streams reasoning fields or raw runner errors."""
import http.client
import json
from queue import Empty, Full, Queue
import re
import socket
from threading import Event, Lock, Thread
from time import monotonic

from local_model import LocalModelError, TALK_INFERENCE_TIMEOUT, conversation_messages, loaded_lm_studio_models
import studyapp_ollama as ollama

IDLE_SECONDS = 180
MAX_LINE = 64_000
MAX_STREAM = 2_000_000
MAX_TEXT = 12_000
RUN_ID = re.compile(r"[a-f0-9]{32}\Z")
RUNS = {}
RUNS_LOCK = Lock()


class StreamCancelled(Exception):
    pass


class StreamFailure(LocalModelError):
    pass


class Run:
    def __init__(self):
        self.events = Queue(maxsize=64)
        self.cancelled = Event()
        self.lock = Lock()
        self.sock = None
        self.last_activity = None
        self.started = None
        self.stage = "validation"

    def check(self):
        if self.cancelled.is_set():
            raise StreamCancelled()

    def emit(self, event):
        while not self.cancelled.is_set():
            try:
                self.events.put(event, timeout=0.25)
                return
            except Full:
                continue
        raise StreamCancelled()

    def attach(self, sock):
        with self.lock:
            self.sock = sock
            if self.cancelled.is_set():
                self._shutdown()
                raise StreamCancelled()

    def _shutdown(self):
        if self.sock:
            try:
                self.sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    def cancel(self):
        self.cancelled.set()
        with self.lock:
            self._shutdown()

    def detach(self):
        with self.lock:
            self.sock = None


def register(run_id):
    if not isinstance(run_id, str) or not RUN_ID.fullmatch(run_id):
        raise LocalModelError("Invalid local Talk Bar run.")
    with RUNS_LOCK:
        if run_id in RUNS or len(RUNS) >= 2:
            raise LocalModelError("A local Talk Bar response is already active. Try again.")
        run = Run()
        RUNS[run_id] = run
        return run


def cancel(run_id):
    with RUNS_LOCK:
        run = RUNS.get(run_id)
    if run:
        run.cancel()


def remove(run_id, run):
    with RUNS_LOCK:
        if RUNS.get(run_id) is run:
            del RUNS[run_id]


class VisibleText:
    """Hold delimiter prefixes across chunks and discard inline reasoning."""
    TAGS = ("think", "thinking", "analysis")
    TAG = re.compile(r"<(/?)(think|thinking|analysis)(?:\s[^<>]*)?>", re.I)

    def __init__(self):
        self.pending = ""
        self.hidden = []

    def feed(self, piece):
        self.pending += piece
        out = []
        while self.pending:
            start = self.pending.find("<")
            if start < 0:
                if not self.hidden:
                    out.append(self.pending)
                self.pending = ""
                break
            if not self.hidden:
                out.append(self.pending[:start])
            self.pending = self.pending[start:]
            match = self.TAG.match(self.pending)
            if match:
                slash, name = match.groups()
                name = name.lower()
                self.pending = self.pending[match.end():]
                if not slash:
                    self.hidden.append(name)
                elif self.hidden and self.hidden[-1] == name:
                    self.hidden.pop()
                # Suppress unmatched reasoning delimiters as well.
                continue
            prefix = self.pending.lower()
            candidates = [f"<{slash}{tag}" for slash in ("", "/") for tag in self.TAGS]
            if any(base.startswith(prefix) or
                   (prefix.startswith(base) and prefix[len(base):][:1].isspace() and ">" not in prefix)
                   for base in candidates):
                if len(self.pending) > MAX_LINE:
                    raise StreamFailure("The local model returned an oversized reasoning marker.")
                break
            if not self.hidden:
                out.append("<")
            self.pending = self.pending[1:]
        return "".join(out)

    def finish(self):
        if self.hidden or self.pending:
            raise StreamFailure("The local model returned incomplete reasoning or answer text.")


def stream_reply(run, runner, port, path, payload):
    """Read strict bounded NDJSON or SSE. EOF alone is never success."""
    run.check()
    run.stage = "inference"
    run.started = run.last_activity = monotonic()
    provider = "Ollama" if runner == "ollama" else "LM Studio"
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=IDLE_SECONDS)
    response = None
    content = ""
    visible = VisibleText()
    total = 0
    completed = False
    lm_finished = False
    try:
        # Keep the actual socket separate from HTTPConnection.sock, which
        # can become None after headers indicate Connection: close.
        connection.connect()
        run.attach(connection.sock)
        connection.request("POST", path, json.dumps(payload), {"Content-Type": "application/json"})
        response = connection.getresponse()
        run.check()
        if response.status != 200:
            raise StreamFailure(f"{provider} rejected the streaming request (HTTP {response.status}). Check the selected model and try again.")
        while True:
            run.check()
            raw = response.readline(MAX_LINE + 1)
            if not raw:
                break
            total += len(raw)
            if len(raw) > MAX_LINE or total > MAX_STREAM:
                raise StreamFailure("The local model returned too much streaming data.")
            run.last_activity = monotonic()
            line = raw.decode("utf-8").strip()
            if not line:
                continue
            if runner == "lm-studio":
                if line.startswith(":"):
                    continue
                if not line.startswith("data:"):
                    raise StreamFailure("LM Studio returned an invalid streaming event.")
                line = line[5:].strip()
                if line == "[DONE]":
                    completed = lm_finished
                    break
            value = json.loads(line)
            if not isinstance(value, dict) or value.get("error"):
                raise StreamFailure("The local model could not finish the streaming response.")
            if runner == "ollama":
                message = value.get("message", {})
                if not isinstance(message, dict) or message.get("tool_calls"):
                    raise StreamFailure("Ollama returned an unsupported streaming event.")
                piece = message.get("content", "")
                done = value.get("done") is True
                if done and value.get("done_reason") not in (None, "stop"):
                    raise StreamFailure("Ollama did not complete its answer.")
            else:
                choices = value.get("choices")
                if not isinstance(choices, list):
                    raise StreamFailure("LM Studio returned invalid streaming choices.")
                if not choices and "usage" in value:
                    continue
                if len(choices) != 1 or not isinstance(choices[0], dict):
                    raise StreamFailure("LM Studio returned unsupported streaming choices.")
                choice = choices[0]
                delta = choice.get("delta", {})
                if not isinstance(delta, dict) or delta.get("tool_calls"):
                    raise StreamFailure("LM Studio returned an unsupported streaming event.")
                piece = delta.get("content") or ""
                finish = choice.get("finish_reason")
                if finish is not None:
                    if finish != "stop":
                        raise StreamFailure("LM Studio did not complete its answer.")
                    lm_finished = True
                done = False
            if not isinstance(piece, str):
                raise StreamFailure("The local model returned invalid answer text.")
            # Never forward message.thinking, delta.reasoning_content, raw
            # metadata/errors, or tagged reasoning within visible content.
            filtered = visible.feed(piece)
            if filtered:
                if len(content) + len(filtered) > MAX_TEXT:
                    raise StreamFailure("The local model answer exceeded the 12,000-character limit.")
                content += filtered
                run.emit({"type": "text", "text": filtered})
            if done:
                completed = True
                break
        if not completed:
            raise StreamFailure("The local model disconnected before completing its answer.")
        visible.finish()
        if not content.strip():
            raise StreamFailure("The local model returned no final answer.")
        return {"content": content}
    except TimeoutError:
        raise StreamFailure("The local model stopped responding. Try a faster model or a shorter question.") from None
    except (OSError, http.client.HTTPException):
        raise StreamFailure(f"{provider} connection was interrupted. Check that the local server is running and try again.") from None
    except (UnicodeError, ValueError, RecursionError):
        raise StreamFailure(f"{provider} returned invalid streaming data. Try another local model or restart the local server.") from None
    finally:
        if response is not None:
            response.close()
        connection.close()
        run.detach()


def prepare(run, runner, body):
    """Reuse the existing local study validation and explicit web/source rules."""
    question, agent, selected, web_query, filenames = ollama.study_request(body)
    if agent or body.get("task") is not None:
        raise LocalModelError("This streaming route is only for local Talk Bar questions.")
    history = conversation_messages(body.get("conversationHistory"))
    if history and (selected or web_query is not None or filenames is not None):
        raise LocalModelError("Conversation context is only available for ordinary chat.")
    model = body.get("model")
    run.stage = "model"
    if runner == "ollama":
        port = ollama.local_port()
        ollama.check_model(port, model, "completion")
    elif not isinstance(model, str) or model not in loaded_lm_studio_models():
        raise LocalModelError("Select a loaded conversation model in LM Studio.")
    run.check()
    run.stage = "web" if web_query is not None else "sources"
    messages, sources = ollama.study_messages(question, selected, web_query, filenames, body.get("webProvider", "ollama"))
    run.check()
    messages = [*history, *messages]
    run.stage = "model"
    if runner == "ollama":
        if not ollama.local_only(port):
            raise LocalModelError("Ollama is no longer running in local-only mode.")
        payload = {"model": model, "messages": messages, "stream": True}
        answer = stream_reply(run, runner, port, "/api/chat", payload)
    else:
        direct = not selected and web_query is None and filenames is None
        payload = {"model": model, "messages": messages, "stream": True, "max_tokens": 512 if direct else 768}
        answer = stream_reply(run, runner, 1234, "/v1/chat/completions", payload)
    run.stage = "finalize"
    return ollama.study_reply(answer, sources, "Ollama" if runner == "ollama" else "LM Studio")


def work(run_id, run, runner, body):
    try:
        result = prepare(run, runner, body)
        run.emit({"type": "complete", **result})
    except StreamCancelled:
        pass
    except LocalModelError as error:
        # All local validation and stream errors use controlled messages.
        try:
            run.emit({"type": "error", "message": str(error)})
        except StreamCancelled:
            pass
    except Exception:
        # Distinguish the failed stage without exposing exception contents,
        # prompts, local paths, API keys, or upstream response bodies.
        provider = "Ollama" if runner == "ollama" else "LM Studio"
        messages = {
            "validation": "Could not prepare the question. Retry with a short question.",
            "model": f"Could not prepare {provider}. Refresh models and select an available local model.",
            "web": "Could not prepare the web search results. Check Web search in Connections and try again.",
            "sources": "Could not prepare the study sources. Reselect the material and try again.",
            "inference": f"Could not complete the {provider} response. Check the local server or try a smaller model.",
            "finalize": "Could not finish the local answer. Try the question again.",
        }
        try:
            run.emit({"type": "error", "message": messages.get(run.stage, "Could not complete the local request. Try again.")})
        except StreamCancelled:
            pass
    finally:
        remove(run_id, run)


def serve(handler, run_id, runner, body):
    run = register(run_id)
    worker = None
    try:
        handler.close_connection = True
        handler.connection.settimeout(10)
        handler.send_response(200)
        handler.send_header("Content-Type", "application/x-ndjson; charset=utf-8")
        handler.send_header("Cache-Control", "no-store")
        handler.send_header("X-Content-Type-Options", "nosniff")
        handler.send_header("Connection", "close")
        handler.end_headers()

        def send(event):
            handler.wfile.write(json.dumps(event, ensure_ascii=False).encode("utf-8") + b"\n")
            handler.wfile.flush()

        send({"type": "start"})
        worker = Thread(target=work, args=(run_id, run, runner, body), daemon=True)
        worker.start()
        while not run.cancelled.is_set():
            current = monotonic()
            if run.started is not None and current - run.started >= TALK_INFERENCE_TIMEOUT:
                run.cancel()
                send({"type": "error", "message": "The local model did not finish in 15 minutes. Try a faster model or a shorter question."})
                break
            if run.last_activity is not None and current - run.last_activity >= IDLE_SECONDS:
                run.cancel()
                send({"type": "error", "message": "The local model stopped responding. Try a faster model or a shorter question."})
                break
            try:
                event = run.events.get(timeout=1)
            except Empty:
                send({"type": "heartbeat"})
                continue
            send(event)
            if event["type"] in ("complete", "error"):
                break
    except (ConnectionAbortedError, BrokenPipeError, ConnectionResetError, TimeoutError):
        pass
    finally:
        run.cancel()
        if worker is None:
            remove(run_id, run)
