"""Native, current-user macOS Keychain storage; no secret ever enters argv or a file."""
from __future__ import annotations

import ctypes as C
from contextlib import contextmanager
import os
from pathlib import Path
import stat
import sys
from threading import RLock


class MacKeychainError(RuntimeError):
    """A safe message only; never includes a service record or credential value."""


_MAX_RECORD = 512 * 1024
_NOT_FOUND = -25300  # errSecItemNotFound
_DUPLICATE = -25299  # errSecDuplicateItem
_LOCK = RLock()
_ACCOUNT = b"StudyApp Local"
_ERROR = "The macOS user Keychain is unavailable. Unlock the login Keychain and try again."


class _NativeKeychain:
    """File-based Keychain APIs work without a signed entitlement-bearing app.

    Use the user's default keychain only (not the system/search-list keychains).
    These APIs remain available on macOS, but a future signed build can migrate
    to the modern data-protection Keychain. No UI prompts from background status
    requests: if Keychain access is denied, the caller gets an unavailable error.
    """

    def __init__(self) -> None:
        if sys.platform != "darwin" or os.geteuid() == 0:
            raise MacKeychainError(_ERROR)
        try:
            self.security = C.CDLL("/System/Library/Frameworks/Security.framework/Security")
            self.core = C.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
            ptr = C.c_void_p
            u32 = C.c_uint32
            status = C.c_int32
            boolean = C.c_ubyte
            signatures = {
                "SecKeychainCopyDefault": [C.POINTER(ptr)],
                "SecKeychainGetPath": [ptr, C.POINTER(u32), ptr],
                "SecKeychainGetUserInteractionAllowed": [C.POINTER(boolean)],
                "SecKeychainSetUserInteractionAllowed": [boolean],
                "SecKeychainFindGenericPassword": [ptr, u32, C.c_char_p, u32, C.c_char_p, C.POINTER(u32), C.POINTER(ptr), C.POINTER(ptr)],
                "SecKeychainAddGenericPassword": [ptr, u32, C.c_char_p, u32, C.c_char_p, u32, ptr, C.POINTER(ptr)],
                "SecKeychainItemModifyAttributesAndData": [ptr, ptr, u32, ptr],
                "SecKeychainItemDelete": [ptr],
                "SecKeychainItemFreeContent": [ptr, ptr],
            }
            for name, args in signatures.items():
                function = getattr(self.security, name)
                function.argtypes = args
                function.restype = status
            self.core.CFRelease.argtypes = [ptr]
            self.core.CFRelease.restype = None
        except (OSError, AttributeError):
            raise MacKeychainError(_ERROR) from None

    @staticmethod
    def _check(status: int) -> None:
        if status != 0:
            raise MacKeychainError(_ERROR)

    @contextmanager
    def session(self):
        # The interaction preference is process-wide. Serialize and restore it
        # even on errors; a status poll must never open an OS password dialog.
        with _LOCK:
            previous = C.c_ubyte()
            self._check(self.security.SecKeychainGetUserInteractionAllowed(C.byref(previous)))
            self._check(self.security.SecKeychainSetUserInteractionAllowed(0))
            keychain = C.c_void_p()
            try:
                self._check(self.security.SecKeychainCopyDefault(C.byref(keychain)))
                if not keychain.value:
                    raise MacKeychainError(_ERROR)
                length = C.c_uint32(4096)
                buffer = C.create_string_buffer(length.value)
                self._check(self.security.SecKeychainGetPath(keychain, C.byref(length), buffer))
                # Reject a system, externally mounted, or another user's keychain.
                path = Path(os.fsdecode(buffer.value))
                user_dir = Path.home() / "Library" / "Keychains"
                root_info = user_dir.lstat()
                info = path.lstat()
                if (not stat.S_ISDIR(root_info.st_mode) or root_info.st_uid != os.geteuid()
                        or not path.resolve(strict=True).is_relative_to(user_dir.resolve(strict=True))
                        or not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid()):
                    raise MacKeychainError(_ERROR)
                yield keychain
            except (OSError, UnicodeError, ValueError):
                raise MacKeychainError(_ERROR) from None
            finally:
                if keychain.value:
                    self.core.CFRelease(keychain)
                self._check(self.security.SecKeychainSetUserInteractionAllowed(previous.value))

    @contextmanager
    def find(self, keychain, service: bytes, *, secret: bool = False):
        item = C.c_void_p()
        data = C.c_void_p()
        length = C.c_uint32()
        try:
            result = self.security.SecKeychainFindGenericPassword(
                keychain, len(service), service, len(_ACCOUNT), _ACCOUNT,
                C.byref(length) if secret else None, C.byref(data) if secret else None, C.byref(item))
            if result == _NOT_FOUND:
                yield None, data, length
                return
            self._check(result)
            if not item.value:
                raise MacKeychainError(_ERROR)
            yield item, data, length
        finally:
            if data.value:
                self.security.SecKeychainItemFreeContent(None, data)
            if item.value:
                self.core.CFRelease(item)

    def exists(self, service: bytes) -> bool:
        with self.session() as keychain, self.find(keychain, service) as (item, _, __):
            return item is not None

    def load(self, service: bytes) -> str:
        with self.session() as keychain, self.find(keychain, service, secret=True) as (item, data, length):
            if item is None or not data.value or not 0 < length.value <= _MAX_RECORD:
                raise MacKeychainError(_ERROR)
            try:
                return C.string_at(data, length.value).decode("utf-8")
            except UnicodeError:
                raise MacKeychainError(_ERROR) from None

    def store(self, service: bytes, record: bytes) -> None:
        buffer = C.create_string_buffer(record)
        try:
            with self.session() as keychain:
                with self.find(keychain, service) as (item, _, __):
                    if item is not None:
                        self._check(self.security.SecKeychainItemModifyAttributesAndData(
                            item, None, len(record), buffer))
                        return
                result = self.security.SecKeychainAddGenericPassword(
                    keychain, len(service), service, len(_ACCOUNT), _ACCOUNT, len(record), buffer, None)
                if result == _DUPLICATE:
                    # An item may have been created by another instance since the lookup.
                    with self.find(keychain, service) as (item, _, __):
                        if item is None:
                            raise MacKeychainError(_ERROR)
                        self._check(self.security.SecKeychainItemModifyAttributesAndData(
                            item, None, len(record), buffer))
                else:
                    self._check(result)
        finally:
            C.memset(buffer, 0, C.sizeof(buffer))

    def remove(self, service: bytes) -> bool:
        with self.session() as keychain, self.find(keychain, service) as (item, _, __):
            if item is None:
                return False
            self._check(self.security.SecKeychainItemDelete(item))
            return True


class MacKeychain:
    """One fixed service in the user's native Keychain, with bounded UTF-8 data."""

    def __init__(self, *, service: str) -> None:
        try:
            encoded = service.encode("ascii")
        except (AttributeError, UnicodeError):
            raise MacKeychainError(_ERROR) from None
        if not 0 < len(encoded) <= 128 or any(c < 33 or c > 126 for c in encoded):
            raise MacKeychainError(_ERROR)
        self._service = encoded

    def _native(self) -> _NativeKeychain:
        # Lazy load: importing the shared companion on Windows/Linux is safe.
        return _NativeKeychain()

    def exists(self) -> bool:
        return self._native().exists(self._service)

    def store(self, value: str) -> None:
        if not isinstance(value, str) or not value or len(value) > _MAX_RECORD:
            raise MacKeychainError(_ERROR)
        try:
            record = value.encode("utf-8")
        except UnicodeError:
            raise MacKeychainError(_ERROR) from None
        if len(record) > _MAX_RECORD:
            raise MacKeychainError(_ERROR)
        self._native().store(self._service, record)

    def load(self) -> str:
        return self._native().load(self._service)

    def remove(self) -> bool:
        return self._native().remove(self._service)
