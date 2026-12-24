"""Separate Windows DPAPI vaults for fixed direct cloud providers."""
from __future__ import annotations

import os
import stat
import tempfile
from pathlib import Path
from types import MappingProxyType
from credential_vault import CredentialVaultError, WindowsDpapi, MAX_WEB_KEY_LENGTH, MAX_PROTECTED_WEB_KEY_BYTES

COMPATIBLE_CLOUD_PROVIDERS = MappingProxyType({
    "grok": "Grok",
    "deepseek": "DeepSeek",
    "qwen": "Qwen",
    "kimi": "Kimi",
    "mistral": "Mistral",
    "minimax": "MiniMax",
    "glm": "GLM",
})

def normalize_compatible_api_key(value: object) -> str:
    if (not isinstance(value, str) or len(value) > MAX_WEB_KEY_LENGTH 
            or len(value) < 12 or any(not 33 <= ord(char) <= 126 for char in value)):
        raise CredentialVaultError("Enter a valid cloud API key.")
    return value

class CompatibleCloudApiKeyVault:
    """Fixed separate current-user DPAPI record; never stores plaintext."""

    def __init__(self, provider: str) -> None:
        if provider not in COMPATIBLE_CLOUD_PROVIDERS:
            raise CredentialVaultError("Unknown cloud API provider.")
        self._provider = provider
        self._label = COMPATIBLE_CLOUD_PROVIDERS[provider]
        local_app_data = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
        self._app_root = local_app_data / "MarkellosStudyApp"
        self._directory = self._app_root / "credentials"
        self._path = self._directory / f"{provider}-direct.key.dpapi"

    @staticmethod
    def _reparse(info: os.stat_result) -> bool:
        return bool(getattr(info, "st_file_attributes", 0) & 0x400)

    def _parent_ready(self, *, create: bool = False) -> bool:
        for folder in (self._app_root, self._directory):
            if create:
                folder.mkdir(exist_ok=True)
            try:
                info = folder.lstat()
            except FileNotFoundError:
                return False
            if not stat.S_ISDIR(info.st_mode) or self._reparse(info):
                raise CredentialVaultError(f"The local {self._label} API credential folder is unavailable.")
        return True

    def _entry(self) -> os.stat_result | None:
        if not self._parent_ready():
            return None
        try:
            return self._path.lstat()
        except FileNotFoundError:
            return None

    def _regular(self, info: os.stat_result) -> None:
        if not stat.S_ISREG(info.st_mode) or self._reparse(info) or info.st_nlink != 1:
            raise CredentialVaultError(f"The local {self._label} API credential file is unavailable.")

    def exists(self) -> bool:
        info = self._entry()
        if info is None:
            return False
        self._regular(info)
        return True

    def store(self, key: str) -> None:
        key = normalize_compatible_api_key(key)
        try:
            protected = WindowsDpapi(description=f"StudyApp Local {self._label} API key").protect((self._provider + "\x00" + key).encode("ascii"))
            if not protected or len(protected) > MAX_PROTECTED_WEB_KEY_BYTES:
                raise CredentialVaultError(f"Could not protect the {self._label} API key.")
            if not self._parent_ready(create=True):
                raise CredentialVaultError(f"The local {self._label} API credential folder is unavailable.")
            existing = self._entry()
            if existing is not None:
                self._regular(existing)
            fd, name = tempfile.mkstemp(prefix=f".{self._provider}-direct-key-", suffix=".tmp", dir=self._directory)
            temporary = Path(name)
            try:
                with os.fdopen(fd, "wb") as stream:
                    stream.write(protected)
                    stream.flush()
                    os.fsync(stream.fileno())
                # Atomic replacement of this one fixed, regular credential file.
                existing = self._entry()
                if existing is not None:
                    self._regular(existing)
                os.replace(temporary, self._path)
            finally:
                temporary.unlink(missing_ok=True)
        except (OSError, UnicodeError, CredentialVaultError):
            raise CredentialVaultError(f"Could not save the protected {self._label} API key locally.") from None

    def load(self) -> str:
        try:
            info = self._entry()
            if info is None:
                raise CredentialVaultError(f"No {self._label} API key is stored.")
            self._regular(info)
            if not 0 < info.st_size <= MAX_PROTECTED_WEB_KEY_BYTES:
                raise CredentialVaultError(f"Invalid local {self._label} API credential.")
            with self._path.open("rb") as stream:
                opened = os.fstat(stream.fileno())
                self._regular(opened)
                if (opened.st_dev, opened.st_ino, opened.st_size, opened.st_mtime_ns) != (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns):
                    raise CredentialVaultError(f"Local {self._label} API credential changed.")
                protected = stream.read(MAX_PROTECTED_WEB_KEY_BYTES + 1)
            if len(protected) != info.st_size:
                raise CredentialVaultError(f"Invalid local {self._label} API credential.")
            record = WindowsDpapi(description=f"StudyApp Local {self._label} API key").unprotect(protected).decode("ascii")
            provider, separator, key = record.partition("\x00")
            if provider != self._provider or not separator:
                raise CredentialVaultError("The protected key belongs to a different API provider.")
            return normalize_compatible_api_key(key)
        except (OSError, UnicodeError, CredentialVaultError):
            raise CredentialVaultError(f"The protected {self._label} API key is unavailable.") from None

    def remove(self) -> bool:
        try:
            info = self._entry()
            if info is None:
                return False
            self._regular(info)
            self._path.unlink()
            return True
        except (OSError, CredentialVaultError):
            raise CredentialVaultError(f"Could not remove the protected {self._label} API key locally.") from None
