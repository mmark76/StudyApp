from email.message import Message
from http import HTTPStatus
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import server


class StartLauncherApiTests(unittest.TestCase):
    def setUp(self):
        self.handler = object.__new__(server.Handler)
        self.handler.path = "/api/local-start/configure"
        self.handler.headers = Message()
        self.handler.headers["Host"] = "127.0.0.1:8767"
        self.handler.headers["Origin"] = "http://127.0.0.1:8767"
        self.handler.headers["Sec-Fetch-Site"] = "same-origin"
        self.handler.headers["Content-Type"] = "application/json"
        self.handler._json = Mock()
        self.handler._read_json = Mock(return_value={"confirmed": True})
        for patcher in (patch.object(server, "os", SimpleNamespace(name="nt")),
                        patch.object(server.subprocess, "Popen")):
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_explicit_same_origin_request_opens_only_configure(self):
        self.handler.do_POST()
        self.assertEqual(self.handler._json.call_args.args[0], {"requested": True})
        server.subprocess.Popen.assert_called_once()
        executable, script, action = server.subprocess.Popen.call_args.args[0]
        self.assertTrue(executable)
        self.assertEqual(script, str(server.ROOT / "local-companion/start_launcher.py"))
        self.assertEqual(action, "--configure")
        self.assertNotIn("shell", server.subprocess.Popen.call_args.kwargs)

    def test_unknown_payload_cross_site_and_non_windows_are_denied(self):
        self.handler.headers.replace_header("Sec-Fetch-Site", "cross-site")
        self.handler.do_POST()
        self.assertEqual(self.handler._json.call_args.args[1], HTTPStatus.FORBIDDEN)
        self.handler.headers.replace_header("Sec-Fetch-Site", "same-origin")
        for payload in ({}, {"confirmed":False}, {"confirmed":True, "path":"other.exe"}):
            self.handler._read_json.return_value = payload
            self.handler.do_POST()
            self.assertEqual(self.handler._json.call_args.args[1], HTTPStatus.BAD_REQUEST)
        with patch.object(server, "os", SimpleNamespace(name="posix")):
            self.handler.do_POST()
            self.assertEqual(self.handler._json.call_args.args[1], HTTPStatus.FORBIDDEN)
        server.subprocess.Popen.assert_not_called()


if __name__ == "__main__":
    unittest.main()
