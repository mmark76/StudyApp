"""Optional Linux Secret Service adapter; no plaintext fallback or unlock prompts."""
from contextlib import contextmanager, closing


class LinuxSecretServiceError(RuntimeError):
    pass


class LinuxSecretService:
    def __init__(self, *, service: str):
        self._attributes = {"application": "StudyApp Local", "service": service}

    @contextmanager
    def _collection(self):
        try:
            import secretstorage
            from secretstorage.collection import Collection
            with closing(secretstorage.dbus_init()) as connection:
                # The default alias must already exist and be unlocked. Do not
                # create a collection, prompt for a keyring password, or unlock.
                collection = Collection(connection)
                if collection.is_locked():
                    raise LinuxSecretServiceError("Unlock the Linux desktop keyring first.")
                yield collection
        except Exception:
            raise LinuxSecretServiceError("The Linux desktop keyring is unavailable.") from None

    def _item(self, collection):
        items = list(collection.search_items(self._attributes))
        if len(items) > 1:
            raise LinuxSecretServiceError("The local credential is ambiguous.")
        if items and items[0].is_locked():
            raise LinuxSecretServiceError("Unlock the Linux desktop keyring first.")
        return items[0] if items else None

    def exists(self) -> bool:
        with self._collection() as collection:
            return self._item(collection) is not None

    def store(self, value: str) -> None:
        with self._collection() as collection:
            existing = self._item(collection)
            if existing is not None:
                existing.set_secret(value.encode("utf-8"))
            else:
                collection.create_item("StudyApp Local web search", self._attributes, value.encode("utf-8"))

    def load(self) -> str:
        with self._collection() as collection:
            item = self._item(collection)
            if item is None:
                raise LinuxSecretServiceError("No protected local credential is stored.")
            secret = item.get_secret()
            if not isinstance(secret, bytes) or len(secret) > 65536:
                raise LinuxSecretServiceError("The local credential is invalid.")
            return secret.decode("utf-8")

    def remove(self) -> bool:
        with self._collection() as collection:
            item = self._item(collection)
            if item is None:
                return False
            item.delete()
            return True
