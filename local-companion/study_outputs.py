"""Local-only durable copies of explicitly saved study tool outputs.

No user-supplied paths, original documents or provider credentials. Use the
Windows Known Folder (including an actual redirected Documents folder). Managed
children must be ordinary directories; no symlinks or reparse points.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import tempfile
from threading import RLock

import chat_history

MAX_BYTES = 2 * 1024 * 1024
IDENTIFIER = re.compile(r"[0-9]{8}T[0-9]{9}Z-[a-f0-9]{32}")
FOLDERS = {
    "learning-goals": ("Learning Goals", "json"),
    "key-points": ("Key Points", "json"),
    "important-terms": ("Important Terms", "json"),
    "summaries": ("Summaries", "txt"),
    "flashcards": ("Flashcards", "json"),
    "quizzes": ("Quizzes", "json"),
    "study-roadmaps": ("Study Roadmaps", "json"),
    "review": ("Review", "txt"),
    "progress": ("Progress", "txt"),
}
ROADMAP_KEYS = {"contents", "chapters", "sections", "concepts", "references",
                "diagrams", "keywords", "keyPhrases"}


class OutputError(Exception):
    pass


def plain(value, maximum, optional=False):
    return (isinstance(value, str) and len(value) <= maximum
            and (optional or bool(value.strip()))
            and not any(ord(c) < 32 and c not in "\r\n\t" for c in value))


def fields(obj, names):
    return isinstance(obj, dict) and set(obj) == set(names)


def rows(value, maximum, valid):
    return isinstance(value, list) and 1 <= len(value) and (maximum is None or len(value) <= maximum) and all(valid(row) for row in value)


def valid_content(tool, content):
    if tool in {"summaries", "review", "progress"}:
        return plain(content, 400_000 if tool == "summaries" else 60_000)
    if tool in {"learning-goals", "key-points"}:
        return fields(content, {"items"}) and rows(content["items"], None, lambda item: plain(item, 20_000))
    if tool == "important-terms":
        return fields(content, {"terms"}) and rows(content["terms"], None, lambda term:
            fields(term, {"term", "definition"}) and plain(term["term"], 20_000) and plain(term["definition"], 20_000))
    if tool == "flashcards":
        def card(row):
            return (fields(row, {"question", "answer", "tags"}) and plain(row["question"], 20_000)
                    and plain(row["answer"], 20_000) and isinstance(row["tags"], list)
                    and len(row["tags"]) <= 1000 and all(plain(tag, 20_000) for tag in row["tags"]))
        return fields(content, {"cards"}) and rows(content["cards"], None, card)
    if tool == "quizzes":
        def question(row):
            return (fields(row, {"question", "options", "correctIndex", "explanation"})
                    and plain(row["question"], 240) and rows(row["options"], 4, lambda option: plain(option, 200))
                    and len(row["options"]) == 4 and type(row["correctIndex"]) is int
                    and 0 <= row["correctIndex"] <= 3 and plain(row["explanation"], 550))
        return fields(content, {"questions"}) and rows(content["questions"], None, question)
    if tool == "study-roadmaps":
        return (fields(content, {"kind", "sections"}) and content["kind"] in ("ai", "manual")
                and fields(content["sections"], ROADMAP_KEYS)
                and all(plain(value, MAX_BYTES, optional=True) for value in content["sections"].values())
                and any(value.strip() for value in content["sections"].values()))
    return False


class StudyOutputs:
    def __init__(self, documents=chat_history.documents_folder):
        self.documents = documents
        self.lock = RLock()

    def directory(self, tool):
        if not isinstance(tool, str) or tool not in FOLDERS:
            raise OutputError("Unknown study output.")
        # Documents is a Windows Known Folder and may legitimately be redirected.
        # Its StudyApp and tool children may not themselves redirect anywhere.
        root = Path(self.documents()).resolve(strict=True)
        if not root.is_dir() or str(root).startswith(("\\", "//")):
            raise OutputError("Documents folder is unavailable.")
        for name in ("StudyApp", FOLDERS[tool][0]):
            root = root / name
            if not chat_history.safe_entry(root, True, missing=True):
                root.mkdir(exist_ok=True)
            chat_history.safe_entry(root, True)
        return root

    def prepare(self, body):
        if not fields(body, {"tool"}):
            raise OutputError("Invalid study output request.")
        with self.lock:
            self.directory(body["tool"])
        return {"prepared": True}

    def write(self, body):
        if not fields(body, {"tool", "id", "title", "content"}):
            raise OutputError("Invalid study output.")
        tool, identifier, title, content = (body[name] for name in ("tool", "id", "title", "content"))
        if (not isinstance(tool, str) or tool not in FOLDERS or not isinstance(identifier, str)
                or not IDENTIFIER.fullmatch(identifier) or not plain(title, 300) or not valid_content(tool, content)):
            raise OutputError("Invalid study output.")
        extension = FOLDERS[tool][1]
        if extension == "json":
            record = {"schema": "studyapp-output-v1", "tool": tool, "id": identifier,
                      "title": title, "content": content}
            data = (json.dumps(record, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8")
        elif tool == "summaries":
            data = content.encode("utf-8")
        else:
            data = (title + "\n\n" + content + "\n").encode("utf-8")
        if not data or len(data) > MAX_BYTES:
            raise OutputError("Study output exceeds its supported size.")
        with self.lock:
            directory = self.directory(tool)
            destination = directory / (identifier + "." + extension)
            if chat_history.safe_entry(destination, False, missing=True):
                # The exact same save can be retried after a lost response. An
                # existing file with different bytes is never replaced.
                with destination.open("rb") as stream:
                    if stream.read(MAX_BYTES + 1) != data:
                        raise OutputError("Study output ID conflict.")
                return {"saved": True}
            fd, name = tempfile.mkstemp(prefix=".studyapp-output-", suffix=".tmp", dir=directory)
            try:
                with os.fdopen(fd, "wb") as stream:
                    stream.write(data)
                    stream.flush()
                    os.fsync(stream.fileno())
                # Revalidate managed paths before publication. Atomic Windows
                # rename refuses an existing target; POSIX hardlink also does.
                if self.directory(tool) != directory:
                    raise OutputError("Study output directory changed.")
                if os.name == "nt":
                    os.rename(name, destination)
                else:
                    os.link(name, destination)
            finally:
                if os.path.exists(name):
                    os.unlink(name)
        return {"saved": True}
