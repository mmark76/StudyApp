"""Optional user-owned RunPod Serverless vLLM inference. No Pod management.

Official API reference:
https://docs.runpod.io/serverless/vllm/openai-compatibility
https://docs.runpod.io/get-started/credentials
https://docs.runpod.io/serverless/pricing
The model-list operation can cold-start workers; every online operation requires
explicit approval. The list is not proof of successful chat inference.
"""
import hashlib
import json
import os
import re
import secrets
from pathlib import Path
from threading import RLock
from urllib.error import HTTPError, URLError
from urllib.request import ProxyHandler, Request, build_opener

from compatible_cloud_direct import CompatibleCloudDirect, _NoRedirect, _MAX_RESPONSE
from compatible_cloud_vault import CompatibleCloudApiKeyVault, normalize_compatible_api_key
from credential_vault import CredentialVaultError
from openai_connection import ChatGptConnectionError, ChatGptModelUnavailable

# RunPod generates opaque, lowercase alphanumeric IDs. Accept IDs only, never
# a URL, a model API's named endpoint, a slash, encoded path, or query.
_ENDPOINT = re.compile(r"[a-z0-9]{8,32}\Z")
_MODEL = re.compile(r"[A-Za-z0-9][A-Za-z0-9._/-]{0,199}\Z")
# Explicitly documented shared Model API ID; not a user-owned endpoint.
_SHARED_MODEL_ENDPOINTS = frozenset({"b1dd8hy2hqo1nb"})


def validate_endpoint(value):
    if not isinstance(value, str) or not _ENDPOINT.fullmatch(value) or value in _SHARED_MODEL_ENDPOINTS:
        raise CredentialVaultError("Enter your own RunPod Serverless endpoint ID, not a URL or a shared Model API.")
    return value


def validate_key(value):
    key = normalize_compatible_api_key(value)
    # Scope is configured by the account owner in RunPod; format alone cannot
    # prove restricted permissions. Reserve space for the endpoint in DPAPI.
    if len(key) > 4000:
        raise CredentialVaultError("Enter a valid RunPod API key.")
    return key


class RunPodApiKeyVault(CompatibleCloudApiKeyVault):
    """Reuse the guarded atomic DPAPI storage, with one distinct bound record."""

    def __init__(self):
        self._provider = "runpod"
        self._label = "RunPod"
        root = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
        self._app_root = root / "MarkellosStudyApp"
        self._directory = self._app_root / "credentials"
        self._path = self._directory / "runpod-direct.key.dpapi"

    def store_connection(self, endpoint, key):
        super().store(validate_endpoint(endpoint) + ":" + validate_key(key))

    def load_connection(self):
        record = super().load()
        endpoint, separator, key = record.partition(":")
        if not separator:
            raise CredentialVaultError("Invalid protected RunPod configuration.")
        return validate_endpoint(endpoint), validate_key(key)


