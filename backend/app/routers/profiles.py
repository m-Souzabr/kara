from __future__ import annotations

import re

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..db import get_session
from ..errors import UserFacingError
from ..models import Profile
from ..services.profiles import resolve_profile, voice_for

router = APIRouter(prefix="/profiles")

_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")
MAX_NAME = 40


class ProfileIn(BaseModel):
    name: str
    color: str | None = None


class ProfilePatch(BaseModel):
    name: str | None = None
    color: str | None = None


def profile_out(session: Session, profile: Profile) -> dict:
    voice = voice_for(session, profile.id)
    return {
        "id": profile.id,
        "name": profile.name,
        "color": profile.color,
        "low_midi": voice.low_midi if voice else None,
        "high_midi": voice.high_midi if voice else None,
    }


def _clean_name(name: str) -> str:
    name = name.strip()
    if not name:
        raise UserFacingError("Informe o nome do perfil.")
    if len(name) > MAX_NAME:
        raise UserFacingError(f"O nome pode ter até {MAX_NAME} caracteres.")
    return name


def _clean_color(color: str) -> str:
    if not _COLOR.match(color):
        raise UserFacingError("Cor inválida.")
    return color.lower()


@router.get("")
def list_profiles(session: Session = Depends(get_session)) -> list[dict]:
    return [profile_out(session, p) for p in session.query(Profile).order_by(Profile.id)]


@router.post("", status_code=201)
def create_profile(body: ProfileIn, session: Session = Depends(get_session)) -> dict:
    profile = Profile(name=_clean_name(body.name))
    if body.color:
        profile.color = _clean_color(body.color)
    session.add(profile)
    session.commit()
    return profile_out(session, profile)


@router.patch("/{profile_id}")
def patch_profile(profile_id: int, body: ProfilePatch, session: Session = Depends(get_session)) -> dict:
    profile = resolve_profile(session, profile_id)
    if body.name is not None:
        profile.name = _clean_name(body.name)
    if body.color is not None:
        profile.color = _clean_color(body.color)
    session.commit()
    return profile_out(session, profile)


@router.delete("/{profile_id}", status_code=204)
def delete_profile(profile_id: int, session: Session = Depends(get_session)) -> None:
    profile = resolve_profile(session, profile_id)
    if session.query(Profile).count() <= 1:
        raise UserFacingError("Não é possível apagar o único perfil.")
    from ..services.coach.takes import delete_files_of

    delete_files_of(session, profile_id=profile.id)
    session.delete(profile)  # voice profile and coach takes go with it (ON DELETE CASCADE)
    session.commit()
