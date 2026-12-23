import hashlib
import unittest
from unittest.mock import patch
from pathlib import Path
from urllib.request import Request

import writer_plugin as plugin


def release(tag="v0.1.0-alpha.8", content=b"synthetic unsigned setup"):
    digest = hashlib.sha256(content).hexdigest()
    assets = [{"name": name, "browser_download_url": plugin.official_url(tag, name),
               "state": "uploaded", "size": len(content) if name == plugin.SETUP else 100,
               "digest": "sha256:" + digest} for name in (plugin.SETUP, plugin.SUMS)]
    return {"tag_name": tag, "draft": False, "published_at": "2026-01-01",
            "prerelease": "-alpha." in tag, "assets": assets}


class PluginReleaseTests(unittest.TestCase):
    def test_select_latest_valid_release_and_no_fallback(self):
        older, newer = release("v0.1.0-alpha.7"), release()
        draft = {**release("v0.1.0-alpha.9"), "draft": True}
        self.assertEqual(plugin.select_release([draft, older, newer]).tag, newer["tag_name"])
        newer["assets"][0]["browser_download_url"] = "https://evil.example/Writer-Translator-Setup.exe"
        with self.assertRaises(plugin.UpdateError):
            plugin.select_release([older, newer])
        self.assertIsNone(plugin.select_release([draft]))
        for bad in (None, {}, [newer, newer]):
            with self.assertRaises(plugin.UpdateError):
                plugin.select_release(bad)

    def test_no_metadata_digest_or_mismatched_checksum(self):
        item = release()
        item["assets"][0]["digest"] = None
        with self.assertRaises(plugin.UpdateError):
            plugin.select_release([item])
        selected = plugin.select_release([release()])
        with patch.object(plugin, "fetch", return_value=b"0" * 64 + b"  Writer-Translator-Setup.exe\n"):
            with self.assertRaises(plugin.UpdateError):
                plugin.verify_checksum(selected)
        with patch.object(plugin, "fetch", return_value=(selected.digest + "  Writer-Translator-Setup.exe\n").encode()):
            plugin.verify_checksum(selected)

    def test_redirect_is_exact_official_https_host(self):
        redirect = plugin.ReleaseRedirect()
        request = Request(plugin.official_url("v0.1.0-alpha.8", plugin.SETUP))
        for url in ("http://release-assets.githubusercontent.com/file", "https://evil.example/file",
                    "https://release-assets.githubusercontent.com.evil.example/file"):
            with self.assertRaises(plugin.UpdateError):
                redirect.redirect_request(request, None, 302, "", {}, url)

    def test_install_checks_chosen_digest_and_size_before_exec(self):
        content = b"synthetic unsigned setup"
        selected = plugin.select_release([release(content=content)])
        def fetch(url, limit, destination=None):
            if destination is None:
                return (selected.digest + "  Writer-Translator-Setup.exe\n").encode()
            destination.write(content)
            return selected.digest, len(content)
        installer = plugin.Installer()
        with patch.object(plugin, "windows_supported", return_value=True), patch.object(plugin, "latest_release", return_value=selected), patch.object(plugin, "fetch", side_effect=fetch), patch.object(plugin.subprocess, "Popen") as launch:
            with self.assertRaises(plugin.UpdateError):
                installer.open_setup(selected.tag, "0" * 64)
            launch.assert_not_called()
            launch.return_value.wait.return_value = 0
            launch.return_value.poll.return_value = None
            installer.open_setup(selected.tag, selected.digest)
            self.assertEqual(Path(launch.call_args.args[0][0]).name, plugin.SETUP)
            self.assertFalse(launch.call_args.kwargs["shell"])
            with self.assertRaises(plugin.UpdateError):
                installer.open_setup(selected.tag, selected.digest)
            launch.assert_called_once()

    def test_bad_installer_never_executes(self):
        selected = plugin.select_release([release()])
        with patch.object(plugin, "windows_supported", return_value=True), patch.object(plugin, "latest_release", return_value=selected), patch.object(plugin, "verify_checksum"), patch.object(plugin, "fetch", return_value=("0"*64, selected.size)), patch.object(plugin.subprocess, "Popen") as launch:
            with self.assertRaises(plugin.UpdateError):
                plugin.Installer().open_setup(selected.tag, selected.digest)
            launch.assert_not_called()


if __name__ == "__main__":
    unittest.main()
