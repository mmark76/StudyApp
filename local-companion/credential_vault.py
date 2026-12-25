"""Windows-user-scoped encrypted storage for the StudyApp Local connection."""
from __future__ import annotations

import ctypes
import os
import stat
import tempfile
from ctypes import wintypes
from pathlib import Path


class CredentialVaultError(RuntimeError):
    """A safe-to-display failure that never contains credential material."""


class _DataBlob(ctypes.Structure):
    _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_byte))]


class WindowsDpapi:
    """Minimal dependency-free Windows DPAPI wrapper for one current user."""

    _UI_FORBIDDEN = 0x1

    def __init__(self, *, description: str = "StudyApp Local ChatGPT connection") -> None:
        if os.name != "nt":
            raise CredentialVaultError("The StudyApp Local ChatGPT connection is available only on Windows.")
        self._description = description
        self._crypt32 = ctypes.WinDLL("Crypt32", use_last_error=True)
        self._kernel32 = ctypes.WinDLL("Kernel32", use_last_error=True)
        self._crypt32.CryptProtectData.argtypes = [ctypes.POINTER(_DataBlob), wintypes.LPCWSTR, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(_DataBlob)]
        self._crypt32.CryptProtectData.restype = wintypes.BOOL
        self._crypt32.CryptUnprotectData.argtypes = [ctypes.POINTER(_DataBlob), ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(_DataBlob)]
        self._crypt32.CryptUnprotectData.restype = wintypes.BOOL
        self._kernel32.LocalFree.argtypes = [ctypes.c_void_p]
        self._kernel32.LocalFree.restype = ctypes.c_void_p

    @staticmethod
    def _input(value: bytes) -> tuple[_DataBlob, ctypes.Array[ctypes.c_byte]]:
        buffer = (ctypes.c_byte * len(value)).from_buffer_copy(value)
        return _DataBlob(len(value), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_byte))), buffer

    def _output(self, value: _DataBlob) -> bytes:
        try:
            return ctypes.string_at(value.pbData, value.cbData)
        finally:
            if value.pbData:
                self._kernel32.LocalFree(value.pbData)

    def protect(self, value: bytes) -> bytes:
        source, _buffer = self._input(value)
        output = _DataBlob()
        if not self._crypt32.CryptProtectData(ctypes.byref(source), self._description, None, None, None, self._UI_FORBIDDEN, ctypes.byref(output)):
            raise CredentialVaultError("Windows could not protect the ChatGPT connection.")
        return self._output(output)

    def unprotect(self, value: bytes) -> bytes:
        source, _buffer = self._input(value)
        output = _DataBlob()
        if not self._crypt32.CryptUnprotectData(ctypes.byref(source), None, None, None, None, self._UI_FORBIDDEN, ctypes.byref(output)):
            raise CredentialVaultError("Windows could not open the protected ChatGPT connection.")
        return self._output(output)


class CredentialVault:
    """Stores only a DPAPI blob under the current Windows user's local profile."""

    def __init__(self) -> None:
        local_app_data = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
        self._path = local_app_data / "MarkellosStudyApp" / "credentials" / "chatgpt-plan.connection.dpapi"

    def exists(self) -> bool:
        return self._path.is_file()

    def store(self, record: str) -> None:
        protected = WindowsDpapi().protect(record.encode("utf-8"))
        self._path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self._path.with_suffix(".tmp")
        try:
            temporary.write_bytes(protected)
            os.replace(temporary, self._path)
        except OSError as error:
            temporary.unlink(missing_ok=True)
            raise CredentialVaultError("The protected ChatGPT connection could not be saved locally.") from error

    def load(self) -> str:
        if not self._path.is_file():
            raise CredentialVaultError("No ChatGPT connection is stored for this Windows user.")
        try:
            return WindowsDpapi().unprotect(self._path.read_bytes()).decode("utf-8")
        except (OSError, UnicodeDecodeError, CredentialVaultError) as error:
            raise CredentialVaultError("The stored ChatGPT connection is unavailable.") from error

    def remove(self) -> bool:
        existed = self._path.is_file()
        try:
            self._path.unlink(missing_ok=True)
        except OSError as error:
            raise CredentialVaultError("The protected ChatGPT connection could not be removed locally.") from error
        return existed


MAX_WEB_KEY_LENGTH = 4096
MAX_PROTECTED_WEB_KEY_BYTES = 64 * 1024


