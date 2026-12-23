"""Review and quarantine only exact obsolete files from known managed Windows releases.

The table is built from the committed blobs in v1.7.3..v1.7.8. Their package
scripts copied the two public launcher wrappers through v1.7.7 and the listed
developer test modules through v1.7.8. Hashes are SHA-256 of exact Git blob bytes
(the Linux release ZIP copied them unchanged). No runtime discovery, glob,
registry write, network call, or recursive deletion is permitted.
"""
from __future__ import annotations

import hashlib
import json
import os
import stat
import tempfile
from pathlib import Path

from local_update import UpdateError, version_tuple

ANCHORS = {
  "Start StudyApp Local.bat": "9bee34ccd9b36d39cbdb53656c6b7ba3e8ab91d4dd15e17eee7a6b84c2e862d7",
  "Stop StudyApp Local Server.bat": "5b0f8396c080c5d765beaa89ebe65aa569e84dd76480aef090507d325b2acf42",
  "local-companion/launch_managed.py": "97876745b4e3a1ef45efc3b0d88010c6579657573959ef3c6f02539cfeed8ffa"
}

HISTORICAL_RELEASES = {
  "v1.7.3": {
    "source": "80403e07ddf9b5b9f95f5d1d14e776b9dc44608a",
    "files": {
      "Disable Launch Button.bat": "d0240db8c1c1ed52af189d27c3d8d3c85fe5a60252a551a0d74c95cbf0bfc7cf",
      "Enable Launch Button.bat": "1c4434099115a35913419f19232144711007bc795291226e2b1e3443f08cd39a",
      "local-companion/test_browser_session.py": "deefabbe1fa3853d30ee78d58e2ae59ab568d87431bcea47c05d435ff2edcf71",
      "local-companion/test_create_important_terms.py": "5a0c121d7c90d46899d93d4fb9bfd191cf12a8af008deff2ea5a39493c6276bf",
      "local-companion/test_create_key_points.py": "f41560751db8c60d4239c75e7d56a818a70a1e98ee0aefecbf7f5829f97e583c",
      "local-companion/test_create_learning_goals.py": "d9c3cc05b1e4f5c9325ac9635a8c8fe523c72f527bcab3282dda4cef47c86d8b",
      "local-companion/test_create_quiz.py": "be3c777b1c90c981d606f79e760e4fc945c65a60478e718c0d4d8fae1c37951f",
      "local-companion/test_create_study_roadmap.py": "86f3298ecd902aaa260f242cde0d31475cb1b029939e568692473359411d9d41",
      "local-companion/test_local_model.py": "f52f70477a7146269182ae08a75fd4b017ebaef7414285ddc3d0c6abced747c4",
      "local-companion/test_local_update.py": "4df7fef5187ff698d286e38445976988e28a59b3f24f14084c402232fd021e7d",
      "local-companion/test_openai_connection.py": "aaf2e80682e7829a8916a8e9449258571c25730c1475439a718503d421f69561",
      "local-companion/test_port_conflict.py": "5343f49cc9d9e4b1003fbb77f1205d6f87c0bbe0eaaa26830b0439c037f7e2e3",
      "local-companion/test_progress_ai_suggestions.py": "5e60a793fe89fb14705fbd7278c3043cf451cee212977b827070db8146a92703",
      "local-companion/test_review_ai_explanation.py": "020209609044afe66262b29c12629a609cd8398e99624f692a8e65b8e0680585",
      "local-companion/test_studyapp_lm_study.py": "ce84e9ef1e998eacef8ed9eea7cac21a650334532d0edb80160000b653444a14",
      "local-companion/test_studyapp_ollama.py": "456a5ae5ee2b9e87d725066d38c60f5bd3456239de9d116c6c99614d6ba3739d",
      "local-companion/test_writer_launch.py": "f36cc5bc52d4ebe5a37530d036b1a7c451dfc8dff3c5f8abffc4e826cc878bce"
    }
  },
  "v1.7.4": {
    "source": "67a11b5f5bdeaa24717d38413c926ae3eb3855ea",
    "files": {
      "Disable Launch Button.bat": "d0240db8c1c1ed52af189d27c3d8d3c85fe5a60252a551a0d74c95cbf0bfc7cf",
      "Enable Launch Button.bat": "1c4434099115a35913419f19232144711007bc795291226e2b1e3443f08cd39a",
      "local-companion/test_browser_session.py": "deefabbe1fa3853d30ee78d58e2ae59ab568d87431bcea47c05d435ff2edcf71",
      "local-companion/test_create_important_terms.py": "5a0c121d7c90d46899d93d4fb9bfd191cf12a8af008deff2ea5a39493c6276bf",
      "local-companion/test_create_key_points.py": "f41560751db8c60d4239c75e7d56a818a70a1e98ee0aefecbf7f5829f97e583c",
      "local-companion/test_create_learning_goals.py": "d9c3cc05b1e4f5c9325ac9635a8c8fe523c72f527bcab3282dda4cef47c86d8b",
      "local-companion/test_create_quiz.py": "be3c777b1c90c981d606f79e760e4fc945c65a60478e718c0d4d8fae1c37951f",
      "local-companion/test_create_study_roadmap.py": "86f3298ecd902aaa260f242cde0d31475cb1b029939e568692473359411d9d41",
      "local-companion/test_local_model.py": "f52f70477a7146269182ae08a75fd4b017ebaef7414285ddc3d0c6abced747c4",
      "local-companion/test_local_update.py": "4df7fef5187ff698d286e38445976988e28a59b3f24f14084c402232fd021e7d",
      "local-companion/test_openai_connection.py": "aaf2e80682e7829a8916a8e9449258571c25730c1475439a718503d421f69561",
      "local-companion/test_port_conflict.py": "5343f49cc9d9e4b1003fbb77f1205d6f87c0bbe0eaaa26830b0439c037f7e2e3",
      "local-companion/test_progress_ai_suggestions.py": "5e60a793fe89fb14705fbd7278c3043cf451cee212977b827070db8146a92703",
      "local-companion/test_review_ai_explanation.py": "020209609044afe66262b29c12629a609cd8398e99624f692a8e65b8e0680585",
      "local-companion/test_studyapp_lm_study.py": "ce84e9ef1e998eacef8ed9eea7cac21a650334532d0edb80160000b653444a14",
      "local-companion/test_studyapp_ollama.py": "a6153f96e2505c058e24454104e9c9b18da0c508ffd2d0c9b38ce764ec6c943c",
      "local-companion/test_writer_launch.py": "f36cc5bc52d4ebe5a37530d036b1a7c451dfc8dff3c5f8abffc4e826cc878bce"
    }
  },
  "v1.7.5": {
    "source": "f6164e23abf762db94f5de8970b87aabcd664e67",
    "files": {
      "Disable Launch Button.bat": "d0240db8c1c1ed52af189d27c3d8d3c85fe5a60252a551a0d74c95cbf0bfc7cf",
      "Enable Launch Button.bat": "1c4434099115a35913419f19232144711007bc795291226e2b1e3443f08cd39a",
      "local-companion/test_browser_session.py": "deefabbe1fa3853d30ee78d58e2ae59ab568d87431bcea47c05d435ff2edcf71",
      "local-companion/test_create_important_terms.py": "5a0c121d7c90d46899d93d4fb9bfd191cf12a8af008deff2ea5a39493c6276bf",
      "local-companion/test_create_key_points.py": "f41560751db8c60d4239c75e7d56a818a70a1e98ee0aefecbf7f5829f97e583c",
      "local-companion/test_create_learning_goals.py": "d9c3cc05b1e4f5c9325ac9635a8c8fe523c72f527bcab3282dda4cef47c86d8b",
      "local-companion/test_create_quiz.py": "be3c777b1c90c981d606f79e760e4fc945c65a60478e718c0d4d8fae1c37951f",
      "local-companion/test_create_study_roadmap.py": "86f3298ecd902aaa260f242cde0d31475cb1b029939e568692473359411d9d41",
      "local-companion/test_local_model.py": "4fe0ab167fa97a96ad437393826068fa9af3d97a9e38370fecf16023f6802c64",
      "local-companion/test_local_update.py": "4df7fef5187ff698d286e38445976988e28a59b3f24f14084c402232fd021e7d",
      "local-companion/test_openai_connection.py": "8fd1cacd7c53172be7016df05ccc3f4057c2a7838c21218afcbf67a6d0ba0e59",
      "local-companion/test_port_conflict.py": "5343f49cc9d9e4b1003fbb77f1205d6f87c0bbe0eaaa26830b0439c037f7e2e3",
      "local-companion/test_progress_ai_suggestions.py": "5e60a793fe89fb14705fbd7278c3043cf451cee212977b827070db8146a92703",
      "local-companion/test_review_ai_explanation.py": "020209609044afe66262b29c12629a609cd8398e99624f692a8e65b8e0680585",
      "local-companion/test_studyapp_lm_study.py": "ce84e9ef1e998eacef8ed9eea7cac21a650334532d0edb80160000b653444a14",
      "local-companion/test_studyapp_ollama.py": "b902930f9a207a346d499f765dfa2666dfb5cbd37f4b48a9e7912ac416f40496",
      "local-companion/test_writer_launch.py": "f36cc5bc52d4ebe5a37530d036b1a7c451dfc8dff3c5f8abffc4e826cc878bce"
    }
  },
  "v1.7.6": {
    "source": "15511d7ef78ab8900e0ab03c6a9e8bcc7c2edd31",
    "files": {
      "Disable Launch Button.bat": "d0240db8c1c1ed52af189d27c3d8d3c85fe5a60252a551a0d74c95cbf0bfc7cf",
      "Enable Launch Button.bat": "1c4434099115a35913419f19232144711007bc795291226e2b1e3443f08cd39a",
      "local-companion/test_browser_session.py": "deefabbe1fa3853d30ee78d58e2ae59ab568d87431bcea47c05d435ff2edcf71",
      "local-companion/test_create_important_terms.py": "5a0c121d7c90d46899d93d4fb9bfd191cf12a8af008deff2ea5a39493c6276bf",
      "local-companion/test_create_key_points.py": "f41560751db8c60d4239c75e7d56a818a70a1e98ee0aefecbf7f5829f97e583c",
      "local-companion/test_create_learning_goals.py": "d9c3cc05b1e4f5c9325ac9635a8c8fe523c72f527bcab3282dda4cef47c86d8b",
      "local-companion/test_create_quiz.py": "be3c777b1c90c981d606f79e760e4fc945c65a60478e718c0d4d8fae1c37951f",
      "local-companion/test_create_study_roadmap.py": "86f3298ecd902aaa260f242cde0d31475cb1b029939e568692473359411d9d41",
      "local-companion/test_local_model.py": "4fe0ab167fa97a96ad437393826068fa9af3d97a9e38370fecf16023f6802c64",
      "local-companion/test_local_update.py": "4df7fef5187ff698d286e38445976988e28a59b3f24f14084c402232fd021e7d",
      "local-companion/test_openai_connection.py": "8fd1cacd7c53172be7016df05ccc3f4057c2a7838c21218afcbf67a6d0ba0e59",
      "local-companion/test_port_conflict.py": "5343f49cc9d9e4b1003fbb77f1205d6f87c0bbe0eaaa26830b0439c037f7e2e3",
      "local-companion/test_progress_ai_suggestions.py": "5e60a793fe89fb14705fbd7278c3043cf451cee212977b827070db8146a92703",
      "local-companion/test_review_ai_explanation.py": "020209609044afe66262b29c12629a609cd8398e99624f692a8e65b8e0680585",
      "local-companion/test_studyapp_lm_study.py": "ce84e9ef1e998eacef8ed9eea7cac21a650334532d0edb80160000b653444a14",
      "local-companion/test_studyapp_ollama.py": "b902930f9a207a346d499f765dfa2666dfb5cbd37f4b48a9e7912ac416f40496",
      "local-companion/test_writer_launch.py": "f36cc5bc52d4ebe5a37530d036b1a7c451dfc8dff3c5f8abffc4e826cc878bce"
    }
  },
  "v1.7.7": {
    "source": "1ea23d6133de963b1e0db67368c4a6b1f39c68ef",
    "files": {
      "Disable Launch Button.bat": "d0240db8c1c1ed52af189d27c3d8d3c85fe5a60252a551a0d74c95cbf0bfc7cf",
      "Enable Launch Button.bat": "1c4434099115a35913419f19232144711007bc795291226e2b1e3443f08cd39a",
      "local-companion/test_browser_session.py": "deefabbe1fa3853d30ee78d58e2ae59ab568d87431bcea47c05d435ff2edcf71",
      "local-companion/test_create_important_terms.py": "5a0c121d7c90d46899d93d4fb9bfd191cf12a8af008deff2ea5a39493c6276bf",
      "local-companion/test_create_key_points.py": "f41560751db8c60d4239c75e7d56a818a70a1e98ee0aefecbf7f5829f97e583c",
      "local-companion/test_create_learning_goals.py": "d9c3cc05b1e4f5c9325ac9635a8c8fe523c72f527bcab3282dda4cef47c86d8b",
      "local-companion/test_create_quiz.py": "be3c777b1c90c981d606f79e760e4fc945c65a60478e718c0d4d8fae1c37951f",
      "local-companion/test_create_study_roadmap.py": "86f3298ecd902aaa260f242cde0d31475cb1b029939e568692473359411d9d41",
      "local-companion/test_local_model.py": "4fe0ab167fa97a96ad437393826068fa9af3d97a9e38370fecf16023f6802c64",
      "local-companion/test_local_update.py": "4df7fef5187ff698d286e38445976988e28a59b3f24f14084c402232fd021e7d",
      "local-companion/test_openai_connection.py": "5183ac895e80e889ef0718c42bcae7c559cf4c0c8a0058cb9378cf16669b13be",
      "local-companion/test_port_conflict.py": "5343f49cc9d9e4b1003fbb77f1205d6f87c0bbe0eaaa26830b0439c037f7e2e3",
      "local-companion/test_progress_ai_suggestions.py": "5e60a793fe89fb14705fbd7278c3043cf451cee212977b827070db8146a92703",
      "local-companion/test_review_ai_explanation.py": "020209609044afe66262b29c12629a609cd8398e99624f692a8e65b8e0680585",
      "local-companion/test_studyapp_lm_study.py": "ce84e9ef1e998eacef8ed9eea7cac21a650334532d0edb80160000b653444a14",
      "local-companion/test_studyapp_ollama.py": "b902930f9a207a346d499f765dfa2666dfb5cbd37f4b48a9e7912ac416f40496",
      "local-companion/test_writer_launch.py": "f36cc5bc52d4ebe5a37530d036b1a7c451dfc8dff3c5f8abffc4e826cc878bce"
    }
  },
  "v1.7.8": {
    "source": "80317957affebd1f70e1091b1d54bde5636e65fc",
    "files": {
      "local-companion/test_browser_session.py": "deefabbe1fa3853d30ee78d58e2ae59ab568d87431bcea47c05d435ff2edcf71",
      "local-companion/test_create_important_terms.py": "5a0c121d7c90d46899d93d4fb9bfd191cf12a8af008deff2ea5a39493c6276bf",
      "local-companion/test_create_key_points.py": "f41560751db8c60d4239c75e7d56a818a70a1e98ee0aefecbf7f5829f97e583c",
      "local-companion/test_create_learning_goals.py": "d9c3cc05b1e4f5c9325ac9635a8c8fe523c72f527bcab3282dda4cef47c86d8b",
      "local-companion/test_create_quiz.py": "be3c777b1c90c981d606f79e760e4fc945c65a60478e718c0d4d8fae1c37951f",
      "local-companion/test_create_study_roadmap.py": "86f3298ecd902aaa260f242cde0d31475cb1b029939e568692473359411d9d41",
      "local-companion/test_local_model.py": "4fe0ab167fa97a96ad437393826068fa9af3d97a9e38370fecf16023f6802c64",
      "local-companion/test_local_update.py": "4df7fef5187ff698d286e38445976988e28a59b3f24f14084c402232fd021e7d",
      "local-companion/test_openai_connection.py": "5183ac895e80e889ef0718c42bcae7c559cf4c0c8a0058cb9378cf16669b13be",
      "local-companion/test_port_conflict.py": "5343f49cc9d9e4b1003fbb77f1205d6f87c0bbe0eaaa26830b0439c037f7e2e3",
      "local-companion/test_progress_ai_suggestions.py": "5e60a793fe89fb14705fbd7278c3043cf451cee212977b827070db8146a92703",
      "local-companion/test_review_ai_explanation.py": "020209609044afe66262b29c12629a609cd8398e99624f692a8e65b8e0680585",
      "local-companion/test_studyapp_lm_study.py": "ce84e9ef1e998eacef8ed9eea7cac21a650334532d0edb80160000b653444a14",
      "local-companion/test_studyapp_ollama.py": "b902930f9a207a346d499f765dfa2666dfb5cbd37f4b48a9e7912ac416f40496",
      "local-companion/test_writer_launch.py": "22d7ff37aa98ecd7968221a5a533759c6125fe2704df5d2d61dac90c08825aa8",
      "local-companion/test_writer_plugin.py": "dd783f75fd5f2fe548f013241fef8624023d1995f594d19c5738089fb24e12e0"
    }
  }
}

