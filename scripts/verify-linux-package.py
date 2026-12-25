"""Native Linux package smoke; no actual user credentials, models or network."""
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time

root = Path(sys.argv[1]).resolve()

class Runner(BaseHTTPRequestHandler):
    def log_message(self, *_): pass

    def reply(self, body):
        raw = json.dumps(body).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers(); self.wfile.write(raw)

    def do_GET(self):
        if self.path == "/api/status": self.reply({"cloud":{"disabled":True}})
        elif self.path == "/api/tags": self.reply({"models":[{"name":"synthetic:local"}]})
        elif self.path == "/api/v1/models":
            self.reply({"models":[{"type":"llm","loaded_instances":[{"id":"synthetic-lm"}]}]})
        else: self.send_error(404)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path == "/api/show":
            assert body["model"] == "synthetic:local"
            self.reply({"capabilities":["completion"]})
        elif self.path == "/api/chat":
            assert body["model"] == "synthetic:local"
            assert body["messages"][-1]["content"] == "Synthetic question"
            self.reply({"message":{"content":"Local Ollama fixture"}})
        elif self.path == "/v1/chat/completions":
            assert body["model"] == "synthetic-lm"
            assert body["messages"][-1]["content"] == "Synthetic question"
            self.reply({"choices":[{"message":{"content":"Local LM Studio fixture"}}]})
        else: self.send_error(404)

def request(path, body=None, origin="http://127.0.0.1:8767", host="127.0.0.1:8767"):
    conn = http.client.HTTPConnection("127.0.0.1", 8767, timeout=5)
    try:
        headers = {"Host":host, "Origin":origin, "Content-Type":"application/json", "Sec-Fetch-Site":"same-origin"}
        conn.request("GET" if body is None else "POST", path,
                     None if body is None else json.dumps(body), headers)
        response = conn.getresponse()
        data = response.read()
        return response.status, json.loads(data) if response.getheader("Content-Type","").startswith("application/json") else data
    finally:
        conn.close()

