"""Tiny helpers for a local Ollama server: model discovery with a short-lived cache."""
import logging
import threading
import time

import httpx

from app.core.config import settings

log = logging.getLogger(__name__)

_CACHE_TTL = 15.0
_lock = threading.Lock()
_cache: dict = {"at": -1e9, "models": frozenset()}


def models() -> frozenset[str]:
    """Names of locally pulled models (both `name:tag` and bare `name` for `:latest`)."""
    now = time.monotonic()
    if now - _cache["at"] < _CACHE_TTL:
        return _cache["models"]
    with _lock:
        if now - _cache["at"] < _CACHE_TTL:
            return _cache["models"]
        names: set[str] = set()
        try:
            r = httpx.get(f"{settings.OLLAMA_BASE_URL.rstrip('/')}/api/tags", timeout=1.5)
            r.raise_for_status()
            for m in r.json().get("models", []):
                name = m.get("name") or m.get("model") or ""
                names.add(name)
                if name.endswith(":latest"):
                    names.add(name.removesuffix(":latest"))
        except (httpx.HTTPError, ValueError):
            pass  # not running / not installed: treated as "no models"
        _cache.update(at=time.monotonic(), models=frozenset(names))
        return _cache["models"]


def has_model(name: str | None) -> bool:
    return bool(name) and name in models()


def reset_cache() -> None:
    _cache["at"] = -1e9
