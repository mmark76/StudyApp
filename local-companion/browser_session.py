"""Track explicitly opened and closed StudyApp browser documents.

A hidden, throttled, sleeping or discarded tab must never expire a server
session. Only a verified last-document leave can start the shutdown grace.
"""
import re
from threading import Event, Lock, Thread
from time import monotonic
from typing import Callable

LEAVE_GRACE_SECONDS = 30
_TAB_ID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\Z")


def valid_tab_id(value: object) -> bool:
    return isinstance(value, str) and _TAB_ID.fullmatch(value) is not None


class BrowserSession:
    def __init__(self, on_expire: Callable[[], None], *, clock: Callable[[], float] = monotonic) -> None:
        self._on_expire = on_expire
        self._clock = clock
        self._lock = Lock()
        self._tabs: set[str] = set()
        self._deadline: float | None = None
        self._ended = False
        self._stop = Event()

    def heartbeat(self, tab_id: str) -> bool:
        with self._lock:
            if self._ended:
                return False
            self._tabs.add(tab_id)
            self._deadline = None
            return True

    def leave(self, tab_id: str) -> None:
        with self._lock:
            if self._ended or tab_id not in self._tabs:
                return
            self._tabs.remove(tab_id)
            if not self._tabs:
                self._deadline = self._clock() + LEAVE_GRACE_SECONDS

    def check(self) -> bool:
        with self._lock:
            if self._ended or self._tabs or self._deadline is None or self._clock() < self._deadline:
                return False
            self._ended = True
        self._on_expire()
        return True

    def start(self) -> None:
        def watch() -> None:
            while not self._stop.wait(1):
                if self.check():
                    return
        Thread(target=watch, name="studyapp-browser-session", daemon=True).start()

    def stop(self) -> None:
        with self._lock:
            self._ended = True
            self._deadline = None
        self._stop.set()
