"""Optional ordinary chat archive in a local StudyApp data folder, enabled by default."""
from __future__ import annotations

import ctypes
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import tempfile
from threading import RLock
import uuid
from desktop_platform import posix_documents_folder, desktop_name, open_posix_folder

SCHEMA = "studyapp-chat-history-v1"
CONFIG_SCHEMA = "studyapp-chat-history-settings-v1"
MAX_BYTES = 4 * 1024 * 1024
MAX_TURNS = 200
ID = re.compile(r"[a-f0-9]{32}")
SCOPE = re.compile(r"(?:ollama|lm-studio|chatgpt:[a-f0-9]{64})")


class HistoryError(Exception):
    pass


def documents_folder() -> Path:
    """Resolve Windows Documents Known Folder, including redirection."""
    if os.name != "nt":
        return posix_documents_folder()
    class GUID(ctypes.Structure):
        _fields_ = [("data1", ctypes.c_uint32), ("data2", ctypes.c_uint16),
                    ("data3", ctypes.c_uint16), ("data4", ctypes.c_ubyte * 8)]
    folder_id = GUID.from_buffer_copy(uuid.UUID("FDD39AD0-238F-46AF-ADB4-6C85480369C7").bytes_le)
    result = ctypes.c_void_p()
    shell = ctypes.windll.shell32
    shell.SHGetKnownFolderPath.argtypes = [ctypes.POINTER(GUID), ctypes.c_uint32, ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p)]
    shell.SHGetKnownFolderPath.restype = ctypes.c_long
    if shell.SHGetKnownFolderPath(ctypes.byref(folder_id), 0, None, ctypes.byref(result)) != 0:
        raise HistoryError("Windows Documents folder could not be found.")
    try:
        if not result.value:
            raise HistoryError("Windows Documents folder could not be found.")
        return Path(ctypes.wstring_at(result.value))
    finally:
        ctypes.windll.ole32.CoTaskMemFree(result)


def safe_entry(path: Path, directory: bool, missing: bool = False):
    try:
        info = path.lstat()
    except FileNotFoundError:
        if missing:
            return False
        raise HistoryError("The history folder is not available.") from None
    if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400:
        raise HistoryError("Linked or redirected managed history files are not allowed.")
    if not (stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode)):
        raise HistoryError("The history location has an unexpected file type.")
    return True


def read_json(path: Path, limit: int):
    if not safe_entry(path, False, missing=True):
        return None
    with path.open("rb") as source:
        raw = source.read(limit + 1)
    if len(raw) > limit:
        raise HistoryError("History storage exceeds its size limit.")
    try:
        return json.loads(raw)
    except (ValueError, UnicodeError):
        raise HistoryError("History data is not a valid StudyApp file; it was not changed.") from None


