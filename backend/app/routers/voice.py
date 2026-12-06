from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..db import get_session
from ..errors import UserFacingError
from ..models import VoiceProfile
from ..services.profiles import resolve_profile, voice_for

router = APIRouter(prefix="/voice-profile")


class VoiceIn(BaseModel):
    low_midi: float
    high_midi: float


def _out(profile: VoiceProfile | None) -> dict:
    if profile is None:
        return {"low_midi": None, "high_midi": None}
    return {"low_midi": profile.low_midi, "high_midi": profile.high_midi}


@router.get("")
def read_profile(profile_id: int | None = None, session: Session = Depends(get_session)) -> dict:
    owner = resolve_profile(session, profile_id)
    return _out(voice_for(session, owner.id))


@router.put("")
def write_profile(body: VoiceIn, profile_id: int | None = None, session: Session = Depends(get_session)) -> dict:
    low, high = round(body.low_midi), round(body.high_midi)  # whole semitones
    if not (24 <= low <= 108 and 24 <= high <= 108) or low >= high:
        raise UserFacingError("Faixa inválida: a nota mais grave deve ser menor que a mais aguda.")
    owner = resolve_profile(session, profile_id)
    profile = voice_for(session, owner.id)
    if profile is None:
        profile = VoiceProfile(profile_id=owner.id, low_midi=low, high_midi=high)
        session.add(profile)
    else:
        profile.low_midi, profile.high_midi = low, high
    session.commit()
    return _out(profile)