def normalize_web_key(value: object) -> str:
    """Bearer keys are bounded printable ASCII; trim only surrounding whitespace."""
    if not isinstance(value, str) or len(value) > MAX_WEB_KEY_LENGTH + 16:
        raise CredentialVaultError("Enter a valid Ollama web-search API key.")
    normalized = value.strip()
    if not normalized or len(normalized) > MAX_WEB_KEY_LENGTH or any(not 33 <= ord(char) <= 126 for char in normalized):
        raise CredentialVaultError("Enter a valid Ollama web-search API key.")
    return normalized


class OllamaWebKeyVault:
    """Fixed separate current-user DPAPI record; never stores plaintext."""

    def __init__(self, provider: str = "ollama") -> None:
        if provider not in ("ollama", "tavily", "exa", "brave"):
            raise CredentialVaultError("Unknown web-search provider.")
        self._provider = provider
        self._label = {"ollama": "Ollama", "tavily": "Tavily", "exa": "Exa", "brave": "Brave"}[provider]
        local_app_data = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
        self._app_root = local_app_data / "MarkellosStudyApp"
        self._directory = self._app_root / "credentials"
        self._path = self._directory / f"{provider}-web-search.key.dpapi"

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
                raise CredentialVaultError(f"The local {self._label} credential folder is unavailable.")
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
            raise CredentialVaultError(f"The local {self._label} credential file is unavailable.")

    def exists(self) -> bool:
        return self._entry() is not None

    def store(self, key: str) -> None:
        key = normalize_web_key(key)
        try:
            protected = WindowsDpapi(description=f"StudyApp Local {self._label} web-search key").protect(key.encode("ascii"))
            if not protected or len(protected) > MAX_PROTECTED_WEB_KEY_BYTES:
                raise CredentialVaultError(f"Could not protect the {self._label} web-search key.")
            if not self._parent_ready(create=True):
                raise CredentialVaultError(f"The local {self._label} credential folder is unavailable.")
            existing = self._entry()
            if existing is not None:
                self._regular(existing)
            fd, name = tempfile.mkstemp(prefix=f".{self._provider}-web-key-", suffix=".tmp", dir=self._directory)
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
            raise CredentialVaultError(f"Could not save the protected {self._label} web-search key locally.") from None

    def load(self) -> str:
        try:
            info = self._entry()
            if info is None:
                raise CredentialVaultError(f"No {self._label} web-search key is stored.")
            self._regular(info)
            if not 0 < info.st_size <= MAX_PROTECTED_WEB_KEY_BYTES:
                raise CredentialVaultError(f"Invalid local {self._label} credential.")
            with self._path.open("rb") as stream:
                opened = os.fstat(stream.fileno())
                self._regular(opened)
                if (opened.st_dev, opened.st_ino, opened.st_size, opened.st_mtime_ns) != (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns):
                    raise CredentialVaultError(f"Local {self._label} credential changed.")
                protected = stream.read(MAX_PROTECTED_WEB_KEY_BYTES + 1)
            if len(protected) != info.st_size:
                raise CredentialVaultError(f"Invalid local {self._label} credential.")
            key = WindowsDpapi(description=f"StudyApp Local {self._label} web-search key").unprotect(protected).decode("ascii")
            return normalize_web_key(key)
        except (OSError, UnicodeError, CredentialVaultError):
            raise CredentialVaultError(f"The protected {self._label} web-search key is unavailable.") from None

    def remove(self) -> bool:
        try:
            info = self._entry()
            if info is None:
                return False
            self._regular(info)
            self._path.unlink()
            return True
        except (OSError, CredentialVaultError):
            raise CredentialVaultError(f"Could not remove the protected {self._label} web-search key locally.") from None

def normalize_openai_api_key(value: object) -> str:
    if (not isinstance(value, str) or len(value) > MAX_WEB_KEY_LENGTH or not value.startswith("sk-")
            or len(value) < 12 or any(not 33 <= ord(char) <= 126 for char in value)):
        raise CredentialVaultError("Enter a valid OpenAI API key.")
    return value


