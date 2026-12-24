"""Keychain tests: native roundtrip only in an explicitly isolated CI keychain."""
import os
import sys
import subprocess
from pathlib import Path
import unittest
from unittest.mock import patch
import uuid

from mac_keychain import MacKeychain, MacKeychainError, _MAX_RECORD


class MacKeychainTests(unittest.TestCase):
    def test_bad_values_are_rejected_before_native_access(self):
        with patch.object(MacKeychain, "_native", side_effect=AssertionError("Must not access native store")):
            for service in ("", "bad service", "x" * 129, "μ"):
                with self.assertRaises(MacKeychainError):
                    MacKeychain(service=service)
            vault = MacKeychain(service="studyapp.test")
            for value in ("", "x" * (_MAX_RECORD + 1), "μ" * ((_MAX_RECORD // 2) + 1)):
                with self.assertRaises(MacKeychainError) as failure:
                    vault.store(value)
                self.assertNotIn(value[:100] or "synthetic-secret", str(failure.exception))

    @unittest.skipIf(sys.platform == "darwin", "Non-macOS fail-closed regression")
    def test_non_mac_platform_has_no_plaintext_fallback(self):
        vault = MacKeychain(service="studyapp.test")
        for action in (vault.exists, vault.load, vault.remove, lambda: vault.store("synthetic-secret")):
            with self.assertRaises(MacKeychainError) as failure:
                action()
            self.assertNotIn("synthetic-secret", str(failure.exception))

    @unittest.skipUnless(sys.platform == "darwin" and os.environ.get("STUDYAPP_MAC_TEST_KEYCHAIN") == "1",
                         "Requires isolated disposable macOS Keychain")
    def test_native_roundtrip_replace_and_service_isolation(self):
        suffix = uuid.uuid4().hex
        first = MacKeychain(service="studyapp.fixture.a." + suffix)
        second = MacKeychain(service="studyapp.fixture.b." + suffix)
        try:
            self.assertFalse(first.exists())
            self.assertFalse(first.remove())
            with self.assertRaises(MacKeychainError):
                first.load()
            first.store("synthetic-record-α")
            second.store("separate-fixture")
            self.assertTrue(first.exists())
            self.assertEqual(MacKeychain(service="studyapp.fixture.a." + suffix).load(), "synthetic-record-α")
            first.store("synthetic-replacement")
            self.assertEqual(first.load(), "synthetic-replacement")
            self.assertEqual(second.load(), "separate-fixture")
            self.assertTrue(first.remove())
            self.assertFalse(first.exists())
            self.assertEqual(second.load(), "separate-fixture")
        finally:
            first.remove()
            second.remove()

    @unittest.skipUnless(sys.platform == "darwin" and os.environ.get("STUDYAPP_MAC_TEST_KEYCHAIN") == "1",
                         "Requires isolated disposable macOS Keychain")
    def test_locked_native_keychain_fails_closed(self):
        path = Path(os.environ["STUDYAPP_MAC_TEST_KEYCHAIN_PATH"])
        self.assertEqual(path.parent, Path.home() / "Library" / "Keychains")
        self.assertTrue(path.name.startswith("studyapp-ci-"))
        vault = MacKeychain(service="studyapp.fixture.lock." + uuid.uuid4().hex)
        vault.store("synthetic-lock-record")
        try:
            subprocess.run(["/usr/bin/security", "lock-keychain", str(path)], check=True)
            with self.assertRaises(MacKeychainError) as failure:
                vault.load()
            self.assertNotIn("synthetic-lock-record", str(failure.exception))
        finally:
            subprocess.run(["/usr/bin/security", "unlock-keychain", "-p", "isolated-ci-fixture-password", str(path)], check=True)
            vault.remove()
