"""Configuration for HashAsis. Env vars + sane defaults. Local-first."""
from __future__ import annotations
import os
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = Path(os.environ.get("HASHASIS_DATA", ROOT / "data"))

@dataclass
class Config:
    name: str = "HashAsis"
    owner_name: str = os.environ.get("HASHASIS_OWNER", "")
    honorific: str = os.environ.get("HASHASIS_HONORIFIC", "sir")
    language: str = os.environ.get("HASHASIS_LANG", "en")
    openai_api_key: str = os.environ.get("OPENAI_API_KEY", "")
    gemini_api_key: str = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY", "")
    llm_model: str = os.environ.get("HASHASIS_MODEL", "gpt-4o-mini")
    host: str = os.environ.get("HASHASIS_HOST", "0.0.0.0")
    port: int = int(os.environ.get("HASHASIS_PORT", "8765"))
    data_dir: Path = field(default_factory=lambda: DATA_DIR)

    def ensure_dirs(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)

CONFIG = Config()
