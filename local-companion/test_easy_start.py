import io
import unittest
from unittest.mock import Mock, patch

import easy_start as easy


class EasyStartTests(unittest.TestCase):
    def setUp(self):
        patches = [
            patch.object(easy, "approve"), patch.object(easy, "expose_ollama", return_value=True),
            patch.object(easy, "install_ollama"), patch.object(easy, "local_only", return_value=False),
            patch.object(easy, "starter_ready", return_value=False),
            patch.object(easy, "Runner"), patch.object(easy, "pull_starter"),
            patch.object(easy, "tell"),
        ]
        for item, name in zip(patches, ("approve", "expose", "install", "local", "ready", "runner", "pull", "tell")):
            setattr(self, name, item.start())
            self.addCleanup(item.stop)
        self.child = self.runner.return_value
        self.child.status.side_effect = [{"state": "off"}, {"state": "ready", "runId": "ours"}]
        self.child.start.return_value = {"state": "starting", "runId": "ours"}

    def test_skip_optional_never_checks_or_installs(self):
        self.approve.return_value = False
        easy.prepare_optional()
        self.expose.assert_not_called()
        self.install.assert_not_called()
        self.runner.assert_not_called()

    def test_decline_missing_ollama_stops_before_install(self):
        self.expose.return_value = False
        self.approve.side_effect = [True, False]
        easy.prepare_optional()
        self.install.assert_not_called()
        self.runner.assert_not_called()

    def test_install_then_decline_temporary_server(self):
        self.expose.return_value = False
        self.approve.side_effect = [True, True, False]
        easy.prepare_optional()
        self.install.assert_called_once_with()
        self.child.start.assert_not_called()
        self.pull.assert_not_called()

    def test_existing_verified_model_not_downloaded_again(self):
        self.approve.return_value = True
        self.ready.return_value = True
        easy.prepare_optional()
        self.pull.assert_not_called()
        self.child.close.assert_called_once_with()

    def test_decline_download_stops_only_own_temporary_runner(self):
        self.approve.side_effect = [True, True, False]
        easy.prepare_optional()
        self.pull.assert_not_called()
        self.child.close.assert_called_once_with()

    def test_install_existing_ollama_and_model_after_separate_approvals(self):
        self.approve.side_effect = [True, True, True]
        easy.prepare_optional()
        self.install.assert_not_called()
        self.pull.assert_called_once_with(self.child, "ours")
        self.child.close.assert_called_once_with()

    def test_existing_external_runner_never_starts_pulls_or_stops(self):
        self.approve.return_value = True
        self.child.status.side_effect = None
        self.child.status.return_value = {"state": "external-ready"}
        with self.assertRaises(easy.SetupError):
            easy.prepare_optional()
        self.child.start.assert_not_called()
        self.pull.assert_not_called()
        self.child.close.assert_not_called()

    def test_port_race_never_pulls(self):
        self.approve.return_value = True
        self.child.start.return_value = {"state": "external-ready"}
        with self.assertRaises(easy.SetupError):
            easy.prepare_optional()
        self.pull.assert_not_called()
        self.child.close.assert_called_once_with()

    def test_existing_global_verified_model_is_reused_read_only(self):
        self.approve.return_value = True
        self.local.return_value = True
        self.ready.return_value = True
        easy.prepare_optional()
        self.ready.assert_called_once_with(11434)
        self.runner.assert_not_called()

    def test_optional_failure_still_allows_app_launch(self):
        self.approve.return_value = True
        self.expose.return_value = False
        self.install.side_effect = easy.SetupError("Not installed")
        with patch.object(easy.os, "name", "nt"):
            self.assertEqual(easy.main(), 0)


class PullTests(unittest.TestCase):
    def run_pull(self, raw, *, ready=True, verified=True, status=200):
        runner = Mock()
        runner.status.return_value = {"state": "ready" if ready else "external-ready", "runId": "ours"}
        response = io.BytesIO(raw)
        response.status = status
        connection = Mock()
        connection.getresponse.return_value = response
        with patch.object(easy.http.client, "HTTPConnection", return_value=connection) as network, \
             patch.object(easy, "starter_ready", return_value=verified), patch.object(easy, "tell"):
            if not ready or status != 200 or not verified or b'"success"' not in raw or b'"error"' in raw:
                with self.assertRaises(easy.SetupError):
                    easy.pull_starter(runner, "ours")
            else:
                easy.pull_starter(runner, "ours")
            if ready:
                network.assert_called_once_with("127.0.0.1", easy.PORT, timeout=120)
                self.assertEqual(connection.request.call_args.args[:2], ("POST", "/api/pull"))
                self.assertEqual(easy.json.loads(connection.request.call_args.args[2]),
                                 {"model": easy.STARTER, "stream": True})
                connection.close.assert_called_once_with()
            else:
                network.assert_not_called()

    def test_fixed_model_requires_owned_runner_success_and_verified_tag(self):
        self.run_pull(b'{"status":"pulling","total":10,"completed":5}\n{"status":"success"}\n')
        self.run_pull(b'{"status":"success"}\n', ready=False)
        self.run_pull(b'{"status":"success"}\n', verified=False)

    def test_partial_or_error_response_is_not_success(self):
        self.run_pull(b'{"status":"pulling"}\n')
        self.run_pull(b'{"error":"failed"}\n')
        self.run_pull(b'{"status":"success"}\n', status=503)
