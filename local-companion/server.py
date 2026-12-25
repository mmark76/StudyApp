"""Serve the built StudyApp Local UI and its explicit ChatGPT-plan companion API."""
from __future__ import annotations

import errno
import json
import mimetypes
import os
import secrets
import sys
import time
import socket
from socketserver import TCPServer
import subprocess
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock, Thread
from urllib.parse import parse_qs, unquote, urlparse

import local_update
import legacy_cleanup
import chat_history
import study_outputs
import study_imports
import writer_plugin
from desktop_platform import desktop_name, profile_data_root
import studyapp_lm_study
import studyapp_ollama
import local_stream
import managed_ollama
from local_model import LocalModelError, embeddings, lm_studio_reply
from openai_direct import OpenAiDirect
from claude_direct import ClaudeDirect
from gemini_direct import GeminiDirect
from compatible_cloud_direct import CompatibleCloudDirect
from runpod_direct import RunPodDirect
from credential_vault import CredentialVault, CredentialVaultError
from browser_session import BrowserSession, valid_tab_id
from openai_connection import ChatGptConnectionError, ChatGptConnectionSetupRequired, ChatGptModelUnavailable, ChatGptProviderFailure, ChatGptPlanConnection

HOST = "127.0.0.1"
PORT = 8767
ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
UPDATE_LOCK = Lock()
CLEANUP_REVIEW = None
WRITER_INSTALLER = writer_plugin.Installer()
UPDATE_HOME = os.environ.get("STUDYAPP_MANAGED_HOME")
UPDATE_EXIT = 0
CALLBACK_PATH = "/auth/callback"
CALLBACK_URL = f"http://{HOST}:{PORT}{CALLBACK_PATH}"
DATA_ROOT = profile_data_root() / "chatgpt-plan"
CONNECTION = ChatGptPlanConnection(CredentialVault(), DATA_ROOT)
OPENAI_API = OpenAiDirect()
CLAUDE_API = ClaudeDirect()
GEMINI_API = GeminiDirect()
# Fixed allowlist. Each adapter owns its own protected current-user key and endpoint.
DIRECT_APIS = {
    "openai-api": (OPENAI_API, "OpenAI API"),
    "claude-api": (CLAUDE_API, "Claude API"),
    "gemini-api": (GEMINI_API, "Gemini API"),
    "runpod-api": (RunPodDirect(), "RunPod API"),
    **{f"{provider}-api": (CompatibleCloudDirect(provider), label)
       for provider, label in (
           ("grok", "Grok API"), ("deepseek", "DeepSeek API"), ("qwen", "Qwen API"),
           ("kimi", "Kimi API"), ("mistral", "Mistral API"),
           ("minimax", "MiniMax API"), ("glm", "GLM API")
       )},
}
DIRECT_API_PREFIXES = tuple(f"/api/{provider}/" for provider in DIRECT_APIS)
CHAT_HISTORY = chat_history.ChatHistory(DATA_ROOT.parent)
STUDY_OUTPUTS = study_outputs.StudyOutputs()
OLLAMA_RUNNER = managed_ollama.Runner(studyapp_ollama.local_only)


def windows_features_supported() -> bool:
    return os.name == "nt"


class WriterLaunchError(ChatGptConnectionError):
    def __init__(self, message, code="writer_folder_invalid"):
        super().__init__(message)
        self.code = code


def writer_folder(folder_text):
    if not isinstance(folder_text, str) or not folder_text.strip() or len(folder_text) > 4096 or "\x00" in folder_text or folder_text.strip().startswith(("\\", "//")):
        raise WriterLaunchError("Choose a local Writer application folder.")
    try:
        folder = Path(folder_text.strip()).expanduser()
        if not folder.is_absolute():
            raise WriterLaunchError("The Writer folder must be an absolute path.")
        # Do not silently follow a linked Writer directory, app folder or scripts.
        for path, directory in ((folder, True), (folder / "app", True),
                                (folder / "Start Local Writer.bat", False),
                                (folder / "app" / "server.py", False),
                                (folder / "app" / "nlg_writer.py", False)):
            chat_history.safe_entry(path, directory)
        folder = folder.resolve(strict=True)
        script = folder / "app" / "server.py"
        if str(folder).startswith(("\\", "//")):
            raise WriterLaunchError("The Writer folder must be local.")
    except (OSError, RuntimeError, ValueError, chat_history.HistoryError) as error:
        raise WriterLaunchError("The selected folder does not contain a complete local Writer installation.") from error
    return folder, script


def default_writer_folder():
    # Alpha.8 setup creates this precise child of the Windows Documents Known
    # Folder by default. It leaves no registry receipt. No disk scan or launch.
    if not writer_plugin.windows_supported():
        return None
    try:
        return str(writer_folder(str(chat_history.documents_folder() / "Writer-Translator"))[0])
    except (WriterLaunchError, OSError, chat_history.HistoryError):
        return None


