"""Own only the dedicated Windows Ollama child, never adopt an existing server."""
import ctypes
from ctypes import wintypes
import os
from pathlib import Path
import shutil
import socket
import subprocess
from threading import RLock
from uuid import uuid4

PORT = 11435
HOST = "127.0.0.1"


class RunnerError(Exception):
    pass


def listener_pid():
    # MIB_TCPROW2 consists of seven DWORDs. Query IPv4 only: this child
    # listens on one fixed IPv4 address. A wildcard listener is also a conflict.
    api = ctypes.WinDLL("iphlpapi")
    size = wintypes.ULONG()
    if api.GetTcpTable2(None, ctypes.byref(size), False) != 122:
        raise RunnerError("Could not verify the local Ollama listener.")
    for _ in range(3):
        data = ctypes.create_string_buffer(size.value)
        code = api.GetTcpTable2(data, ctypes.byref(size), False)
        if code == 122:
            continue
        if code != 0:
            break
        table = (wintypes.DWORD * (len(data) // 4)).from_buffer(data)
        for i in range(1, min(len(table) - 6, 1 + table[0] * 7), 7):
            state, addr, port, _, _, pid, _ = table[i:i + 7]
            if state == 2 and socket.ntohs(port & 0xFFFF) == PORT and addr in (0, 0x0100007f):
                return pid
        return None
    raise RunnerError("Could not verify the local Ollama listener.")


class BasicLimits(ctypes.Structure):
    _fields_ = [
        ("ProcessTime", ctypes.c_longlong), ("JobTime", ctypes.c_longlong),
        ("Flags", wintypes.DWORD), ("MinWorkingSet", ctypes.c_size_t),
        ("MaxWorkingSet", ctypes.c_size_t), ("ActiveProcessLimit", wintypes.DWORD),
        ("Affinity", ctypes.c_size_t), ("PriorityClass", wintypes.DWORD),
        ("SchedulingClass", wintypes.DWORD),
    ]


class ExtendedLimits(ctypes.Structure):
    _fields_ = [
        ("Basic", BasicLimits), ("IoCounters", ctypes.c_ulonglong * 6),
        ("ProcessMemoryLimit", ctypes.c_size_t), ("JobMemoryLimit", ctypes.c_size_t),
        ("PeakProcessMemoryUsed", ctypes.c_size_t), ("PeakJobMemoryUsed", ctypes.c_size_t),
    ]


class ChildJob:
    """Kill-on-close contains the runner descendants as well as the server."""
    def __init__(self):
        api = self.api = ctypes.WinDLL("kernel32", use_last_error=True)
        api.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
        api.CreateJobObjectW.restype = wintypes.HANDLE
        api.CloseHandle.argtypes = [wintypes.HANDLE]
        api.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
        api.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
        self.handle = api.CreateJobObjectW(None, None)
        if not self.handle:
            raise OSError("Could not create the Ollama process job.")
        limits = ExtendedLimits()
        limits.Basic.Flags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if not api.SetInformationJobObject(self.handle, 9, ctypes.byref(limits), ctypes.sizeof(limits)):
            self.close()
            raise OSError("Could not configure the Ollama process job.")

    def assign(self, process):
        # Popen retains the original Windows handle, not a re-opened PID.
        if not self.api.AssignProcessToJobObject(self.handle, int(process._handle)):
            raise OSError("Could not contain the Ollama child process.")

    def close(self):
        if self.handle:
            self.api.CloseHandle(self.handle)
            self.handle = None


class Runner:
    def __init__(self, verify_local):
        self._verify_local = verify_local
        self._lock = RLock()
        self._process = self._job = self._id = None
        self._closed = False

    def _dispose(self):
        process, job = self._process, self._job
        self._process = self._job = self._id = None
        if job:
            job.close()
        if process:
            try:
                process.wait(timeout=3)
            except subprocess.TimeoutExpired as error:
                raise RunnerError("The StudyApp Ollama process did not stop in time.") from error

    def status(self):
        with self._lock:
            if os.name != "nt" or self._closed:
                return {"state": "unavailable"}
            if self._process and self._process.poll() is not None:
                self._dispose()
            owner = listener_pid()
            if self._process:
                ready = owner == self._process.pid and self._verify_local(PORT)
                return {"state": "ready" if ready else "starting", "runId": self._id}
            if owner is not None:
                return {"state": "external-ready" if self._verify_local(PORT) else "external"}
            return {"state": "off"}

    def start(self):
        with self._lock:
            status = self.status()
            if status["state"] != "off":
                return status
            executable = shutil.which("ollama.exe")
            if not executable or not Path(executable).is_absolute() or executable.startswith(("\\\\", "//")):
                raise RunnerError("Install Ollama for Windows and restart StudyApp Local.")
            env = {key: value for key, value in os.environ.items() if key.upper() not in {"OLLAMA_API_KEY", "TAVILY_API_KEY", "EXA_API_KEY", "BRAVE_SEARCH_API_KEY"}}
            env.update(OLLAMA_HOST=f"{HOST}:{PORT}", OLLAMA_NO_CLOUD="1", OLLAMA_CONTEXT_LENGTH="8192")
            process = job = None
            try:
                job = ChildJob()
                process = subprocess.Popen([executable, "serve"], shell=False, env=env,
                    stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    creationflags=subprocess.CREATE_NO_WINDOW)
                job.assign(process)
            except OSError as error:
                if process:
                    process.kill()
                    process.wait(timeout=3)
                if job:
                    job.close()
                raise RunnerError("Could not start the dedicated StudyApp Ollama server.") from error
            self._process, self._job, self._id = process, job, uuid4().hex
            return {"state": "starting", "runId": self._id}

    def stop(self, run_id):
        with self._lock:
            if not self._process or not isinstance(run_id, str) or run_id != self._id:
                raise RunnerError("That StudyApp Ollama run is no longer active.")
            self._dispose()
            return self.status()

    def close(self):
        with self._lock:
            self._closed = True
            self._dispose()
