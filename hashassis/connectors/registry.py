"""Connector registry: user-supplied credentials stored locally (never committed).

File: data/connectors.json (gitignored) or $HASHASIS_CONNECTORS_FILE.
API responses always mask secrets (only last-4 shown).
"""
from __future__ import annotations
import json, os, threading
from pathlib import Path

def _path() -> Path:
    p = os.environ.get("HASHASIS_CONNECTORS_FILE")
    if p:
        return Path(p)
    from ..core.config import CONFIG
    CONFIG.ensure_dirs()
    return CONFIG.data_dir / "connectors.json"

_lock = threading.Lock()

def load() -> dict:
    f = _path()
    if f.exists():
        try:
            return json.loads(f.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}

def save(kind: str, fields: dict) -> dict:
    with _lock:
        data = load()
        merged = dict(data.get(kind, {}))
        for k, v in (fields or {}).items():
            if v is None:
                merged.pop(k, None)
            else:
                merged[k] = str(v).strip()
        merged = {k: v for k, v in merged.items() if v != ""}
        if merged:
            data[kind] = merged
        else:
            data.pop(kind, None)
        f = _path()
        f.parent.mkdir(parents=True, exist_ok=True)
        tmp = f.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        try:
            tmp.chmod(0o600)
        except Exception:
            pass
        tmp.replace(f)
        return data

def remove(kind: str) -> dict:
    with _lock:
        data = load()
        data.pop(kind, None)
        _path().write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        return data

def get(kind: str, key: str = "") -> str:
    data = load()
    if key:
        return str(data.get(kind, {}).get(key, "") or "")
    return str(data.get(kind, {}).get("token", "") or "")

def configured(kind: str, *keys: str) -> bool:
    data = load().get(kind, {})
    if not keys:
        return bool(data)
    return all(str(data.get(k, "")).strip() for k in keys)

def masked() -> dict:
    out = {}
    for kind, fields in load().items():
        m = {"configured": True, "fields": {}}
        for k, v in fields.items():
            secret = any(w in k.lower() for w in ("token", "key", "pw", "pass", "secret"))
            m["fields"][k] = ("•••" + str(v)[-4:]) if secret and len(str(v)) > 4 else str(v)
        out[kind] = m
    return out