MAX_FILE_BYTES = 1024 * 1024
WRAPPERS = {"Enable Launch Button.bat", "Disable Launch Button.bat"}


class CleanupError(Exception):
    pass


def reparse(info: os.stat_result) -> bool:
    return bool(getattr(info, "st_file_attributes", 0) & 0x400)


def normal_directory(path: Path) -> None:
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode) or reparse(info):
        raise CleanupError("Not a regular managed directory")


def file_digest(path: Path) -> tuple[str, os.stat_result]:
    """Never follow a known link, hash an oversized file or accept a hardlink."""
    first = path.lstat()
    if not stat.S_ISREG(first.st_mode) or reparse(first) or first.st_nlink != 1 or first.st_size > MAX_FILE_BYTES:
        raise CleanupError("Not a regular bounded file")
    with path.open("rb") as stream:
        opened = os.fstat(stream.fileno())
        if (opened.st_dev, opened.st_ino, opened.st_size, opened.st_mtime_ns) != (first.st_dev, first.st_ino, first.st_size, first.st_mtime_ns) or reparse(opened):
            raise CleanupError("File changed before reading")
        data = stream.read(MAX_FILE_BYTES + 1)
        final = os.fstat(stream.fileno())
        if len(data) != first.st_size or final.st_mtime_ns != first.st_mtime_ns or final.st_size != first.st_size:
            raise CleanupError("File changed while reading")
    return hashlib.sha256(data).hexdigest(), first


