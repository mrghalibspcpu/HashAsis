"""Tiny JSON memory store: notes, calendar events, reminders, history."""
from __future__ import annotations
import json, threading, uuid
from datetime import datetime, timezone
from pathlib import Path
from .core.config import CONFIG

class Store:
    def __init__(self, path: Path | None = None):
        CONFIG.ensure_dirs()
        self.path = path or (CONFIG.data_dir / "hashasis.json")
        self.lock = threading.Lock()
        self.data = {"notes": [], "events": [], "reminders": [], "history": []}
        if self.path.exists():
            try:
                self.data.update(json.loads(self.path.read_text(encoding="utf-8")))
            except Exception:
                pass

    def save(self):
        self.path.write_text(json.dumps(self.data, ensure_ascii=False, indent=2), encoding="utf-8")

    def add_note(self, text: str) -> dict:
        with self.lock:
            n = {"id": uuid.uuid4().hex[:8], "text": text,
                 "ts": datetime.now(timezone.utc).isoformat()}
            self.data["notes"].append(n); self.save(); return n

    def add_event(self, title: str, when: str, location: str = "") -> dict:
        with self.lock:
            e = {"id": uuid.uuid4().hex[:8], "title": title, "when": when,
                 "location": location, "done": False,
                 "ts": datetime.now(timezone.utc).isoformat()}
            self.data["events"].append(e); self.save(); return e

    def list_events(self) -> list:
        return list(self.data.get("events", []))

    def add_reminder(self, text: str, when: str) -> dict:
        with self.lock:
            r = {"id": uuid.uuid4().hex[:8], "text": text, "when": when, "done": False}
            self.data["reminders"].append(r); self.save(); return r

    def remember(self, role: str, text: str):
        with self.lock:
            self.data["history"].append({"role": role, "text": text,
                "ts": datetime.now(timezone.utc).isoformat()})
            self.data["history"] = self.data["history"][-100:]
            self.save()

STORE = Store()