class OpenAiApiKeyVault:
    """Fixed separate current-user DPAPI record; never stores plaintext."""

    def __init__(self) -> None:
        local_app_data = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
        self._app_root = local_app_data / "MarkellosStudyApp"
        self._directory = self._app_root / "credentials"
        self._path = self._directory / "openai-direct.key.dpapi"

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
                raise CredentialVaultError("The local OpenAI API credential folder is unavailable.")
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
            raise CredentialVaultError("The local OpenAI API credential file is unavailable.")

    def exists(self) -> bool:
        return self._entry() is not None

    def store(self, key: str) -> None:
        key = normalize_openai_api_key(key)
        try:
            protected = WindowsDpapi(description="StudyApp Local OpenAI API key").protect(key.encode("ascii"))
            if not protected or len(protected) > MAX_PROTECTED_WEB_KEY_BYTES:
                raise CredentialVaultError("Could not protect the OpenAI API key.")
            if not self._parent_ready(create=True):
                raise CredentialVaultError("The local OpenAI API credential folder is unavailable.")
            existing = self._entry()
            if existing is not None:
                self._regular(existing)
            fd, name = tempfile.mkstemp(prefix=".ollama-web-key-", suffix=".tmp", dir=self._directory)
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
            raise CredentialVaultError("Could not save the protected OpenAI API key locally.") from None

    def load(self) -> str:
        try:
            info = self._entry()
            if info is None:
                raise CredentialVaultError("No OpenAI API key is stored.")
            self._regular(info)
            if not 0 < info.st_size <= MAX_PROTECTED_WEB_KEY_BYTES:
                raise CredentialVaultError("Invalid local OpenAI API credential.")
            with self._path.open("rb") as stream:
                opened = os.fstat(stream.fileno())
                self._regular(opened)
                if (opened.st_dev, opened.st_ino, opened.st_size, opened.st_mtime_ns) != (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns):
                    raise CredentialVaultError("Local OpenAI API credential changed.")
                protected = stream.read(MAX_PROTECTED_WEB_KEY_BYTES + 1)
            if len(protected) != info.st_size:
                raise CredentialVaultError("Invalid local OpenAI API credential.")
            key = WindowsDpapi(description="StudyApp Local OpenAI API key").unprotect(protected).decode("ascii")
            return normalize_openai_api_key(key)
        except (OSError, UnicodeError, CredentialVaultError):
            raise CredentialVaultError("The protected OpenAI API key is unavailable.") from None

    def remove(self) -> bool:
        try:
            info = self._entry()
            if info is None:
                return False
            self._regular(info)
            self._path.unlink()
            return True
        except (OSError, CredentialVaultError):
            raise CredentialVaultError("Could not remove the protected OpenAI API key locally.") from None

def normalize_claude_api_key(value: object) -> str:
    if (not isinstance(value, str) or len(value) > MAX_WEB_KEY_LENGTH or not value.startswith("sk-ant-")
            or len(value) < 12 or any(not 33 <= ord(char) <= 126 for char in value)):
        raise CredentialVaultError("Enter a valid Claude API key.")
    return value

class ClaudeApiKeyVault:
    """Fixed separate current-user DPAPI record; never stores plaintext."""

    def __init__(self) -> None:
        local_app_data = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
        self._app_root = local_app_data / "MarkellosStudyApp"
        self._directory = self._app_root / "credentials"
        self._path = self._directory / "claude-direct.key.dpapi"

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
                raise CredentialVaultError("The local Claude API credential folder is unavailable.")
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
            raise CredentialVaultError("The local Claude API credential file is unavailable.")

    def exists(self) -> bool:
        return self._entry() is not None

    def store(self, key: str) -> None:
        key = normalize_claude_api_key(key)
        try:
            protected = WindowsDpapi(description="StudyApp Local Claude API key").protect(key.encode("ascii"))
            if not protected or len(protected) > MAX_PROTECTED_WEB_KEY_BYTES:
                raise CredentialVaultError("Could not protect the Claude API key.")
            if not self._parent_ready(create=True):
                raise CredentialVaultError("The local Claude API credential folder is unavailable.")
            existing = self._entry()
            if existing is not None:
                self._regular(existing)
            fd, name = tempfile.mkstemp(prefix=".claude-direct-key-", suffix=".tmp", dir=self._directory)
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
            raise CredentialVaultError("Could not save the protected Claude API key locally.") from None

    def load(self) -> str:
        try:
            info = self._entry()
            if info is None:
                raise CredentialVaultError("No Claude API key is stored.")
            self._regular(info)
            if not 0 < info.st_size <= MAX_PROTECTED_WEB_KEY_BYTES:
                raise CredentialVaultError("Invalid local Claude API credential.")
            with self._path.open("rb") as stream:
                opened = os.fstat(stream.fileno())
                self._regular(opened)
                if (opened.st_dev, opened.st_ino, opened.st_size, opened.st_mtime_ns) != (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns):
                    raise CredentialVaultError("Local Claude API credential changed.")
                protected = stream.read(MAX_PROTECTED_WEB_KEY_BYTES + 1)
            if len(protected) != info.st_size:
                raise CredentialVaultError("Invalid local Claude API credential.")
            key = WindowsDpapi(description="StudyApp Local Claude API key").unprotect(protected).decode("ascii")
            return normalize_claude_api_key(key)
        except (OSError, UnicodeError, CredentialVaultError):
            raise CredentialVaultError("The protected Claude API key is unavailable.") from None

    def remove(self) -> bool:
        try:
            info = self._entry()
            if info is None:
                return False
            self._regular(info)
            self._path.unlink()
            return True
        except (OSError, CredentialVaultError):
            raise CredentialVaultError("Could not remove the protected Claude API key locally.") from None

