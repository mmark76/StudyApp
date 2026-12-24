"""Own only the dedicated Windows Ollama child, never adopt an existing server."""
import ctypes
import http.client
import json
import io
import re
import select
from ctypes import wintypes
import os
from pathlib import Path
import shutil
import socket
import subprocess
from threading import Event, RLock, Thread
from time import monotonic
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


# Only literal names from the official Ollama library; never registry URLs,
# paths, namespaces or cloud tags. The dedicated server disables cloud inference.
PULL_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,80}(?::[A-Za-z0-9][A-Za-z0-9._-]{0,80})?\Z")


def pull_name(value):
    if (not isinstance(value, str) or not PULL_NAME.fullmatch(value)
            or re.search(r"(?:^|[:._-])cloud(?:$|[:._-])", value, re.I)):
        raise RunnerError("Choose a local model name from the Ollama library.")
    return value


class _PullRead(io.RawIOBase):
    """Cancellable buffered HTTP reader, including on Winsock.

    An HTTP/1.0 or Connection: close response can release HTTPConnection's
    socket while its response file still owns the transport. Keep a duplicate
    and check cancellation explicitly instead of assuming shutdown interrupts
    a blocked buffered read on every OS.
    """
    def __init__(self, sock, cancelled):
        super().__init__()
        self.sock = sock.dup()
        self.sock.settimeout(1)
        self.cancelled = cancelled

    def readable(self):
        return True

    def readinto(self, target):
        deadline = monotonic() + 180
        while not self.cancelled.is_set():
            if monotonic() >= deadline:
                raise TimeoutError("Model download made no progress.")
            if not select.select([self.sock], [], [], .25)[0]:
                continue
            try:
                return self.sock.recv_into(target)
            except (socket.timeout, BlockingIOError):
                continue
        raise OSError("Model download cancelled.")

    def close(self):
        if not self.closed:
            self.sock.close()
        super().close()


class _PullResponseSocket:
    def __init__(self, sock, cancelled):
        self.sock, self.cancelled = sock, cancelled

    def makefile(self, _mode):
        return io.BufferedReader(_PullRead(self.sock, self.cancelled))


class ModelPull:
    """One user-approved pull on a verified, already connected local socket."""
    def __init__(self, model, connection):
        self.model = model
        self.id = uuid4().hex
        self.connection = connection
        self.sock = connection.sock
        self.lock = RLock()
        self.cancelled = Event()
        self.state = "running"
        self.phase = "preparing"
        self.completed = self.total = None

    def snapshot(self):
        with self.lock:
            return {"state": self.state, "runId": self.id, "model": self.model,
                    "phase": self.phase, "completed": self.completed, "total": self.total}

    def active(self):
        with self.lock:
            return self.state in ("running", "cancelling")

    def cancel(self):
        with self.lock:
            if not self.active():
                return
            self.cancelled.set()
            self.state = "cancelling"
            try:
                self.sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    def run(self):
        response = None
        success = False
        try:
            if self.cancelled.is_set():
                return
            # This socket was connected to the StudyApp-owned listener under
            # the runner lock. No redirects, retries, shell or registry input.
            self.connection.response_class = lambda sock, **kwargs: http.client.HTTPResponse(
                _PullResponseSocket(sock, self.cancelled), **kwargs)
            self.connection.request("POST", "/api/pull", json.dumps({"model": self.model, "stream": True, "insecure": False}),
                                    {"Content-Type": "application/json"})
            response = self.connection.getresponse()
            if response.status != 200:
                return
            while not self.cancelled.is_set():
                line = response.readline(8193)
                if not line or len(line) > 8192:
                    break
                event = json.loads(line)
                if not isinstance(event, dict) or event.get("error"):
                    break
                status = event.get("status")
                if not isinstance(status, str):
                    break
                if status == "success":
                    success = True
                    break
                total, completed = event.get("total"), event.get("completed")
                with self.lock:
                    self.phase = ("downloading" if status.startswith("pulling ") and status != "pulling manifest"
                                  else "verifying" if status.startswith("verifying")
                                  else "finalizing" if status.startswith(("writing", "removing"))
                                  else "preparing")
                    if (type(total) is int and type(completed) is int and 0 <= completed <= total <= 10**15
                            and total > 0):
                        self.total, self.completed = total, completed
                    else:
                        self.total = self.completed = None
        except (OSError, ValueError, http.client.HTTPException):
            pass
        finally:
            if response:
                response.close()
            self.connection.close()
            with self.lock:
                self.state = ("cancelled" if self.cancelled.is_set() else "completed" if success else "failed")
                self.phase = "finished"


class Runner:
    def __init__(self, verify_local):
        self._verify_local = verify_local
        self._lock = RLock()
        self._process = self._job = self._id = None
        self._closed = False
        self._pull = None

    def _dispose(self):
        if self._pull:
            self._pull.cancel()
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

    def pull_status(self):
        with self._lock:
            return self._pull.snapshot() if self._pull else {"state": "idle"}

    def pull_start(self, name):
        model = pull_name(name)
        with self._lock:
            if self._pull and self._pull.active():
                raise RunnerError("A model download is already running.")
            if self.status()["state"] != "ready":
                raise RunnerError("Start the StudyApp-owned Ollama server before adding a model.")
            # Read-only model discovery. Adding an installed model is not an
            # implicit update/replacement.
            from studyapp_ollama import model_names
            exact = model if ":" in model else model + ":latest"
            if exact.lower() in {item.lower() for item in model_names(PORT)}:
                raise RunnerError("This model is already installed. No download was started.")
            connection = http.client.HTTPConnection(HOST, PORT, timeout=180)
            try:
                connection.connect()
                if not self._process or listener_pid() != self._process.pid or self._process.poll() is not None:
                    raise RunnerError("The StudyApp-owned Ollama server is no longer available.")
                pull = ModelPull(model, connection)
                self._pull = pull
                Thread(target=pull.run, daemon=True).start()
                return pull.snapshot()
            except (OSError, RunnerError) as error:
                connection.close()
                raise RunnerError("The StudyApp-owned Ollama server is unavailable.") from error

    def pull_cancel(self, run_id):
        with self._lock:
            if not self._pull or run_id != self._pull.id:
                raise RunnerError("That model download is no longer active.")
            self._pull.cancel()
            return self._pull.snapshot()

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
