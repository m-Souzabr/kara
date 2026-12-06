"""Database engine, session factory and table creation."""
from __future__ import annotations

from collections.abc import Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from .config import settings
from .models import Base

_engine = None
_SessionLocal: sessionmaker[Session] | None = None


def init_db(url: str | None = None) -> None:
    """Create the engine and tables. `url` overrides the default (used by tests)."""
    global _engine, _SessionLocal
    if url is None:
        settings.data_dir.mkdir(parents=True, exist_ok=True)
        settings.songs_dir.mkdir(parents=True, exist_ok=True)
        url = f"sqlite:///{settings.db_path}"
    _engine = create_engine(url, connect_args={"check_same_thread": False})

    @event.listens_for(_engine, "connect")
    def _fk_on(dbapi_conn, _):  # noqa: ANN001
        dbapi_conn.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(_engine)
    _SessionLocal = sessionmaker(_engine, expire_on_commit=False)


def session_factory() -> sessionmaker[Session]:
    assert _SessionLocal is not None, "init_db() not called"
    return _SessionLocal


def get_session() -> Iterator[Session]:
    with session_factory()() as session:
        yield session