def normalize_gemini_api_key(value: object) -> str:
    if (not isinstance(value, str) or len(value) > MAX_WEB_KEY_LENGTH 
            or len(value) < 12 or any(not 33 <= ord(char) <= 126 for char in value)):
        raise CredentialVaultError("Enter a valid Gemini API key.")
    return value

class GeminiApiKeyVault:
    """Fixed separate current-user DPAPI record; never stores plaintext."""

    def __init__(self) -> None:
        local_app_data = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
        self._app_root = local_app_data / "MarkellosStudyApp"
        self._directory = self._app_root / "credentials"
        self._path = self._directory / "gemini-direct.key.dpapi"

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
                raise CredentialVaultError("The local Gemini API credential folder is unavailable.")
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
            raise CredentialVaultError("The local Gemini API credential file is unavailable.")

    def exists(self) -> bool:
        return self._entry() is not None

    def store(self, key: str) -> None:
        key = normalize_gemini_api_key(key)
        try:
            protected = WindowsDpapi(description="StudyApp Local Gemini API key").protect(key.encode("ascii"))
            if not protected or len(protected) > MAX_PROTECTED_WEB_KEY_BYTES:
                raise CredentialVaultError("Could not protect the Gemini API key.")
            if not self._parent_ready(create=True):
                raise CredentialVaultError("The local Gemini API credential folder is unavailable.")
            existing = self._entry()
            if existing is not None:
                self._regular(existing)
            fd, name = tempfile.mkstemp(prefix=".gemini-direct-key-", suffix=".tmp", dir=self._directory)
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
            raise CredentialVaultError("Could not save the protected Gemini API key locally.") from None

    def load(self) -> str:
        try:
            info = self._entry()
            if info is None:
                raise CredentialVaultError("No Gemini API key is stored.")
            self._regular(info)
            if not 0 < info.st_size <= MAX_PROTECTED_WEB_KEY_BYTES:
                raise CredentialVaultError("Invalid local Gemini API credential.")
            with self._path.open("rb") as stream:
                opened = os.fstat(stream.fileno())
                self._regular(opened)
                if (opened.st_dev, opened.st_ino, opened.st_size, opened.st_mtime_ns) != (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns):
                    raise CredentialVaultError("Local Gemini API credential changed.")
                protected = stream.read(MAX_PROTECTED_WEB_KEY_BYTES + 1)
            if len(protected) != info.st_size:
                raise CredentialVaultError("Invalid local Gemini API credential.")
            key = WindowsDpapi(description="StudyApp Local Gemini API key").unprotect(protected).decode("ascii")
            return normalize_gemini_api_key(key)
        except (OSError, UnicodeError, CredentialVaultError):
            raise CredentialVaultError("The protected Gemini API key is unavailable.") from None

    def remove(self) -> bool:
        try:
            info = self._entry()
            if info is None:
                return False
            self._regular(info)
            self._path.unlink()
            return True
        except (OSError, CredentialVaultError):
            raise CredentialVaultError("Could not remove the protected Gemini API key locally.") from None