def read_small(path: Path) -> str:
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or reparse(info) or info.st_nlink != 1 or info.st_size > 2048:
        raise CleanupError("Invalid managed marker")
    with path.open("rb") as stream:
        opened = os.fstat(stream.fileno())
        if (opened.st_dev, opened.st_ino, opened.st_size) != (info.st_dev, info.st_ino, info.st_size):
            raise CleanupError("Managed marker changed")
        data = stream.read(2049)
    if len(data) != info.st_size:
        raise CleanupError("Invalid managed marker")
    return data.decode("utf-8")


def metadata(path: Path) -> dict[str, str]:
    fields = {}
    for line in read_small(path / "RELEASE.txt").splitlines():
        key, value = line.split("=", 1)
        if key in fields:
            raise CleanupError("Duplicate release metadata")
        fields[key] = value
    if fields.get("product") != "StudyApp Local Windows" or fields.get("launcher") != "Start StudyApp Local.bat":
        raise CleanupError("Not a reviewed Windows installation")
    return fields


def managed_release(home: Path, active: Path, interpreter: Path) -> tuple[str, dict[str, str]]:
    """Anchor to the running managed interpreter, old root, active marker and release."""
    try:
        if not home.is_absolute() or home != home.resolve(strict=True):
            raise CleanupError("Unknown managed installation")
        normal_directory(home)
        companion = home / "local-companion"
        normal_directory(companion)
        # The existing managed launcher uses one original venv across versions.
        # Do not accept client-supplied folders or unmanaged Python runtimes.
        venv = companion / ".chatgpt-plan-venv"
        normal_directory(venv)
        normal_directory(venv / "Scripts")
        expected_interpreter = venv / "Scripts" / "python.exe"
        if interpreter.absolute() != expected_interpreter:
            raise CleanupError("Unknown managed interpreter")
        info = expected_interpreter.lstat()
        if not stat.S_ISREG(info.st_mode) or reparse(info):
            raise CleanupError("Unknown managed interpreter")

        original = metadata(home)
        original_tag = "v" + original.get("version", "")
        historical = HISTORICAL_RELEASES.get(original_tag)
        if historical is None or original.get("source_sha") != historical["source"]:
            raise CleanupError("Unrecognized original release")
        for path, digest in ANCHORS.items():
            if file_digest(home / path)[0] != digest:
                raise CleanupError("Modified installation launcher")

        versions = home / ".studyapp-versions"
        normal_directory(versions)
        tag = read_small(versions / "active").strip()
        if version_tuple(tag) <= version_tuple(original_tag):
            raise CleanupError("No newer active managed version")
        if active != versions / tag or active != active.resolve(strict=True):
            raise CleanupError("The active version is not a verified managed update")
        normal_directory(active)
        if metadata(active).get("version") != tag[1:]:
            raise CleanupError("Active version does not match the marker")
        return original_tag, historical["files"]
    except (OSError, ValueError, UnicodeError, UpdateError) as error:
        raise CleanupError("Unrecognized managed installation") from error