def write_json(path: Path, value, limit: int):
    data = json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")
    if len(data) > limit:
        raise HistoryError("Local chat history is full. Delete or move the saved history first.")
    safe_entry(path, False, missing=True)
    fd, name = tempfile.mkstemp(prefix=".studyapp-history-", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as target:
            target.write(data)
            target.flush()
            os.fsync(target.fileno())
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def scope_for(provider, connection_id, current_connection_id):
    if provider in ("ollama", "lm-studio") and connection_id is None:
        return provider
    if provider == "chatgpt" and isinstance(connection_id, str) and connection_id and len(connection_id) <= 128 and connection_id == current_connection_id:
        # Match the exact active connection, never account credentials or account labels.
        return "chatgpt:" + hashlib.sha256(connection_id.encode("utf-8")).hexdigest()
    raise HistoryError("The requested chat history connection is not active.")


def valid_turn(turn):
    return (isinstance(turn, dict) and set(turn) == {"id", "scope", "question", "answer"}
            and isinstance(turn["id"], str) and ID.fullmatch(turn["id"])
            and isinstance(turn["scope"], str) and SCOPE.fullmatch(turn["scope"])
            and isinstance(turn["question"], str) and 0 < len(turn["question"]) <= 12_000 and turn["question"].strip()
            and isinstance(turn["answer"], str) and 0 < len(turn["answer"]) <= 60_000 and turn["answer"].strip())


class ChatHistory:
    def __init__(self, config_dir: Path, default_folder=documents_folder):
        self.config_dir = config_dir
        self.default_folder = default_folder
        self.lock = RLock()

    def _config(self):
        if not safe_entry(self.config_dir, True, missing=True):
            stored = None
        else:
            stored = read_json(self.config_dir / "chat-history-settings.json", 16_384)
        if stored is None:
            return {"schema": CONFIG_SCHEMA, "enabled": True, "baseFolder": str(self.default_folder()), "generation": "0"*32}
        if (not isinstance(stored, dict) or set(stored) != {"schema", "enabled", "baseFolder", "generation"}
                or stored["schema"] != CONFIG_SCHEMA or type(stored["enabled"]) is not bool
                or not isinstance(stored["baseFolder"], str) or not isinstance(stored["generation"], str)
                or not ID.fullmatch(stored["generation"])):
            raise HistoryError("Local chat history settings are invalid.")
        return stored

    def _save_config(self, config):
        if not safe_entry(self.config_dir, True, missing=True):
            self.config_dir.mkdir(parents=True, exist_ok=True)
        safe_entry(self.config_dir, True)
        write_json(self.config_dir / "chat-history-settings.json", config, 16_384)

    @staticmethod
    def _base(value):
        if not isinstance(value, str) or not value.strip() or len(value) > 1024 or "\x00" in value or value.startswith(("\\", "//")):
            raise HistoryError("Choose an existing local folder.")
        path = Path(value)
        if not path.is_absolute():
            raise HistoryError("Choose an absolute existing folder.")
        try:
            path = path.resolve(strict=True)
        except (OSError, RuntimeError, ValueError):
            raise HistoryError("Choose an existing local folder.") from None
        if not path.is_dir() or str(path).startswith(("\\", "//")):
            raise HistoryError("Choose an existing local folder.")
        return path

    def _directory(self, config, create=False):
        root = self._base(config["baseFolder"])
        for name in ("StudyApp", "Chat History"):
            root = root / name
            if not safe_entry(root, True, missing=True):
                if not create:
                    return None
                root.mkdir(exist_ok=True)
                safe_entry(root, True)
        return root

    def _turns(self, directory):
        if directory is None:
            return []
        data = read_json(directory / "chat-history.json", MAX_BYTES)
        if data is None:
            return []
        if (not isinstance(data, dict) or set(data) != {"schema", "turns"} or data["schema"] != SCHEMA
                or not isinstance(data["turns"], list) or len(data["turns"]) > MAX_TURNS
                or not all(valid_turn(turn) for turn in data["turns"])
                or len({turn["id"] for turn in data["turns"]}) != len(data["turns"])):
            raise HistoryError("History data is not a valid StudyApp file; it was not changed.")
        return data["turns"]

    def _status(self, config):
        return {"enabled": config["enabled"], "baseFolder": config["baseFolder"],
                "folder": str(Path(config["baseFolder"]) / "StudyApp" / "Chat History"),
                "generation": config["generation"]}

    def status(self):
        with self.lock:
            return self._status(self._config())

    def configure(self, body):
        if body.get("confirmed") is not True or type(body.get("enabled")) is not bool:
            raise HistoryError("Confirm the local history preference.")
        with self.lock:
            config = self._config()
            requested = body.get("baseFolder", config["baseFolder"])
            # Disabling must work even when the previously selected drive is unavailable.
            root = config["baseFolder"] if not body["enabled"] and requested == config["baseFolder"] else str(self._base(requested))
            updated = {"schema": CONFIG_SCHEMA, "enabled": body["enabled"], "baseFolder": root, "generation": uuid.uuid4().hex}
            if updated["enabled"]:
                self._turns(self._directory(updated, create=True))
            self._save_config(updated)
            return self._status(updated)

    def read(self, body, current_connection_id):
        scope = scope_for(body.get("provider"), body.get("connectionId"), current_connection_id)
        with self.lock:
            config = self._config()
            if not config["enabled"]:
                return {"generation": config["generation"], "turns": []}
            turns = self._turns(self._directory(config))
            return {"generation": config["generation"], "turns": [
                {key: turn[key] for key in ("id", "question", "answer")} for turn in turns if turn["scope"] == scope]}

    def append(self, body, current_connection_id):
        scope = scope_for(body.get("provider"), body.get("connectionId"), current_connection_id)
        turn = {key: body.get(key) for key in ("id", "question", "answer")}
        turn["scope"] = scope
        if not valid_turn(turn):
            raise HistoryError("The completed conversation pair exceeds supported history limits.")
        with self.lock:
            config = self._config()
            if not config["enabled"] or body.get("generation") != config["generation"]:
                return {"saved": False}
            directory = self._directory(config, create=True)
            turns = self._turns(directory)
            existing = next((item for item in turns if item["id"] == turn["id"]), None)
            if existing is not None:
                if existing != turn:
                    raise HistoryError("A history identifier conflict occurred.")
                return {"saved": True}
            if len(turns) >= MAX_TURNS:
                raise HistoryError("Local chat history is full. Delete or move saved history first.")
            write_json(directory / "chat-history.json", {"schema": SCHEMA, "turns": [*turns, turn]}, MAX_BYTES)
            return {"saved": True}

    def clear(self, body):
        if body.get("confirmed") is not True:
            raise HistoryError("Confirm deleting saved chat history.")
        with self.lock:
            config = self._config()
            directory = self._directory(config)
            self._turns(directory)  # Reject unknown or corrupted files; never delete arbitrary files.
            config["generation"] = uuid.uuid4().hex
            self._save_config(config)
            if directory is not None:
                file = directory / "chat-history.json"
                if safe_entry(file, False, missing=True):
                    file.unlink()
            return self._status(config)

    def open_folder(self, body):
        if body.get("confirmed") is not True:
            raise HistoryError("Confirm opening the history folder.")
        with self.lock:
            config = self._config()
            directory = self._directory(config, create=config["enabled"])
            if directory is None:
                raise HistoryError("Enable history first to create its folder.")
            if os.name == "nt":
                os.startfile(str(directory))
            elif desktop_name() in ("linux", "macos"):
                open_posix_folder(directory)
            else:
                raise HistoryError("Opening the folder is unavailable on this platform.")
            return {"opened": True}