class DesktopWebKeyVault:
    """Linux Secret Service or macOS Keychain; no local plaintext storage."""
    def __init__(self, provider="ollama"):
        if provider not in {"ollama", "tavily", "exa", "brave"}:
            raise CredentialVaultError("Unknown web-search provider.")
        self.SERVICE = f"com.markellosecosystem.studyapp.{provider}-web-search"

    def _native(self):
        from desktop_platform import desktop_name
        try:
            if desktop_name() == "linux":
                from linux_secret_service import LinuxSecretService
                return LinuxSecretService(service=self.SERVICE)
            if desktop_name() == "macos":
                from mac_keychain import MacKeychain
                return MacKeychain(service=self.SERVICE)
        except (ImportError, RuntimeError, OSError):
            pass
        raise CredentialVaultError("The desktop keyring is unavailable.")

    def _call(self, method, *args):
        try:
            return getattr(self._native(), method)(*args)
        except (RuntimeError, OSError, UnicodeError):
            raise CredentialVaultError("The desktop keyring operation could not be completed.") from None

    def available(self) -> bool:
        try:
            self.exists()
            return True
        except CredentialVaultError:
            return False

    def exists(self) -> bool:
        return bool(self._call("exists"))

    def store(self, key: str) -> None:
        self._call("store", normalize_web_key(key))

    def load(self) -> str:
        return normalize_web_key(self._call("load"))

    def remove(self) -> bool:
        return bool(self._call("remove"))


def create_web_key_vault(provider="ollama"):
    return OllamaWebKeyVault(provider) if os.name == "nt" else DesktopWebKeyVault(provider)



class MoodleConnectionVault:
    """Fixed separate current-user DPAPI record; never stores plaintext."""

    def __init__(self) -> None:
        local_app_data = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
        self._app_root = local_app_data / "MarkellosStudyApp"
        self._directory = self._app_root / "credentials"
        self._path = self._directory / "moodle.connection.dpapi"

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
                raise CredentialVaultError("The local Moodle credential folder is unavailable.")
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
            raise CredentialVaultError("The local Moodle credential file is unavailable.")

    def exists(self) -> bool:
        info = self._entry()
        if info is None:
            return False
        self._regular(info)
        return True

    def store(self, record: str) -> None:
        if not isinstance(record, str) or not 1 <= len(record) <= 10000:
            raise CredentialVaultError("Invalid Moodle connection record.")
        try:
            protected = WindowsDpapi(description="StudyApp Local Moodle connection").protect(("moodle\x00" + record).encode("utf-8"))
            if not protected or len(protected) > MAX_PROTECTED_WEB_KEY_BYTES:
                raise CredentialVaultError("Could not protect the Moodle connection.")
            if not self._parent_ready(create=True):
                raise CredentialVaultError("The local Moodle credential folder is unavailable.")
            existing = self._entry()
            if existing is not None:
                self._regular(existing)
            fd, name = tempfile.mkstemp(prefix=".moodle-connection-", suffix=".tmp", dir=self._directory)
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
            raise CredentialVaultError("Could not save the protected Moodle connection locally.") from None

    def load(self) -> str:
        try:
            info = self._entry()
            if info is None:
                raise CredentialVaultError("No Moodle connection is stored.")
            self._regular(info)
            if not 0 < info.st_size <= MAX_PROTECTED_WEB_KEY_BYTES:
                raise CredentialVaultError("Invalid local Moodle credential.")
            with self._path.open("rb") as stream:
                opened = os.fstat(stream.fileno())
                self._regular(opened)
                if (opened.st_dev, opened.st_ino, opened.st_size, opened.st_mtime_ns) != (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns):
                    raise CredentialVaultError("Local Moodle credential changed.")
                protected = stream.read(MAX_PROTECTED_WEB_KEY_BYTES + 1)
            if len(protected) != info.st_size:
                raise CredentialVaultError("Invalid local Moodle credential.")
            record = WindowsDpapi(description="StudyApp Local Moodle connection").unprotect(protected).decode("utf-8")
            prefix, separator, value = record.partition("\x00")
            if prefix != "moodle" or not separator or not 1 <= len(value) <= 10000:
                raise CredentialVaultError("Invalid Moodle connection record.")
            return value
        except (OSError, UnicodeError, CredentialVaultError):
            raise CredentialVaultError("The protected Moodle connection is unavailable.") from None

    def remove(self) -> bool:
        try:
            info = self._entry()
            if info is None:
                return False
            self._regular(info)
            self._path.unlink()
            return True
        except (OSError, CredentialVaultError):
            raise CredentialVaultError("Could not remove the protected Moodle connection locally.") from None

