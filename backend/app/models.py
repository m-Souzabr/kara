"""SQLAlchemy models (see section 5 of the plan)."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

DEFAULT_MIX = '{"vocals":0,"drums":1,"bass":1,"other":1}'


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class Song(Base):
    __tablename__ = "songs"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    youtube_id: Mapped[str] = mapped_column(String, unique=True)
    youtube_url: Mapped[str] = mapped_column(String)
    title: Mapped[str] = mapped_column(String)
    artist: Mapped[str] = mapped_column(String, default="")
    duration_sec: Mapped[float] = mapped_column(Float, default=0)
    thumbnail_url: Mapped[str | None] = mapped_column(String, nullable=True)
    language: Mapped[str | None] = mapped_column(String, nullable=True)
    status: Mapped[str] = mapped_column(String, default="processing")
    step: Mapped[str | None] = mapped_column(String, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    replicate_prediction_id: Mapped[str | None] = mapped_column(String, nullable=True)
    lyrics_source: Mapped[str] = mapped_column(String, default="none")
    lyrics_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    lyrics_plain: Mapped[str | None] = mapped_column(Text, nullable=True)
    lyrics_offset_ms: Mapped[int] = mapped_column(Integer, default=0)
    lyrics_warning: Mapped[str | None] = mapped_column(Text, nullable=True)
    pitch_low_midi: Mapped[float | None] = mapped_column(Float, nullable=True)
    pitch_high_midi: Mapped[float | None] = mapped_column(Float, nullable=True)
    pitch_median_midi: Mapped[float | None] = mapped_column(Float, nullable=True)
    detected_key: Mapped[str | None] = mapped_column(String, nullable=True)
    mix_json: Mapped[str] = mapped_column(Text, default=DEFAULT_MIX)
    pitch_shift_semitones: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class Playlist(Base):
    __tablename__ = "playlists"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class PlaylistItem(Base):
    __tablename__ = "playlist_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    playlist_id: Mapped[int] = mapped_column(ForeignKey("playlists.id", ondelete="CASCADE"))
    song_id: Mapped[str] = mapped_column(ForeignKey("songs.id", ondelete="CASCADE"))
    position: Mapped[int] = mapped_column(Integer)


class Profile(Base):
    """A person using the app (no login: switching is just a choice)."""

    __tablename__ = "profiles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String)
    color: Mapped[str] = mapped_column(String, default="#8b5cf6")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class VoiceProfile(Base):
    __tablename__ = "voice_profile"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    profile_id: Mapped[int | None] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), nullable=True, unique=True)
    low_midi: Mapped[int] = mapped_column(Integer)
    high_midi: Mapped[int] = mapped_column(Integer)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class AppSetting(Base):
    __tablename__ = "settings"

    key: Mapped[str] = mapped_column(String, primary_key=True)
    value: Mapped[str] = mapped_column(String)


class Score(Base):
    """One game-mode result: a profile singing a song."""

    __tablename__ = "scores"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    profile_id: Mapped[int] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"))
    song_id: Mapped[str] = mapped_column(ForeignKey("songs.id", ondelete="CASCADE"))
    score: Mapped[int] = mapped_column(Integer)
    pitch_score: Mapped[int] = mapped_column(Integer)
    follow_score: Mapped[int] = mapped_column(Integer)
    pitch_shift: Mapped[int] = mapped_column(Integer, default=0)
    details_json: Mapped[str] = mapped_column(Text, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Jam(Base):
    """A jam session (issue #14): players + playlist + who sings what."""

    __tablename__ = "jams"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    playlist_id: Mapped[int | None] = mapped_column(ForeignKey("playlists.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class JamPlayer(Base):
    __tablename__ = "jam_players"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    jam_id: Mapped[int] = mapped_column(ForeignKey("jams.id", ondelete="CASCADE"))
    profile_id: Mapped[int | None] = mapped_column(ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True)
    name: Mapped[str] = mapped_column(String)
    color: Mapped[str] = mapped_column(String, default="#8b5cf6")


class JamPick(Base):
    __tablename__ = "jam_picks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    jam_id: Mapped[int] = mapped_column(ForeignKey("jams.id", ondelete="CASCADE"))
    song_id: Mapped[str] = mapped_column(ForeignKey("songs.id", ondelete="CASCADE"))
    player_id: Mapped[int] = mapped_column(ForeignKey("jam_players.id", ondelete="CASCADE"))


class JamResult(Base):
    __tablename__ = "jam_results"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    jam_id: Mapped[int] = mapped_column(ForeignKey("jams.id", ondelete="CASCADE"))
    song_id: Mapped[str] = mapped_column(ForeignKey("songs.id", ondelete="CASCADE"))
    player_id: Mapped[int] = mapped_column(ForeignKey("jam_players.id", ondelete="CASCADE"))
    score: Mapped[int] = mapped_column(Integer)
    pitch_score: Mapped[int] = mapped_column(Integer)
    follow_score: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