def registration_present() -> bool:
    """Conservatively preserve both wrappers if any protocol key may be in use."""
    if os.name != "nt":
        return True
    import winreg
    for hive, key in ((winreg.HKEY_CURRENT_USER, r"Software\Classes\studyapp-local"),
                      (winreg.HKEY_CLASSES_ROOT, "studyapp-local")):
        try:
            with winreg.OpenKey(hive, key, 0, winreg.KEY_READ):
                return True
        except FileNotFoundError:
            continue
        except OSError:
            return True
    return False


def inspect_file(home: Path, relative: str, digest: str, registered: bool) -> tuple[str, os.stat_result | None]:
    target = home / relative
    try:
        normal_directory(target.parent)
        # Do not follow a link, even when deciding whether it exists.
        target.lstat()
        if relative in WRAPPERS and registered:
            return "registered", None
        actual, info = file_digest(target)
        return ("eligible", info) if actual == digest else ("modified", None)
    except FileNotFoundError:
        return "missing", None
    except (OSError, CleanupError):
        return "unsafe", None


def preview(home: Path, active: Path, interpreter: Path) -> dict:
    tag, files = managed_release(home, active, interpreter)
    registered = registration_present()
    results = []
    for path, digest in sorted(files.items()):
        status, _ = inspect_file(home, path, digest, registered)
        if status != "missing":
            results.append({"path": path, "status": status})
    return {"sourceTag": tag, "files": results}