class StudyAppLocalServer(ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"

    def server_bind(self) -> None:
        if os.name == "nt":
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        # HTTPServer.server_bind resolves a hostname via reverse DNS before
        # listen(). Our fixed loopback interface needs no resolver at all.
        TCPServer.server_bind(self)
        self.server_name = self.server_address[0]
        self.server_port = self.server_address[1]


class Handler(BaseHTTPRequestHandler):
    server_version = "StudyAppLocal"
    sys_version = ""

    def log_message(self, _format: str, *_args: object) -> None:
        """Do not write callback parameters or submitted questions to a log."""

    def _json(self, body: dict, status: HTTPStatus = HTTPStatus.OK) -> None:
        encoded = json.dumps(body, separators=(",", ":")).encode("utf-8")
        try:
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(encoded)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.end_headers()
            self.wfile.write(encoded)
        except (ConnectionAbortedError, BrokenPipeError, ConnectionResetError):
            # The local browser can cancel or close while a model is working.
            # Only suppress peer disconnects while writing this response.
            self.close_connection = True


    def _html(self, body: str, status: HTTPStatus) -> None:
        encoded = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(encoded)

    @staticmethod
    def _is_local_origin(value: str | None) -> bool:
        return value in {f"http://{HOST}:{PORT}", f"http://localhost:{PORT}"}

    def _host_valid(self) -> bool:
        return self.headers.get("Host") in {f"{HOST}:{PORT}", f"localhost:{PORT}"}

    def _require_local_request(self) -> bool:
        if not self._host_valid() or not self._is_local_origin(self.headers.get("Origin")):
            self._json({"error": "This operation is available only from StudyApp Local."}, HTTPStatus.FORBIDDEN)
            return False
        return True

    def _read_json(self, max_size: int = 20_000) -> dict:
        try:
            size = int(self.headers.get("Content-Length") or "")
        except ValueError as error:
            raise ChatGptConnectionError("The local request is invalid.") from error
        if not 0 < size <= max_size:
            raise ChatGptConnectionError("The local request is invalid.")
        try:
            body = json.loads(self.rfile.read(size).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            raise ChatGptConnectionError("The local request is invalid.") from error
        if not isinstance(body, dict):
            raise ChatGptConnectionError("The local request is invalid.")
        return body

    def _connection_error(self, error: Exception) -> None:
        body = {"error": str(error), "setupRequired": isinstance(error, ChatGptConnectionSetupRequired)}
        if isinstance(error, WriterLaunchError):
            body["code"] = error.code
        elif isinstance(error, ChatGptModelUnavailable):
            body["code"] = "model_unavailable"
        elif isinstance(error, ChatGptProviderFailure):
            body["code"] = error.diagnostic_code
            if error.parameter is not None:
                body["parameter"] = error.parameter
        self._json(body, HTTPStatus.BAD_REQUEST)

    def do_GET(self) -> None:  # noqa: N802
        if not self._host_valid():
            self._json({"error": "Invalid local host."}, HTTPStatus.FORBIDDEN)
            return
        parsed = urlparse(self.path)
        if parsed.path == "/api/local-update/version":
            try:
                if os.name == "nt":
                    self._json({"tag": local_update.read_tag(ROOT), "canInstall": bool(UPDATE_HOME)})
                else:
                    fields = dict(line.split("=", 1) for line in (ROOT / "RELEASE.txt").read_text(encoding="utf-8").splitlines() if "=" in line)
                    expected = {"linux": "StudyApp Local Linux", "macos": "StudyApp Local macOS"}.get(desktop_name())
                    tag = "v" + fields.get("version", "")
                    if not expected or fields.get("product") != expected:
                        raise local_update.UpdateError("Not a recognized desktop package")
                    local_update.version_tuple(tag)
                    self._json({"tag": tag, "canInstall": False})
            except (OSError, local_update.UpdateError):
                self._json({"canInstall": False})
            return
        if parsed.path == "/api/chatgpt-plan/connection":
            if os.name == "nt":
                self._json(CONNECTION.status())
            else:
                self._json({"connected": False, "connectionState": "disconnected", "planUsageAuthorized": False, "scope": "current-desktop-user", "desktopPlatform": desktop_name(), "chatGptSupported": False})
            return
        if parsed.path == "/api/chatgpt-plan/models":
            if os.name != "nt":
                self._json({"error": "ChatGPT sign-in is not available on this desktop package."}, HTTPStatus.FORBIDDEN)
                return
            try:
                self._json(CONNECTION.list_models())
            except ChatGptConnectionError as error:
                self._connection_error(error)
            return
        if parsed.path == CALLBACK_PATH:
            if os.name != "nt":
                self._html("<!doctype html><title>Unavailable</title><p>ChatGPT sign-in is unavailable on this desktop package.</p>", HTTPStatus.FORBIDDEN)
                return
            print("ChatGPT approval callback received.")
            query = {key: value[-1] for key, value in parse_qs(parsed.query, keep_blank_values=True).items() if value}
            try:
                CONNECTION.complete(query)
            except (ChatGptConnectionError, OSError):
                print("ChatGPT approval callback was not completed.")
                self._html("<!doctype html><title>Connection not completed</title><main><h1>ChatGPT connection not completed</h1><p>Return to StudyApp Local to see the connection status / Επίστρεψε στο StudyApp Local για να δεις την κατάσταση της σύνδεσης.</p></main>", HTTPStatus.BAD_REQUEST)
                return
            print("ChatGPT connection completed.")
            self._html("<!doctype html><title>Connected</title><main><h1>ChatGPT is connected</h1><p>You may close this tab and return to StudyApp Local.</p></main>", HTTPStatus.OK)
            return
        self._static(parsed.path)

    def do_POST(self) -> None:  # noqa: N802
        if not self._require_local_request():
            return
        path = urlparse(self.path).path
        if not windows_features_supported() and (path.startswith("/api/chatgpt-plan/") or path.startswith("/api/writer/")):
            self._json({"error": "This feature is not available on this desktop package."}, HTTPStatus.FORBIDDEN)
            return
        try:
            if path in {"/api/study-import/" + action for action in ("connect", "files", "download", "calendar", "cloud", "capability", "resume", "forget")}:
                if (self.headers.get("Origin") != f"http://{self.headers.get('Host')}"
                        or self.headers.get("Sec-Fetch-Site") != "same-origin"
                        or self.headers.get_content_type() != "application/json"):
                    self._json({"error": "A same-origin JSON request is required."}, HTTPStatus.FORBIDDEN)
                    return
                try:
                    self._json(study_imports.handle(path.rsplit("/", 1)[-1], self._read_json(40_000)))
                except study_imports.ImportErrorSafe as error:
                    self._json({"error": str(error)}, HTTPStatus.BAD_REQUEST)
                except (TypeError, ValueError, UnicodeError, OSError):
                    self._json({"error": "The import could not be completed."}, HTTPStatus.BAD_REQUEST)
                return
            if path in {"/api/study-output/capability", "/api/study-output/prepare", "/api/study-output/write"}:
                if (self.headers.get("Origin") != f"http://{self.headers.get('Host')}"
                        or self.headers.get("Sec-Fetch-Site") != "same-origin"
                        or self.headers.get_content_type() != "application/json"):
                    self._json({"error": "A same-origin JSON request is required."}, HTTPStatus.FORBIDDEN)
                    return
                if path.endswith("/capability"):
                    if self._read_json(256):
                        self._json({"error": "Invalid study output capability request."}, HTTPStatus.BAD_REQUEST)
                    else:
                        self._json({"supported": windows_features_supported()})
                    return
                if not windows_features_supported():
                    self._json({"error": "Study output file copies are available on Windows only."}, HTTPStatus.FORBIDDEN)
                    return
                try:
                    body = self._read_json(256 if path.endswith("/prepare") else 4 * 1024 * 1024)
                    self._json(STUDY_OUTPUTS.prepare(body) if path.endswith("/prepare") else STUDY_OUTPUTS.write(body))
                except (study_outputs.OutputError, chat_history.HistoryError, OSError, RuntimeError, ValueError):
                    self._json({"error": "Study output folder or file could not be saved."}, HTTPStatus.BAD_REQUEST)
                return
            if path in {"/api/local-model/ollama/stream", "/api/local-model/lm-studio/stream", "/api/local-model/stream/cancel"}:
                if (self.headers.get("Origin") != f"http://{self.headers.get('Host')}"
                        or self.headers.get_content_type() != "application/json"):
                    self._json({"error": "A same-origin JSON request is required."}, HTTPStatus.FORBIDDEN)
                    return
                body = self._read_json(120_000)
                run_id = body.pop("runId", None)
                if not isinstance(run_id, str) or not local_stream.RUN_ID.fullmatch(run_id):
                    raise LocalModelError("Invalid local Talk Bar run.")
                if path.endswith("/cancel"):
                    if body:
                        raise LocalModelError("Invalid local Talk Bar cancellation.")
                    local_stream.cancel(run_id)
                    self._json({"ok": True})
                else:
                    local_stream.serve(self, run_id, path.split("/")[3], body)
                return
            if path == "/api/local-start/configure":
                if (os.name != "nt" or self.headers.get("Origin") != f"http://{self.headers.get('Host')}"
                        or self.headers.get("Sec-Fetch-Site") != "same-origin"
                        or self.headers.get_content_type() != "application/json"):
                    self._json({"error": "Windows Start setup requires StudyApp Local."}, HTTPStatus.FORBIDDEN)
                    return
                body = self._read_json(256)
                if body != {"confirmed": True} or body["confirmed"] is not True:
                    self._json({"error": "Confirm opening the Start configuration."}, HTTPStatus.BAD_REQUEST)
                    return
                script = ROOT / "local-companion/start_launcher.py"
                if not script.is_file():
                    self._json({"error": "Start configuration is unavailable. Use the verified Windows package."}, HTTPStatus.SERVICE_UNAVAILABLE)
                    return
                try:
                    python = Path(sys.executable)
                    pythonw = python.with_name("pythonw.exe")
                    subprocess.Popen([str(pythonw if pythonw.is_file() else python), str(script), "--configure"], cwd=ROOT)
                except OSError:
                    self._json({"error": "Could not open Start configuration. Run Configure StudyApp Start.bat."}, HTTPStatus.SERVICE_UNAVAILABLE)
                    return
                self._json({"requested": True})
                return
            if path.startswith(DIRECT_API_PREFIXES):
                if (self.headers.get("Origin") != f"http://{self.headers.get('Host')}"
                        or self.headers.get("Sec-Fetch-Site") != "same-origin"
                        or self.headers.get_content_type() != "application/json"):
                    self._json({"error": "A same-origin JSON request is required."}, HTTPStatus.FORBIDDEN)
                    return
                provider = path.split("/")[2]
                action = path.removeprefix(f"/api/{provider}/")
                adapter, label = DIRECT_APIS[provider]
                if not windows_features_supported():
                    # Never touch Windows-only credential stores or make a cloud call
                    # from a portable desktop package. Status is local and fail-closed.
                    if action == "status":
                        if self._read_json(256) != {}:
                            self._json({"error": "Invalid provider status request."}, HTTPStatus.BAD_REQUEST)
                        else:
                            self._json({"configured": False})
                    else:
                        self._json({"error": f"{label} is not available on this desktop package."}, HTTPStatus.FORBIDDEN)
                    return
                try:
                    self._json(adapter.handle(action, self._read_json(40_000)))
                except CredentialVaultError:
                    self._json({"error": f"The {label} key is missing, invalid, or unavailable on this Windows account."},
                               HTTPStatus.BAD_REQUEST)
                return
            if path in {"/api/local-model/ollama/pull/start", "/api/local-model/ollama/pull/status", "/api/local-model/ollama/pull/cancel"}:
                if (os.name != "nt" or self.headers.get("Origin") != f"http://{self.headers.get('Host')}"
                        or self.headers.get("Sec-Fetch-Site") != "same-origin"
                        or self.headers.get_content_type() != "application/json"):
                    self._json({"error": "Model downloads require same-origin Windows StudyApp Local."}, HTTPStatus.FORBIDDEN)
                    return
                body = self._read_json(512)
                if path.endswith("/status") and body == {}:
                    self._json(OLLAMA_RUNNER.pull_status())
                elif path.endswith("/start") and set(body) == {"model", "confirmed"} and body["confirmed"] is True:
                    self._json(OLLAMA_RUNNER.pull_start(body["model"]))
                elif path.endswith("/cancel") and set(body) == {"runId"} and isinstance(body["runId"], str):
                    self._json(OLLAMA_RUNNER.pull_cancel(body["runId"]))
                else:
                    self._json({"error": "Invalid model download action."}, HTTPStatus.BAD_REQUEST)
                return
            if path in {"/api/local-model/ollama/runner/status", "/api/local-model/ollama/runner/start", "/api/local-model/ollama/runner/stop"}:
                if (self.headers.get("Origin") != f"http://{self.headers.get('Host')}"
                        or self.headers.get_content_type() != "application/json"):
                    self._json({"error": "A same-origin JSON request is required."}, HTTPStatus.FORBIDDEN)
                    return
                body = self._read_json(256)
                action = path.rsplit("/", 1)[-1]
                if action == "stop" and set(body) == {"confirmStop", "runId"} and body["confirmStop"] is True:
                    result = OLLAMA_RUNNER.stop(body["runId"])
                elif not body and action == "status":
                    result = OLLAMA_RUNNER.status()
                elif not body and action == "start":
                    result = OLLAMA_RUNNER.start()
                else:
                    self._json({"error": "Invalid Ollama runner action."}, HTTPStatus.BAD_REQUEST)
                    return
                self._json(result)
                return
            if path in {f"/api/local-model/{provider}/web-key/{action}" for provider in studyapp_ollama.WEB_PROVIDER_LABELS for action in ("status", "save", "remove", "check")}:
                self._ollama_web_key(path)
                return
            body = self._read_json(400_000 if path == "/api/chat-history/append" else 68_000_000 if path == "/api/chatgpt-plan/summarize-pdf" else 120_000 if path in {"/api/local-pdf-search/embeddings", "/api/local-model/ollama/embeddings", "/api/local-model/ollama/ask", "/api/local-model/ollama/summarize-parts", "/api/local-model/lm-studio/summarize-parts", "/api/local-model/lm-studio/embeddings", "/api/local-model/lm-studio/study", "/api/local-model/lm-studio/ask", "/api/chatgpt-plan/ask"} else (40_000 if path in {"/api/chatgpt-plan/summarize-parts", "/api/chatgpt-plan/create-flashcards"} else 20_000))
            if path.startswith("/api/chat-history/"):
                try:
                    action = path.rsplit("/", 1)[-1]
                    if action == "status":
                        result = CHAT_HISTORY.status()
                    elif action == "configure":
                        result = CHAT_HISTORY.configure(body)
                    elif action == "clear":
                        result = CHAT_HISTORY.clear(body)
                    elif action == "open-folder":
                        result = CHAT_HISTORY.open_folder(body)
                    elif action in {"read", "append"}:
                        connection_id = None
                        if body.get("provider") == "chatgpt":
                            if not windows_features_supported():
                                raise chat_history.HistoryError("ChatGPT history is not available on this platform.")
                            connection_status = CONNECTION.status()
                            if connection_status.get("connected") is True and connection_status.get("planUsageAuthorized") is True:
                                connection_id = connection_status.get("connectionId")
                        result = (CHAT_HISTORY.read(body, connection_id) if action == "read"
                                  else CHAT_HISTORY.append(body, connection_id))
                    else:
                        raise chat_history.HistoryError("Unknown chat history action.")
                    self._json(result)
                except (chat_history.HistoryError, OSError, RuntimeError, ValueError):
                    # Never expose local paths, archive content, account labels or exception diagnostics.
                    raise ChatGptConnectionError("Local chat history operation failed. Check the History settings.") from None
                return
            if path in {"/api/local-cleanup/preview", "/api/local-cleanup/move"}:
                self._cleanup_obsolete_files(path, body)
                return
            if path == "/api/local-update/install":
                self._install_local_update(body)
                return
            if path == "/api/local-model/ollama/models":
                self._json(studyapp_ollama.models())
                return
            if path == "/api/local-model/ollama/embeddings":
                self._json(studyapp_ollama.embed(body))
                return
            if path == "/api/local-model/ollama/ask":
                self._json(studyapp_ollama.ask(body))
                return
            if path == "/api/local-model/ollama/summarize-parts":
                self._json(studyapp_ollama.complete_summary(body))
                return
            if path == "/api/local-model/lm-studio/summarize-parts":
                self._json(studyapp_ollama.complete_summary(body, "lm-studio"))
                return
            if path == "/api/local-model/lm-studio/embeddings":
                self._json(studyapp_lm_study.embed(body))
                return
            if path == "/api/local-model/lm-studio/study":
                self._json(studyapp_lm_study.ask(body))
                return
            if path == "/api/local-pdf-search/embeddings":
                self._json(embeddings(body))
                return
            if path == "/api/chatgpt-plan/create-study-roadmap":
                if body.get("confirmExternalRequest") is not True:
                    raise ChatGptConnectionError("Confirm sending the selected excerpts before creating a study roadmap.")
                self._json(CONNECTION.create_study_roadmap(body.get("passages"), body.get("language"), body.get("model")))
                return
            if path == "/api/local-model/lm-studio/models":
                self._json(studyapp_lm_study.models())
                return
            if path == "/api/chatgpt-plan/explain-review-card":
                if body.get("confirmExternalRequest") is not True:
                    raise ChatGptConnectionError("Confirm sending this card before requesting an explanation.")
                self._json(CONNECTION.explain_review_card(body.get("card"), body.get("language"), body.get("model")))
                return
            if path == "/api/local-model/lm-studio/ask":
                self._json(lm_studio_reply(body))
                return
            if path == "/api/chatgpt-plan/create-important-terms":
                if body.get("confirmExternalRequest") is not True:
                    raise ChatGptConnectionError("Confirm sending the selected excerpts before creating important terms.")
                self._json(CONNECTION.create_important_terms(body.get("passages"), body.get("language"), body.get("model")))
                return
            if path == "/api/writer/check-folder":
                folder, _ = writer_folder(body.get("folder"))
                self._json({"valid": True, "folder": str(folder)})
                return
            if path == "/api/writer/find-default":
                self._json({"folder": default_writer_folder()})
                return
            if path == "/api/writer/catalog":
                if body.get("confirmed") is not True:
                    raise ChatGptConnectionError("Confirm checking public Writer releases.")
                try:
                    self._json(WRITER_INSTALLER.status())
                except (OSError, ValueError, writer_plugin.UpdateError):
                    raise ChatGptConnectionError("Could not verify an official Writer release.") from None
                return
            if path == "/api/writer/install":
                if body.get("confirmed") is not True:
                    raise ChatGptConnectionError("Confirm opening the Writer installer.")
                tag, digest = body.get("tag"), body.get("digest")
                if not isinstance(tag, str) or not isinstance(digest, str) or len(tag) > 80 or len(digest) != 64:
                    raise ChatGptConnectionError("Check the Writer release again.")
                try:
                    WRITER_INSTALLER.open_setup(tag, digest)
                except (OSError, ValueError, writer_plugin.UpdateError):
                    raise ChatGptConnectionError("Could not verify or open the Writer installer.") from None
                self._json({"state": "SETUP_REQUESTED"})
                return
            if path == "/api/writer/open":
                if body.get("confirmed") is not True:
                    raise ChatGptConnectionError("Confirm the Writer launch.")
                folder, script = writer_folder(body.get("folder"))
                # The companion already runs under Python. PATH may point to a
                # different version or the Windows Store alias.
                python = sys.executable
                if not python or not Path(python).is_file():
                    raise WriterLaunchError("Python was not found for the Writer.", "writer_python_unavailable")
                try:
                    process = subprocess.Popen([python, str(script), "--open"], cwd=folder, creationflags=getattr(subprocess, "CREATE_NEW_CONSOLE", 0))
                    try:
                        process.wait(timeout=1.5)
                    except subprocess.TimeoutExpired:
                        pass
                    else:
                        raise WriterLaunchError("The Writer stopped during startup. Check its launcher window.", "writer_exited_early")
                except OSError as error:
                    raise WriterLaunchError("The Writer could not be started.", "writer_start_failed") from error
                self._json({"state": "START_REQUESTED"})
                return
            if path == "/api/local-session":
                if body.get("state") in ("active", "leave"):
                    state, tab_id = body["state"], body.get("tabId")
                    # An older UI without document ids cannot safely prove a
                    # last-tab close. Acknowledge it without changing lifetime.
                    if tab_id is not None:
                        if not valid_tab_id(tab_id):
                            raise ChatGptConnectionError("The local browser session is invalid.")
                        if state == "active":
                            if not self.server.browser_session.heartbeat(tab_id):
                                raise ChatGptConnectionError("The local session has ended.")
                        else:
                            self.server.browser_session.leave(tab_id)
                elif body.get("state") == "stop-server":
                    if windows_features_supported():
                        CONNECTION.reserve_server_stop()
                    self.server.browser_session.stop()
                    try:
                        self._json({"ok": True})
                    finally:
                        Thread(target=self.server.shutdown, daemon=True).start()
                    return
                else:
                    raise ChatGptConnectionError("The local session request is invalid.")
                self._json({"ok": True})
                return
            if path == "/api/chatgpt-plan/create-key-points":
                if body.get("confirmExternalRequest") is not True:
                    raise ChatGptConnectionError("Confirm sending the selected excerpts before creating key points.")
                self._json(CONNECTION.create_key_points(body.get("passages"), body.get("language"), body.get("model")))
                return
            if path == "/api/chatgpt-plan/connection":
                if body.get("confirmConnection") is not True:
                    raise ChatGptConnectionError("Confirm the ChatGPT connection request.")
                status = CONNECTION.start(CALLBACK_URL)
                print("ChatGPT approval opened in the browser; waiting for the loopback callback.")
                self._json(status)
                return
            if path == "/api/chatgpt-plan/progress-suggestions":
                if body.get("confirmExternalRequest") is not True:
                    raise ChatGptConnectionError("Confirm sending the displayed progress totals.")
                self._json(CONNECTION.progress_suggestions(body.get("snapshot"), body.get("language")))
                return
            if path == "/api/chatgpt-plan/setup":
                if body.get("confirmSetup") is not True:
                    raise ChatGptConnectionError("Confirm the optional connection setup request.")
                try:
                    CONNECTION.prepare_session()
                except ChatGptConnectionSetupRequired:
                    pass  # First-time setup still requires the existing installer.
                else:
                    self._json({"state": "READY"})
                    return
                script = ROOT / "local-companion" / "setup-chatgpt-connection.ps1"
                if not script.is_file():
                    raise ChatGptConnectionError("The optional connection setup script is unavailable.")
                try:
                    subprocess.Popen(["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(script), "-VenvPath", str((Path(UPDATE_HOME) if UPDATE_HOME else ROOT) / "local-companion" / ".chatgpt-plan-venv")], cwd=ROOT, creationflags=getattr(subprocess, "CREATE_NEW_CONSOLE", 0))
                except OSError as error:
                    raise ChatGptConnectionError("The Windows setup window could not be opened.") from error
                self._json({"state": "SETUP_STARTED"})
                return
            if path == "/api/chatgpt-plan/create-learning-goals":
                if body.get("confirmExternalRequest") is not True:
                    raise ChatGptConnectionError("Confirm sending the selected excerpts before creating learning goals.")
                self._json(CONNECTION.create_learning_goals(body.get("passages"), body.get("language"), body.get("model")))
                return
            if path == "/api/chatgpt-plan/ask":
                if body.get("confirmExternalRequest") is not True:
                    raise ChatGptConnectionError("Confirm the ChatGPT question.")
                self._json(CONNECTION.ask(body.get("question"), body.get("model"), body.get("conversationHistory"),
                                          body.get("confirmConversationHistory"), body.get("connectionId")))
                return
            if path == "/api/chatgpt-plan/ask-with-sources":
                raise ChatGptConnectionError("RAG is still under construction and is not available.")
            if path == "/api/chatgpt-plan/create-flashcards":
                if body.get("confirmExternalRequest") is not True:
                    raise ChatGptConnectionError("Confirm sending the selected excerpts before creating flashcards.")
                self._json(CONNECTION.create_flashcards(body.get("passages"), body.get("language"), body.get("model")))
                return
            if path == "/api/chatgpt-plan/summarize-pdf":
                if body.get("confirmExternalRequest") is not True:
                    raise ChatGptConnectionError("Agree to sending the original PDF to ChatGPT first.")
                self._json(CONNECTION.summarize_pdf(body.get("filename"), body.get("pdfBase64"),
                    body.get("pages"), body.get("language"), body.get("model"), body.get("connectionId")))
                return
            if path == "/api/chatgpt-plan/summarize-parts":
                if body.get("confirmExternalRequest") is not True:
                    raise ChatGptConnectionError("Confirm sending all selected document chunks to ChatGPT.")
                self._json(CONNECTION.summarize_parts(body.get("phase"), body.get("parts"), body.get("model")))
                return
            if path == "/api/chatgpt-plan/create-quiz":
                if body.get("confirmExternalRequest") is not True:
                    raise ChatGptConnectionError("Confirm sending the selected excerpts before creating a quiz.")
                self._json(CONNECTION.create_quiz(body.get("passages"), body.get("language"), body.get("model")))
                return
            self._json({"error": "Not found."}, HTTPStatus.NOT_FOUND)
        except managed_ollama.RunnerError as error:
            self._json({"error": str(error)}, HTTPStatus.CONFLICT)
        except studyapp_ollama.SampledSummaryTimeout as error:
            self._json({"error": str(error), "code": "sampled-summary-timeout"}, HTTPStatus.GATEWAY_TIMEOUT)
        except studyapp_ollama.SampledSummaryFormatError as error:
            self._json({"error": str(error), "code": error.code}, HTTPStatus.BAD_GATEWAY)
        except LocalModelError as error:
            self._json({"error": str(error)}, HTTPStatus.SERVICE_UNAVAILABLE)
        except ChatGptConnectionError as error:
            self._connection_error(error)

    def _ollama_web_key(self, path: str) -> None:
        # Fixed, same-origin local operations only. No raw key in any response.
        provider = path.split("/")[3]
        if (provider not in studyapp_ollama.WEB_PROVIDER_LABELS
            or
            not self._host_valid()
            or self.headers.get("Origin") != "http://" + self.headers["Host"]
            or self.headers.get("Sec-Fetch-Site") != "same-origin"
            or self.headers.get_content_type() != "application/json"
            or (not path.endswith("/status") and os.name != "nt" and not studyapp_ollama.web_key_can_store(provider))
        ):
            self._json({"error": "Web-search key setup is unavailable."}, HTTPStatus.FORBIDDEN)
            return
        try:
            body = self._read_json(8192)
            if path.endswith("/check") and body == {"confirmed": True} and body["confirmed"] is True:
                self._json(studyapp_ollama.verify_web_search(provider))
                return
            if path.endswith("/save") and set(body) == {"key"}:
                result = studyapp_ollama.save_web_key(body["key"]) if provider == "ollama" else studyapp_ollama.save_web_key(body["key"], provider)
            elif path.endswith("/remove") and not body:
                result = studyapp_ollama.remove_web_key() if provider == "ollama" else studyapp_ollama.remove_web_key(provider)
            elif path.endswith("/status") and not body:
                result = studyapp_ollama.web_key_status() if provider == "ollama" else studyapp_ollama.web_key_status(provider)
            else:
                raise CredentialVaultError("Invalid key operation.")
        except (CredentialVaultError, ChatGptConnectionError, OSError, UnicodeError):
            self._json({"error": "Could not complete local web-search key setup."}, HTTPStatus.BAD_REQUEST)
            return
        self._json({name: result.get(name) is True for name in ("configured", "stored", "environment", "canStore")})

    def _cleanup_obsolete_files(self, path: str, body: dict) -> None:
        global CLEANUP_REVIEW
        if (
            os.name != "nt" or not UPDATE_HOME
            or self.headers.get("Origin") != "http://" + self.headers["Host"]
            or self.headers.get("Sec-Fetch-Site") != "same-origin"
            or self.headers.get_content_type() != "application/json"
        ):
            self._json({"error": "Cleanup unavailable"}, HTTPStatus.FORBIDDEN)
            return
        if not UPDATE_LOCK.acquire(blocking=False):
            self._json({"error": "Installation operation already running"}, HTTPStatus.CONFLICT)
            return
        try:
            if path == "/api/local-cleanup/preview":
                if body:
                    self._json({"error": "Invalid cleanup review"}, HTTPStatus.BAD_REQUEST)
                    return
                CLEANUP_REVIEW = None
                result = legacy_cleanup.preview(Path(UPDATE_HOME), ROOT, Path(sys.executable))
                eligible = [file["path"] for file in result["files"] if file["status"] == "eligible"]
                review_id = secrets.token_urlsafe(24)
                CLEANUP_REVIEW = (review_id, time.monotonic() + 300, result["sourceTag"], eligible)
                self._json({"available": True, **result, "reviewId": review_id})
                return
            review = CLEANUP_REVIEW
            CLEANUP_REVIEW = None  # One explicit review permits one move only.
            if (
                set(body) != {"sourceTag", "reviewId", "files", "confirm"}
                or body.get("confirm") is not True
                or not review
                or time.monotonic() > review[1]
                or body.get("reviewId") != review[0]
                or body.get("sourceTag") != review[2]
                or not review[3]
                or body.get("files") != review[3]
            ):
                self._json({"error": "Review the verified files again before moving"}, HTTPStatus.BAD_REQUEST)
                return
            result = legacy_cleanup.quarantine(Path(UPDATE_HOME), ROOT, Path(sys.executable), review[2], review[3])
            self._json({"available": True, **result})
        except legacy_cleanup.CleanupError:
            self._json({"available": False})
        finally:
            UPDATE_LOCK.release()

    def _install_local_update(self, body: dict) -> None:
        global UPDATE_EXIT
        tag = body.get("tag")
        if (
            os.name != "nt" or not UPDATE_HOME or set(body) != {"tag"}
            or not isinstance(tag, str) or not local_update.TAG.fullmatch(tag)
            or self.headers.get("Origin") != "http://" + self.headers["Host"]
            or self.headers.get("Sec-Fetch-Site") != "same-origin"
            or self.headers.get_content_type() != "application/json"
        ):
            self._json({"error": "Update unavailable"}, HTTPStatus.FORBIDDEN)
            return
        if not UPDATE_LOCK.acquire(blocking=False):
            self._json({"error": "Update already running"}, HTTPStatus.CONFLICT)
            return
        try:
            if CONNECTION.status()["approvalState"] == "pending":
                self._json({"error": "Finish or cancel ChatGPT approval first"}, HTTPStatus.CONFLICT)
                return
            local_update.stage_update(ROOT, Path(UPDATE_HOME), tag)
            UPDATE_EXIT = local_update.RESTART
            self.server.browser_session.stop()
            try:
                self._json({"ok": True})
            finally:
                Thread(target=self.server.shutdown, daemon=True).start()
        except (OSError, ValueError, UnicodeError, local_update.UpdateError, local_update.BadZipFile):
            self._json({"error": "The update could not be installed"}, HTTPStatus.BAD_GATEWAY)
        finally:
            UPDATE_LOCK.release()

    def do_DELETE(self) -> None:  # noqa: N802
        if not self._require_local_request():
            return
        if os.name != "nt":
            self._json({"error": "ChatGPT sign-in is not available on this desktop package."}, HTTPStatus.FORBIDDEN)
            return
        if urlparse(self.path).path != "/api/chatgpt-plan/connection":
            self._json({"error": "Not found."}, HTTPStatus.NOT_FOUND)
            return
        try:
            body = self._read_json()
            if body.get("confirmRemoval") is not True:
                raise ChatGptConnectionError("Confirm local ChatGPT connection removal.")
            self._json(CONNECTION.remove())
        except ChatGptConnectionError as error:
            self._connection_error(error)

    def _static(self, request_path: str) -> None:
        if not DIST.is_dir() or not (DIST / "index.html").is_file():
            self._html("<!doctype html><title>StudyApp Local not built</title><main><h1>StudyApp Local is not ready</h1><p>Build the application before starting StudyApp Local.</p></main>", HTTPStatus.SERVICE_UNAVAILABLE)
            return
        candidate = (DIST / (unquote(request_path).lstrip("/") or "index.html")).resolve()
        try:
            candidate.relative_to(DIST.resolve())
        except ValueError:
            self._html("<!doctype html><title>Not found</title><main><h1>Not found</h1></main>", HTTPStatus.NOT_FOUND)
            return
        target = candidate if candidate.is_file() else DIST / "index.html"
        content_type = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        payload = target.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", f"{content_type}; charset=utf-8" if content_type.startswith("text/") or content_type in {"application/javascript", "application/json"} else content_type)
        self.send_header("Content-Length", str(len(payload)))
        if target.suffix == ".html":
            self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(payload)


def start_installed_ollama() -> None:
    """Best effort, Windows only; Runner never takes over an external listener."""
    if not windows_features_supported():
        return
    try:
        # Reuse an already verified local-only standard server rather than start another.
        if not studyapp_ollama.local_only(11434):
            OLLAMA_RUNNER.start()
    except (managed_ollama.RunnerError, OSError):
        # Optional local AI failure must never prevent StudyApp Local starting.
        pass


def main() -> int:
    try:
        with StudyAppLocalServer((HOST, PORT), Handler) as server:
            # Only probe the already installed verifier. Installation and browser
            # approval still require explicit user actions.
            if windows_features_supported():
                try:
                    CONNECTION.prepare_session()
                except ChatGptConnectionSetupRequired:
                    pass

            start_installed_ollama()

            def expire_session() -> None:
                CONNECTION.close_session()
                server.shutdown()
            server.browser_session = BrowserSession(expire_session)
            server.browser_session.start()
            print("STUDYAPP LOCAL SERVER", flush=True)
            print("SERVER RUNNING", flush=True)
            print(f"Local address: http://{HOST}:{PORT}", flush=True)
            print("", flush=True)
            print("IMPORTANT", flush=True)
            print("This Terminal runs the StudyApp Local server.", flush=True)
            print("Closing it will stop the server and make the application unavailable.", flush=True)
            print("Keep this Terminal running. You can minimize it, but do not close it.", flush=True)
            if os.environ.get("STUDYAPP_LOCAL_SUPPRESS_BROWSER") != "1":
                webbrowser.open(f"http://{HOST}:{PORT}")
            ready = os.environ.get("STUDYAPP_UPDATE_READY")
            if ready:
                Path(ready).touch(exist_ok=False)
            if windows_features_supported() and UPDATE_HOME:
                import start_launcher
                Thread(target=start_launcher.refresh_after_managed_activation, args=(ROOT, UPDATE_HOME), daemon=True).start()
            try:
                server.serve_forever()
            finally:
                server.browser_session.stop()
                try:
                    OLLAMA_RUNNER.close()
                except managed_ollama.RunnerError:
                    print("Could not confirm that StudyApp Ollama stopped.", flush=True)
                finally:
                    CONNECTION.close_session()
    except OSError as error:
        if error.errno not in {errno.EADDRINUSE, 10048} and getattr(error, "winerror", None) != 10013:
            raise
        print(f"StudyApp Local could not start because port {PORT} is in use or unavailable.")
        print("If another application is using this port, close it and try again.")
        if windows_features_supported():
            print("If an earlier StudyApp Local is running, close its window or run Stop StudyApp Local Server.bat, then try again.")
        else:
            print("If an earlier StudyApp Local is running, stop it from its local app or close its launcher window, then try again.")
        try:
            print("Η θύρα χρησιμοποιείται ή δεν είναι διαθέσιμη. Κλείστε την εφαρμογή που τη χρησιμοποιεί και δοκιμάστε ξανά.")
            if windows_features_supported():
                print("Αν είναι παλαιότερο StudyApp Local, κλείστε το παράθυρό του ή εκτελέστε το Stop StudyApp Local Server.bat.")
            else:
                print("Αν είναι παλαιότερο StudyApp Local, σταματήστε το από την εφαρμογή ή κλείστε το παράθυρο εκκίνησης.")
        except UnicodeEncodeError:
            pass  # The English instructions above remain visible on legacy consoles.
        return 1
    return UPDATE_EXIT


if __name__ == "__main__":
    raise SystemExit(main())
