import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Event, Thread
from time import monotonic, sleep
import subprocess
import sys
import unittest
from unittest.mock import Mock, patch

import managed_ollama as module


class ManagedOllamaTest(unittest.TestCase):
    def setUp(self):
        self.runner = module.Runner(Mock(return_value=True))
        self.process = Mock(pid=73)
        self.process.poll.return_value = None
        self.job = Mock()

    def test_external_listener_is_never_adopted_or_stopped(self):
        with patch.object(module.os, "name", "nt"), patch.object(module, "listener_pid", return_value=915), \
                patch.object(module.subprocess, "Popen") as start:
            self.assertEqual(self.runner.start(), {"state": "external-ready"})
            with self.assertRaises(module.RunnerError):
                self.runner.stop("not-owned")
            self.runner.close()
        start.assert_not_called()

    def test_spawn_is_fixed_and_stopping_uses_only_original_job(self):
        with patch.object(module.os, "name", "nt"), patch.object(module, "Path") as path, \
                patch.object(module, "listener_pid", side_effect=[None, 915, 73, 915]), \
                patch.object(module.shutil, "which", return_value=r"C:\\Local\\ollama.exe"), \
                patch.dict(module.os.environ, {key: "not-for-child" for key in ("OLLAMA_API_KEY", "TAVILY_API_KEY", "EXA_API_KEY", "BRAVE_SEARCH_API_KEY")}), \
                patch.object(module, "ChildJob", return_value=self.job), \
                patch.object(module.subprocess, "CREATE_NO_WINDOW", 0x08000000, create=True), \
                patch.object(module.subprocess, "Popen", return_value=self.process) as start:
            path.return_value.is_absolute.return_value = True
            run = self.runner.start()
            self.assertEqual(self.runner.status()["state"], "starting")
            self.assertEqual(self.runner.status(), {**run, "state": "ready"})
            with self.assertRaises(module.RunnerError):
                self.runner.stop("some-other-run")
            self.job.close.assert_not_called()
            self.assertEqual(self.runner.stop(run["runId"]), {"state": "external-ready"})
            self.job.assign.assert_called_once_with(self.process)
            self.job.close.assert_called_once()
            self.process.wait.assert_called_once_with(timeout=3)
            self.process.kill.assert_not_called()
        env = start.call_args.kwargs["env"]
        self.assertEqual(start.call_args.args[0][1:], ["serve"])
        self.assertEqual(env["OLLAMA_HOST"], "127.0.0.1:11435")
        self.assertEqual(env["OLLAMA_NO_CLOUD"], "1")
        self.assertEqual(env["OLLAMA_CONTEXT_LENGTH"], "8192")
        for key in ("OLLAMA_API_KEY", "TAVILY_API_KEY", "EXA_API_KEY", "BRAVE_SEARCH_API_KEY"):
            self.assertNotIn(key, env)
        self.assertFalse(start.call_args.kwargs["shell"])

    @unittest.skipUnless(os.name == "nt", "Windows Job Objects only")
    def test_native_job_close_terminates_its_owned_process(self):
        job = module.ChildJob()
        worker = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
        try:
            job.assign(worker)
            job.close()
            worker.wait(timeout=5)
        finally:
            job.close()
            if worker.poll() is None:
                worker.kill()
                worker.wait(timeout=5)


class ModelPullTest(unittest.TestCase):
    def test_only_plain_library_local_names(self):
        for name in ("qwen3:8b", "gemma3", "llama3.2"):
            self.assertEqual(module.pull_name(name), name)
        for name in ("https://evil/model", "evil/model", "qwen3:cloud", "qwen3:8b-cloud",
                     "qwen3:CLOUD-large", "../qwen3", "qwen3;whoami", "qwen3\n", ""):
            with self.assertRaises(module.RunnerError):
                module.pull_name(name)

    def test_external_runner_cannot_download(self):
        runner = module.Runner(Mock(return_value=True))
        with patch.object(module.os, "name", "nt"), patch.object(module, "listener_pid", return_value=915), \
                patch.object(module.http.client, "HTTPConnection") as request:
            with self.assertRaises(module.RunnerError):
                runner.pull_start("qwen3:8b")
            request.assert_not_called()

    def test_real_progress_and_explicit_success_not_eof(self):
        for lines, expected in ((
                [b'{"status":"pulling layer","completed":25,"total":100}\n',
                 b'{"status":"success"}\n'], "completed"),
                ([b'{"status":"pulling layer","completed":25,"total":100}\n', b''], "failed"),
                ([b'{"error":"untrusted secret"}\n'], "failed")):
            connection = Mock()
            response = connection.getresponse.return_value
            response.status = 200
            response.readline.side_effect = lines
            pull = module.ModelPull("qwen3:8b", connection)
            pull.run()
            self.assertEqual(pull.snapshot()["state"], expected)
            self.assertNotIn("untrusted", str(pull.snapshot()))
            self.assertEqual(connection.request.call_args.args[:2], ("POST", "/api/pull"))
            self.assertEqual(module.json.loads(connection.request.call_args.args[2]),
                             {"model": "qwen3:8b", "stream": True, "insecure": False})
            connection.close.assert_called_once()

    def test_cancel_shuts_down_only_pull_socket(self):
        connection = Mock()
        pull = module.ModelPull("qwen3:8b", connection)
        pull.cancel()
        connection.sock.shutdown.assert_called_once_with(module.socket.SHUT_RDWR)
        pull.run()
        self.assertEqual(pull.snapshot()["state"], "cancelled")
        connection.request.assert_not_called()


    def test_loopback_fixture_can_cancel_a_blocked_download_stream(self):
        received = []
        sent = Event()
        release = Event()

        class TestServer(BaseHTTPRequestHandler):
            def do_POST(self):
                received.append((self.path, module.json.loads(self.rfile.read(int(self.headers["Content-Length"])))))
                self.send_response(200)
                self.send_header("Content-Type", "application/x-ndjson")
                self.end_headers()
                self.wfile.write(b'{"status":"pulling layer","completed":25,"total":100}\n')
                self.wfile.flush()
                sent.set()
                release.wait(timeout=10)

            def log_message(self, *_):
                pass

        with ThreadingHTTPServer(("127.0.0.1", 0), TestServer) as server:
            server.daemon_threads = True
            serving = Thread(target=server.serve_forever, daemon=True)
            serving.start()
            connection = module.http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)
            connection.connect()
            pull = module.ModelPull("qwen3:8b", connection)
            worker = Thread(target=pull.run, daemon=True)
            worker.start()
            try:
                self.assertTrue(sent.wait(timeout=4))
                deadline = monotonic() + 4
                while pull.snapshot()["completed"] != 25 and monotonic() < deadline:
                    sleep(.02)
                self.assertEqual(pull.snapshot()["completed"], 25)
                self.assertEqual(pull.snapshot()["total"], 100)
                pull.cancel()
                worker.join(timeout=3)
                self.assertFalse(worker.is_alive())
                self.assertEqual(pull.snapshot()["state"], "cancelled")
                self.assertEqual(received, [("/api/pull", {"model": "qwen3:8b", "stream": True, "insecure": False})])
            finally:
                release.set()
                pull.cancel()
                worker.join(timeout=5)
                server.shutdown()
                serving.join(timeout=5)