runners = [ThreadingHTTPServer(("127.0.0.1", port), Runner) for port in (11435, 1234)]
threads = [threading.Thread(target=runner.serve_forever, daemon=True) for runner in runners]
for thread in threads: thread.start()
try:
    with tempfile.TemporaryDirectory() as tmp:
        env = dict(os.environ, HOME=tmp, XDG_DATA_HOME=tmp, STUDYAPP_LOCAL_SUPPRESS_BROWSER="1", OLLAMA_API_KEY="")
        env.pop("DBUS_SESSION_BUS_ADDRESS", None)
        for key in ("OLLAMA_API_KEY", "TAVILY_API_KEY", "EXA_API_KEY", "BRAVE_SEARCH_API_KEY"):
            env.pop(key, None)
        launcher = root / "Start StudyApp Local.sh"
        with open(Path(tmp) / "launcher.log", "wb") as log:
            process = subprocess.Popen([str(launcher)], cwd=tmp, env=env, stdout=log, stderr=log)
            try:
                for _ in range(80):
                    if process.poll() is not None:
                        raise AssertionError("Linux launcher exited: " + (Path(tmp)/"launcher.log").read_text())
                    try:
                        status, data = request("/")
                        if status == 200 and data == (root / "dist/index.html").read_bytes(): break
                    except OSError: pass
                    time.sleep(.25)
                else: raise AssertionError("Linux launcher did not serve built UI")
                status, capability = request("/api/chatgpt-plan/connection")
                assert status == 200 and capability["desktopPlatform"] == "linux" and capability["chatGptSupported"] is False
                status, version = request("/api/local-update/version")
                assert status == 200 and version["canInstall"] is False and version["tag"].startswith("v")
                assert request("/api/chatgpt-plan/setup", {"confirmSetup":True})[0] == 403
                assert request("/api/writer/open", {"confirmed":True})[0] == 403
                assert request("/api/chatgpt-plan/models")[0] == 403
                for provider in ("openai-api", "claude-api", "gemini-api", "grok-api", "deepseek-api", "qwen-api", "kimi-api", "mistral-api", "minimax-api", "glm-api", "runpod-api"):
                    assert request(f"/api/{provider}/status", {})[1]["configured"] is False
                    assert request(f"/api/{provider}/save", {"key":"synthetic-never-saved"})[0] == 403
                    assert request(f"/api/{provider}/models", {"confirmProviderCheck":True})[0] == 403
                    assert request(f"/api/{provider}/ask", {"question":"never sent","model":"fixture","confirmExternalRequest":True})[0] == 403
                    assert request(f"/api/{provider}/remove", {})[0] == 403
                assert request("/api/local-start/configure", {"confirmed":True})[0] == 403
                assert request("/api/study-output/capability", {}) == (200, {"supported":False})
                assert request("/api/study-output/prepare", {"tool":"flashcards"})[0] == 403
                assert request("/api/study-output/write", {"tool":"flashcards","id":"20261224T072000123Z-"+"a"*32,
                    "title":"Synthetic","content":{"cards":[{"question":"Q","answer":"A","tags":[]}]}})[0] == 403
                assert not (Path(tmp) / "StudyApp" / "Flashcards").exists()
                assert not (Path(tmp) / "Documents" / "StudyApp" / "Flashcards").exists()
                assert request("/", host="evil.example")[0] == 403
                assert request("/api/local-session", {"state":"active"}, origin="https://evil.example")[0] == 403
                assert request("/api/local-model/ollama/models", {})[1]["models"] == ["synthetic:local"]
                assert request("/api/local-model/lm-studio/models", {})[1]["models"] == ["synthetic-lm"]
                assert request("/api/local-model/ollama/ask", {"model":"synthetic:local","message":"Synthetic question","agent":False,"passages":[]})[1]["answer"] == "Local Ollama fixture"
                assert request("/api/local-model/lm-studio/ask", {"model":"synthetic-lm","message":"Synthetic question"})[1]["answer"] == "Local LM Studio fixture"
                assert request("/api/local-model/ollama/web-key/status", {})[1]["canStore"] is False
                assert request("/api/local-model/ollama/web-key/save", {"key":"synthetic-never-saved"})[0] == 403
                status, initial_history = request("/api/chat-history/status", {})
                assert status == 200 and initial_history["enabled"] is True
                assert not Path(initial_history["folder"]).exists()
                status, disabled_history = request("/api/chat-history/configure", {"enabled":False,"confirmed":True})
                assert status == 200 and disabled_history["enabled"] is False
                assert request("/api/chat-history/status", {})[1]["enabled"] is False
                assert request("/api/chat-history/append", {"id":"b"*32,"generation":disabled_history["generation"],"provider":"ollama","question":"Not saved","answer":"Not saved"})[1]["saved"] is False
                assert not Path(initial_history["folder"]).exists()
                status, config = request("/api/chat-history/configure", {"enabled":True,"confirmed":True,"baseFolder":tmp})
                assert status == 200 and config["enabled"]
                assert request("/api/chat-history/append", {"id":"a"*32,"generation":config["generation"],"provider":"ollama","question":"Fixture question","answer":"Fixture answer"})[1]["saved"] is True
                assert request("/api/chat-history/read", {"provider":"ollama"})[1]["turns"][0]["answer"] == "Fixture answer"
                assert request("/api/local-session", {"state":"active"})[0] == 200
                assert request("/api/local-session", {"state":"stop-server"})[0] == 200
                assert process.wait(timeout=10) == 0
            finally:
                if process.poll() is None: process.terminate(); process.wait(timeout=10)
                if process.returncode not in (0, None): print((Path(tmp)/"launcher.log").read_text(), file=sys.stderr)
finally:
    for runner in runners: runner.shutdown(); runner.server_close()
    for thread in threads: thread.join()
print("Verified portable Linux launcher, local providers, history, platform gating and safe stop.")
