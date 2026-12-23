from email.message import Message
from http import HTTPStatus
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import server


class CleanupApiTests(unittest.TestCase):
    def setUp(self):
        self.handler = object.__new__(server.Handler)
        self.handler.headers = Message()
        self.handler.headers["Host"] = "127.0.0.1:8767"
        self.handler.headers["Origin"] = "http://127.0.0.1:8767"
        self.handler.headers["Sec-Fetch-Site"] = "same-origin"
        self.handler.headers["Content-Type"] = "application/json"
        self.handler._json = Mock()
        self.preview = {"sourceTag": "v1.7.4", "files": [
            {"path": "Enable Launch Button.bat", "status": "eligible"},
            {"path": "Disable Launch Button.bat", "status": "modified"},
        ]}
        patchers = [
            patch.object(server, "os", SimpleNamespace(name="nt")),
            patch.object(server, "UPDATE_HOME", "fixture"),
            patch.object(server, "CLEANUP_REVIEW", None),
            patch.object(server.legacy_cleanup, "preview", return_value=self.preview),
            patch.object(server.legacy_cleanup, "quarantine", return_value={"sourceTag":"v1.7.4","backup":"backup","files":[]}),
        ]
        for p in patchers:
            p.start()
            self.addCleanup(p.stop)

    def call(self, action, body):
        self.handler._json.reset_mock()
        self.handler._cleanup_obsolete_files("/api/local-cleanup/" + action, body)
        return self.handler._json.call_args

    def review(self):
        returned = self.call("preview", {}).args[0]
        self.assertTrue(returned["available"])
        return {"sourceTag": returned["sourceTag"], "reviewId": returned["reviewId"],
                "confirm": True, "files": ["Enable Launch Button.bat"]}

    def test_move_requires_exact_review_and_consumes_nonce(self):
        self.assertEqual(self.call("move", {}).args[1], HTTPStatus.BAD_REQUEST)
        server.legacy_cleanup.quarantine.assert_not_called()
        payload = self.review()
        self.assertEqual(self.call("move", {**payload, "files":["../other"]}).args[1], HTTPStatus.BAD_REQUEST)
        server.legacy_cleanup.quarantine.assert_not_called()
        payload = self.review()
        with patch.object(server.time, "monotonic", return_value=server.time.monotonic() + 301):
            self.assertEqual(self.call("move", payload).args[1], HTTPStatus.BAD_REQUEST)
        server.legacy_cleanup.quarantine.assert_not_called()
        payload = self.review()
        self.assertTrue(self.call("move", payload).args[0]["available"])
        server.legacy_cleanup.quarantine.assert_called_once()
        self.assertEqual(self.call("move", payload).args[1], HTTPStatus.BAD_REQUEST)
        server.legacy_cleanup.quarantine.assert_called_once()

    def test_cross_site_and_unmanaged_operations_refused(self):
        self.handler.headers.replace_header("Sec-Fetch-Site", "cross-site")
        self.assertEqual(self.call("preview", {}).args[1], HTTPStatus.FORBIDDEN)
        server.legacy_cleanup.preview.assert_not_called()
        self.handler.headers.replace_header("Sec-Fetch-Site", "same-origin")
        with patch.object(server, "UPDATE_HOME", None):
            self.assertEqual(self.call("preview", {}).args[1], HTTPStatus.FORBIDDEN)
        server.legacy_cleanup.preview.assert_not_called()


if __name__ == "__main__":
    unittest.main()
