import os
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
from tempfile import TemporaryDirectory
import sys
import types

import desktop_platform as platform
import credential_vault
from linux_secret_service import LinuxSecretService, LinuxSecretServiceError


class PlatformTests(unittest.TestCase):
    def test_linux_data_root(self):
        with patch.object(platform, "desktop_name", return_value="linux"), patch.dict(os.environ, {"XDG_DATA_HOME":"/tmp/test-studyapp-data"}):
            self.assertEqual(platform.profile_data_root(), Path("/tmp/test-studyapp-data/MarkellosStudyApp"))

    def test_linux_no_keyring_fails_closed(self):
        with patch.object(platform, "desktop_name", return_value="linux"), patch.dict(sys.modules, {"secretstorage":None}):
            vault = credential_vault.DesktopWebKeyVault()
            self.assertFalse(vault.available())
            for call in (vault.load, lambda: vault.store("synthetic-key"), vault.remove):
                with self.assertRaises(credential_vault.CredentialVaultError):
                    call()


class SecretServiceTests(unittest.TestCase):
    def test_no_unlock_or_plaintext_fallback(self):
        secretstorage = types.ModuleType("secretstorage")
        connection = Mock()
        secretstorage.dbus_init = Mock(return_value=connection)
        module = types.ModuleType("secretstorage.collection")
        collection = Mock()
        module.Collection = Mock(return_value=collection)
        service = LinuxSecretService(service="test.synthetic")
        with patch.dict(sys.modules, {"secretstorage":secretstorage, "secretstorage.collection":module}):
            collection.is_locked.return_value = True
            with self.assertRaises(LinuxSecretServiceError):
                service.store("fixture-only")
            collection.unlock.assert_not_called()
            collection.create_item.assert_not_called()
            collection.is_locked.return_value = False
            collection.search_items.return_value = []
            self.assertFalse(service.exists())
            service.store("fixture-only")
            collection.create_item.assert_called_once_with("StudyApp Local web search",
                {"application":"StudyApp Local","service":"test.synthetic"}, b"fixture-only")
            item = Mock()
            item.is_locked.return_value = False
            item.get_secret.return_value = b"fixture-only"
            collection.search_items.return_value = [item]
            self.assertEqual(service.load(), "fixture-only")
            service.store("replacement-only")
            item.set_secret.assert_called_once_with(b"replacement-only")
            self.assertTrue(service.remove())
            item.delete.assert_called_once()
            collection.search_items.return_value = [item, Mock()]
            with self.assertRaises(LinuxSecretServiceError):
                service.load()
            collection.unlock.assert_not_called()