class RunPodDirect(CompatibleCloudDirect):
    """Only GET models and POST chat on a fixed, configured RunPod API origin."""

    def __init__(self, vault=None, *, windows=None):
        self._provider = "runpod"
        self._label = "RunPod"
        self._vault = vault if vault is not None else RunPodApiKeyVault()
        self._windows = os.name == "nt" if windows is None else windows
        self._lock = RLock()
        self._model_choices = {}
        self._configuration_digest = None
        self._active_connection = None

    def status(self):
        return {"configured": self._windows and self._vault.exists()}

    def handle(self, action, body):
        if not isinstance(body, dict):
            raise ChatGptConnectionError("Invalid RunPod API request.")
        if action == "status" and not body:
            return self.status()
        if not self._windows:
            raise ChatGptConnectionError("RunPod API setup and requests require Windows Local.")
        with self._lock:
            if action == "save":
                if set(body) != {"endpointId", "key", "confirmOwnEndpoint"} or body["confirmOwnEndpoint"] is not True:
                    raise ChatGptConnectionError("Confirm that this is your own existing RunPod Serverless vLLM endpoint.")
                endpoint, key = validate_endpoint(body["endpointId"]), validate_key(body["key"])
                self._vault.store_connection(endpoint, key)
                self._invalidate()
                return self.status()
            if action == "remove" and not body:
                self._vault.remove()
                self._invalidate()
                return self.status()
            return super().handle(action, body)

    def _invalidate(self):
        self._model_choices = {}
        self._configuration_digest = None

    @staticmethod
    def _digest(connection):
        endpoint, key = connection
        return hashlib.sha256((endpoint + "\x00" + key).encode("ascii")).digest()

    def _is_text_model(self, model):
        return isinstance(model, str) and _MODEL.fullmatch(model) is not None and ".." not in model and "//" not in model

    def _models(self):
        # A fresh selection token is tied to exactly this model-list response
        # and protected endpoint/key. Stale tabs cannot send material to a
        # replaced endpoint even if it serves the same model name.
        self._invalidate()
        connection = self._vault.load_connection()
        self._active_connection = connection
        try:
            result = self._request("models")
        finally:
            self._active_connection = None
        data = result.get("data")
        if not isinstance(data, list):
            raise ChatGptConnectionError("RunPod API returned an invalid model list.")
        models = sorted({item["id"] for item in data if isinstance(item, dict)
                         and item.get("object") == "model" and self._is_text_model(item.get("id"))})[:100]
        self._configuration_digest = self._digest(connection)
        for name in models:
            self._model_choices["runpod-" + secrets.token_urlsafe(24)] = name
        return {"models": [{"slug": slug, "displayName": model} for slug, model in self._model_choices.items()],
                "verified": True}

    def _send_response(self, prompt, model=None, developer_instruction=None, max_output_tokens=None):
        with self._lock:
            connection = self._vault.load_connection()
            if self._configuration_digest != self._digest(connection):
                self._invalidate()
                raise ChatGptModelUnavailable("Check the saved RunPod endpoint and load its models again.")
            if not isinstance(model, str) or model not in self._model_choices:
                raise ChatGptModelUnavailable("Select a model from the current RunPod endpoint model list.")
            name = self._model_choices[model]
            self._active_connection = connection
            try:
                return super()._send_response(prompt, name, developer_instruction, max_output_tokens)
            finally:
                self._active_connection = None

    def _request(self, operation, payload=None):
        if not self._active_connection:
            raise ChatGptConnectionError("RunPod API configuration has not been selected.")
        endpoint, key = self._active_connection
        endpoint, key = validate_endpoint(endpoint), validate_key(key)
        base = f"https://api.runpod.ai/v2/{endpoint}/openai/v1"
        if operation == "models" and payload is None:
            url = base + "/models"
        elif operation == "chat" and isinstance(payload, dict):
            url = base + "/chat/completions"
        else:
            raise ChatGptConnectionError("Invalid RunPod API operation.")
        request = Request(url, method="GET" if payload is None else "POST",
                          headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
                          data=None if payload is None else json.dumps(payload).encode("utf-8"))
        try:
            # Cold starts can take time. These bounded waits do not create or
            # manage endpoints, retry jobs, change scaling, or start Pods.
            with build_opener(ProxyHandler({}), _NoRedirect()).open(request, timeout=300) as response:
                raw = response.read(_MAX_RESPONSE + 1)
            if len(raw) > _MAX_RESPONSE:
                raise ValueError("Too large")
            data = json.loads(raw)
            if not isinstance(data, dict):
                raise ValueError("Malformed response")
            if data.get("error"):
                raise ChatGptConnectionError("RunPod API rejected the request. Check the endpoint, model, key and account limits.")
            return data
        except HTTPError as error:
            status = error.code
            error.close()
            if status in {401, 403}:
                raise ChatGptConnectionError("RunPod API rejected the key or endpoint permissions.") from None
            if status == 404:
                raise ChatGptModelUnavailable("RunPod endpoint or selected model was not found. Check your existing Serverless vLLM endpoint.") from None
            if status in {402, 429}:
                raise ChatGptConnectionError("RunPod API account or usage limit reached. Check RunPod billing and endpoint limits.") from None
            if status in {400, 422}:
                raise ChatGptConnectionError("RunPod API did not accept the request or selected model.") from None
            raise ChatGptConnectionError("RunPod API is unavailable. Check your endpoint and worker status in the RunPod console.") from None
        except (URLError, OSError):
            raise ChatGptConnectionError("Could not reach RunPod or the endpoint timed out. Check worker status. A submitted request may still run and incur charges.") from None
        except (ValueError, UnicodeError):
            raise ChatGptConnectionError("RunPod API returned an invalid response.") from None
