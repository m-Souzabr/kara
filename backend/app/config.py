"""Application configuration, read from the .env file at the repository root."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parents[2]
load_dotenv(ROOT_DIR / ".env")


@dataclass(frozen=True)
class Settings:
    replicate_api_token: str
    openai_api_key: str
    replicate_demucs_model: str
    data_dir: Path
    host: str
    port: int

    @property
    def replicate_configured(self) -> bool:
        return bool(self.replicate_api_token)

    @property
    def openai_configured(self) -> bool:
        return bool(self.openai_api_key)

    @property
    def db_path(self) -> Path:
        return self.data_dir / "app.db"

    @property
    def songs_dir(self) -> Path:
        return self.data_dir / "songs"

    @property
    def coach_dir(self) -> Path:
        return self.data_dir / "coach"

    @property
    def frontend_dist(self) -> Path:
        return ROOT_DIR / "frontend" / "dist"


def load_settings() -> Settings:
    data_dir = Path(os.getenv("DATA_DIR", "./data"))
    if not data_dir.is_absolute():
        data_dir = (ROOT_DIR / data_dir).resolve()
    return Settings(
        replicate_api_token=os.getenv("REPLICATE_API_TOKEN", "").strip(),
        openai_api_key=os.getenv("OPENAI_API_KEY", "").strip(),
        replicate_demucs_model=os.getenv("REPLICATE_DEMUCS_MODEL", "ryan5453/demucs").strip(),
        data_dir=data_dir,
        host=os.getenv("HOST", "127.0.0.1"),
        port=int(os.getenv("PORT", "8000")),
    )


settings = load_settings()
