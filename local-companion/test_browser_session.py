import unittest
import http.client
import json
from contextlib import closing
import threading
from unittest.mock import Mock, patch

from browser_session import BrowserSession, LEAVE_GRACE_SECONDS
import server


class BrowserSessionTests(unittest.TestCase):
    def setUp(self):
        self.now = 0.0
        self.expired = 0
        self.session = BrowserSession(self.expire, clock=lambda: self.now)

    def expire(self):
        self.expired += 1

    def test_initial_server_and_idle_tab_never_expire(self):
        self.now = 24 * 60 * 60
        self.assertFalse(self.session.check())
        self.session.heartbeat("one")
        self.now += 7 * 24 * 60 * 60
        self.assertFalse(self.session.check())
        self.assertEqual(self.expired, 0)

    def test_last_tab_close_expires_after_grace_and_only_once(self):
        self.session.heartbeat("one")
        self.session.leave("one")
        self.now = LEAVE_GRACE_SECONDS - 0.1
        self.assertFalse(self.session.check())
        self.now = LEAVE_GRACE_SECONDS
        self.assertTrue(self.session.check())
        self.assertFalse(self.session.check())
        self.assertFalse(self.session.heartbeat("one"))
        self.assertEqual(self.expired, 1)

    def test_refresh_or_new_tab_cancels_pending_leave(self):
        self.session.heartbeat("old")
        self.session.leave("old")
        self.now = LEAVE_GRACE_SECONDS - 1
        self.assertTrue(self.session.heartbeat("new"))
        self.now += 24 * 60 * 60
        self.assertFalse(self.session.check())

    def test_closing_one_tab_cannot_stop_another_and_unknown_leave_is_ignored(self):
        self.session.heartbeat("one")
        self.session.heartbeat("two")
        self.session.leave("one")
        self.session.leave("unknown")
        self.now = LEAVE_GRACE_SECONDS + 1
        self.assertFalse(self.session.check())
        self.session.leave("two")
        self.session.leave("two")
        self.now += LEAVE_GRACE_SECONDS
        self.assertTrue(self.session.check())

    def test_unknown_leave_does_not_stop_server_before_any_tab(self):
        self.session.leave("unknown")
        self.now = 24 * 60 * 60
        self.assertFalse(self.session.check())

    def test_stop_server_checks_origin_and_preserves_chatgpt_authorization(self):
        connection = Mock()
        connection.reserve_server_stop.side_effect = [
            server.ChatGptConnectionError("Disconnect first"), None,
        ]
        with server.StudyAppLocalServer(("127.0.0.1", 0), server.Handler) as local_server:
            port = local_server.server_address[1]
            local_server.browser_session = Mock()
            thread = threading.Thread(target=local_server.serve_forever)
            thread.start()
            try:
                with patch.object(server, "PORT", port), patch.object(server, "CONNECTION", connection), patch.object(server, "windows_features_supported", return_value=True):
                    def stop(origin):
                        with closing(http.client.HTTPConnection("127.0.0.1", port, timeout=2)) as request:
                            request.request("POST", "/api/local-session", body='{"state":"stop-server"}',
                                            headers={"Origin": origin, "Content-Type": "application/json"})
                            response = request.getresponse()
                            response.read()
                            return response.status
                    self.assertEqual(stop("https://example.org"), 403)
                    connection.reserve_server_stop.assert_not_called()
                    origin = f"http://127.0.0.1:{port}"
                    self.assertEqual(stop(origin), 400)
                    self.assertTrue(thread.is_alive())
                    self.assertEqual(stop(origin), 200)
                    thread.join(2)
                    self.assertFalse(thread.is_alive())
                    connection.remove.assert_not_called()
                    connection.close_session.assert_not_called()
            finally:
                if thread.is_alive():
                    local_server.shutdown()
                    thread.join(2)

    def test_real_loopback_endpoint_rejects_foreign_origin_and_releases_port(self):
        now = [0.0]
        closed = []
        with server.StudyAppLocalServer(("127.0.0.1", 0), server.Handler) as local_server:
            port = local_server.server_address[1]
            def expire():
                closed.append(True)
                local_server.shutdown()
            local_server.browser_session = BrowserSession(expire, clock=lambda: now[0])
            thread = threading.Thread(target=local_server.serve_forever)
            thread.start()
            try:
                with patch.object(server, "PORT", port):
                    def send(origin, state, tab_id=None):
                        connection = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
                        body = {"state": state}
                        if tab_id is not None:
                            body["tabId"] = tab_id
                        connection.request("POST", "/api/local-session", body=json.dumps(body), headers={"Origin": origin, "Content-Type": "application/json"})
                        response = connection.getresponse()
                        response.read()
                        connection.close()
                        return response.status
                    origin = f"http://127.0.0.1:{port}"
                    first = "11111111-1111-4111-8111-111111111111"
                    second = "22222222-2222-4222-8222-222222222222"
                    self.assertEqual(send("https://example.org", "leave", first), 403)
                    self.assertEqual(send(origin, "active", "bad"), 400)
                    self.assertEqual(send(origin, "active", first), 200)
                    self.assertEqual(send(origin, "active", second), 200)
                    self.assertEqual(send(origin, "leave"), 200)  # legacy UI cannot shut down
                    now[0] = 24 * 60 * 60
                    self.assertFalse(local_server.browser_session.check())
                    self.assertTrue(thread.is_alive())
                    self.assertEqual(send(origin, "leave", first), 200)
                    now[0] += LEAVE_GRACE_SECONDS + 1
                    self.assertFalse(local_server.browser_session.check())
                    self.assertEqual(send(origin, "leave", second), 200)
                    now[0] += LEAVE_GRACE_SECONDS
                    self.assertTrue(local_server.browser_session.check())
                    thread.join(2)
                    self.assertFalse(thread.is_alive())
                    self.assertEqual(closed, [True])
            finally:
                if thread.is_alive():
                    local_server.shutdown()
                    thread.join(2)
        with self.assertRaises(OSError):
            http.client.HTTPConnection("127.0.0.1", port, timeout=1).connect()


if __name__ == "__main__":
    unittest.main()
