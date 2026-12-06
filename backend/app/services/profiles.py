"""Profile helpers shared by routers (issue #12)."""
from __future__ import annotations

from sqlalchemy.orm import Session

from ..errors import UserFacingError
from ..models import Profile, VoiceProfile


def resolve_profile(session: Session, profile_id: int | None) -> Profile:
    """The requested profile, or the first one when none is given."""
    if profile_id is None:
        profile = session.query(Profile).order_by(Profile.id).first()
    else:
        profile = session.get(Profile, profile_id)
    if profile is None:
        raise UserFacingError("Perfil não encontrado.", 404)
    return profile


def voice_for(session: Session, profile_id: int | None) -> VoiceProfile | None:
    if profile_id is None:
        profile = session.query(Profile).order_by(Profile.id).first()
        profile_id = profile.id if profile else None
    if profile_id is None:
        return None
    return session.query(VoiceProfile).filter(VoiceProfile.profile_id == profile_id).first()
