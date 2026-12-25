import contextlib
import errno
import io
import socket
import unittest
from unittest.mock import MagicMock, patch

import server


class PortConflictTests(unittest.TestCase):
    def test_loopback_bind_does_not_resolve_dns(self):
        with patch.object(socket, "getfqdn", side_effect=AssertionError("unexpected reverse DNS")):
            with server.StudyAppLocalServer(("127.0.0.1", 0), server.Handler) as httpd:
                self.assertEqual(httpd.server_name, "127.0.0.1")
                self.assertGreater(httpd.server_port, 0)

    def test_real_unrelated_listener_is_left_running(self):
        for exclusive in (False, True):
            if exclusive and not hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
                continue
            with self.subTest(exclusive=exclusive), socket.socket() as listener:
                if exclusive:
                    listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
                listener.bind(("127.0.0.1", 0))
                listener.listen()
                port = listener.getsockname()[1]
                with patch.object(server, "PORT", port), patch.object(server.webbrowser, "open") as browser, \
                     contextlib.redirect_stdout(io.StringIO()):
                    self.assertEqual(server.main(), 1)
                self.assertEqual(listener.getsockname()[1], port)
                browser.assert_not_called()

    def test_occupied_port_reports_safe_next_steps_without_opening_browser(self):
        output = io.StringIO()
        with patch.object(server, "StudyAppLocalServer", side_effect=OSError(errno.EADDRINUSE, "in use")), \
             patch.object(server.webbrowser, "open") as browser, contextlib.redirect_stdout(output):
            self.assertEqual(server.main(), 1)
        message = output.getvalue()
        self.assertIn("port 8767 is in use or unavailable", message)
        self.assertIn("another application", message)
        self.assertIn("Stop StudyApp Local Server.bat" if server.windows_features_supported() else "stop it from its local app", message)
        self.assertIn("Η θύρα χρησιμοποιείται ή δεν είναι διαθέσιμη", message)
        browser.assert_not_called()

    def test_server_start_checks_local_verifier_without_starting_approval(self):
        for verifier_installed in (True, False):
            with self.subTest(verifier_installed=verifier_installed):
                fake_server = MagicMock()
                fake_server.__enter__.return_value = fake_server
                events = []
                fake_server.serve_forever.side_effect = lambda: events.append("serve")
                with patch.object(server, "StudyAppLocalServer", return_value=fake_server), \
                     patch.object(server, "CONNECTION") as connection, \
                     patch.object(server, "start_installed_ollama") as auto_start, \
                     patch.object(server, "windows_features_supported", return_value=True), \
                     patch.dict(server.os.environ, {"STUDYAPP_LOCAL_SUPPRESS_BROWSER": "1"}), \
                     contextlib.redirect_stdout(io.StringIO()):
                    def probe():
                        events.append("probe")
                        if not verifier_installed:
                            raise server.ChatGptConnectionSetupRequired("optional verifier not installed")
                    connection.prepare_session.side_effect = probe
                    connection.close_session.side_effect = lambda: events.append("close")
                    self.assertEqual(server.main(), 0)
                    auto_start.assert_called_once_with()
                self.assertEqual(events, ["probe", "serve", "close"])
                self.assertEqual([call[0] for call in connection.mock_calls], ["prepare_session", "close_session"])

    def test_optional_ollama_start_reuses_local_server_and_fails_open(self):
        with patch.object(server, "windows_features_supported", return_value=True), \
             patch.object(server, "OLLAMA_RUNNER") as runner, \
             patch.object(server.studyapp_ollama, "local_only", return_value=True) as ready:
            server.start_installed_ollama()
            ready.assert_called_once_with(11434)
            runner.start.assert_not_called()
            ready.return_value = False
            server.start_installed_ollama()
            runner.start.assert_called_once_with()
            runner.start.side_effect = server.managed_ollama.RunnerError("not installed")
            server.start_installed_ollama()
        with patch.object(server, "windows_features_supported", return_value=False), \
             patch.object(server, "OLLAMA_RUNNER") as runner:
            server.start_installed_ollama()
            runner.start.assert_not_called()

    def test_bind_failure_does_not_touch_connection(self):
        with patch.object(server, "StudyAppLocalServer", side_effect=OSError(errno.EADDRINUSE, "in use")), \
             patch.object(server, "CONNECTION") as connection, \
             contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(server.main(), 1)
        self.assertEqual(connection.mock_calls, [])

    def test_unrelated_socket_error_is_not_reported_as_a_port_conflict(self):
        with patch.object(server, "StudyAppLocalServer", side_effect=OSError(errno.EACCES, "denied")):
            with self.assertRaises(OSError):
                server.main()


if __name__ == "__main__":
    unittest.main()
