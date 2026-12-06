"""Key/value app settings with defaults."""
from __future__ import annotations

from sqlalchemy.orm import Session

from ..models import AppSetting

DEFAULTS: dict[str, int] = {
    "countdown_seconds": 10,
    "default_vocals_volume": 0,  # percent, 0-100
    "max_duration_minutes": 12,
}
LIMITS: dict[str, tuple[int, int]] = {
    "countdown_seconds": (3, 30),
    "default_vocals_volume": (0, 100),
    "max_duration_minutes": (1, 60),
}


def get_all(session: Session) -> dict[str, int]:
    values = dict(DEFAULTS)
    for row in session.query(AppSetting).all():
        if row.key in DEFAULTS:
            try:
                values[row.key] = int(row.value)
            except ValueError:
                pass
    return values


def get(session: Session, key: str) -> int:
    return get_all(session)[key]


def update(session: Session, changes: dict[str, int]) -> dict[str, int]:
    for key, value in changes.items():
        if key not in DEFAULTS:
            continue
        lo, hi = LIMITS[key]
        value = max(lo, min(hi, int(value)))
        row = session.get(AppSetting, key)
        if row:
            row.value = str(value)
        else:
            session.add(AppSetting(key=key, value=str(value)))
    session.commit()
    return get_all(session)
