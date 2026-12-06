"""Pure helpers for playlist ordering (testable without a database)."""
from __future__ import annotations

from collections.abc import Sequence

from ..errors import UserFacingError


def validate_permutation(current_ids: Sequence[int], new_ids: Sequence[int]) -> list[int]:
    """`new_ids` must contain exactly the current item ids, each once, in any order."""
    new = list(new_ids)
    if len(new) != len(set(new)) or sorted(new) != sorted(current_ids):
        raise UserFacingError("A nova ordem deve conter exatamente os itens da playlist, sem repetir.")
    return new


def compact_positions(ordered_ids: Sequence[int]) -> dict[int, int]:
    """item_id -> position 0..n-1 following the given order."""
    return {item_id: pos for pos, item_id in enumerate(ordered_ids)}
