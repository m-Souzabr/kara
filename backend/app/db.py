"""Database engine, session factory and table creation."""
from __future__ import annotations

from collections.abc import Iterator

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import Session, sessionmaker

from .config import settings
from .models import Base, Profile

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
    migrate()


def session_factory() -> sessionmaker[Session]:
    assert _SessionLocal is not None, "init_db() not called"
    return _SessionLocal


def get_session() -> Iterator[Session]:
    with session_factory()() as session:
        yield session


DEFAULT_PROFILE_NAME = "Perfil 1"


def migrate() -> None:
    """Idempotent SQLite migration to multi-profile (issue #12).

    - voice_profile gets `profile_id`;
    - there is always at least one profile; a pre-existing voice profile becomes its voice.
    """
    assert _engine is not None
    columns = {c["name"] for c in inspect(_engine).get_columns("voice_profile")}
    if "profile_id" not in columns:
        with _engine.begin() as conn:
            conn.execute(text("ALTER TABLE voice_profile ADD COLUMN profile_id INTEGER REFERENCES profiles(id) ON DELETE CASCADE"))
    coach = {c["name"] for c in inspect(_engine).get_columns("coach_takes")}
    if "speed" not in coach:  # Coach phase 2: practice at a slower tempo
        with _engine.begin() as conn:
            conn.execute(text("ALTER TABLE coach_takes ADD COLUMN speed FLOAT NOT NULL DEFAULT 1.0"))
    with session_factory()() as session:
        first = session.query(Profile).order_by(Profile.id).first()
        if first is None:
            first = Profile(name=DEFAULT_PROFILE_NAME)
            session.add(first)
            session.flush()
        session.execute(text("UPDATE voice_profile SET profile_id = :pid WHERE profile_id IS NULL"), {"pid": first.id})
        session.commit()