def quarantine(home: Path, active: Path, interpreter: Path, source_tag: str, selected: list[str]) -> dict:
    tag, files = managed_release(home, active, interpreter)
    if (tag != source_tag or not selected or any(not isinstance(path, str) for path in selected)
            or len(selected) != len(set(selected)) or any(path not in files for path in selected)):
        raise CleanupError("The reviewed file list changed")
    # Only the constant manifest keys selected in the explicit review are
    # eligible. The client never supplies an installation or backup location.
    backup: Path | None = None
    results = []
    for relative in selected:
        registered = registration_present() if relative in WRAPPERS else False
        state, info = inspect_file(home, relative, files[relative], registered)
        if state != "eligible" or info is None:
            results.append({"path": relative, "status": state})
            continue
        try:
            managed_release(home, active, interpreter)
            if backup is None:
                staged_backup = Path(tempfile.mkdtemp(prefix="StudyApp obsolete backup ", dir=home))
                normal_directory(staged_backup)
                with (staged_backup / "review.json").open("x", encoding="utf-8") as manifest:
                    json.dump({"sourceTag": tag, "sourceSha": HISTORICAL_RELEASES[tag]["source"],
                               "reviewed": {name: files[name] for name in selected}}, manifest, indent=2)
                backup = staged_backup
            destination = backup / relative
            destination.parent.mkdir(exist_ok=True)
            normal_directory(destination.parent)
            # Re-hash immediately before the move; skip a file edited after
            # review, a newly registered wrapper, hardlink, or reparse point.
            state, current = inspect_file(home, relative, files[relative], registration_present() if relative in WRAPPERS else False)
            if state != "eligible" or current is None or (current.st_dev, current.st_ino, current.st_mtime_ns) != (info.st_dev, info.st_ino, info.st_mtime_ns):
                results.append({"path": relative, "status": state if state != "eligible" else "modified"})
                continue
            if destination.exists() or destination.is_symlink():
                raise CleanupError("Backup destination already exists")
            # Windows rename refuses an existing destination; no overwrite or
            # recursive cleanup. The same bytes remain in the local backup.
            (home / relative).rename(destination)
            results.append({"path": relative, "status": "moved"})
        except (OSError, CleanupError):
            results.append({"path": relative, "status": "unsafe"})
    return {"sourceTag": tag, "backup": backup.name if backup is not None else None, "files": results}
