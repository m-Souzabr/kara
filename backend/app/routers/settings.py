from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..db import get_session
from ..services import settings_store

router = APIRouter(prefix="/settings")


class SettingsIn(BaseModel):
    countdown_seconds: int | None = None
    default_vocals_volume: int | None = None
    max_duration_minutes: int | None = None


@router.get("")
def read_settings(session: Session = Depends(get_session)) -> dict[str, int]:
    return settings_store.get_all(session)


@router.put("")
def write_settings(body: SettingsIn, session: Session = Depends(get_session)) -> dict[str, int]:
    return settings_store.update(session, body.model_dump(exclude_none=True))
