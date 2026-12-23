# SPDX-License-Identifier: GPL-3.0-only
"""Body buttons as an effect of the profile: InputPlumber's profile (inputplumber.py)."""
from __future__ import annotations

from app.services.inputplumber import InputPlumber, handled_buttons, holders, taken_over, uses_profile


class RemapEffect:
    """Body buttons: an InputPlumber profile, loaded only when the mapping changes or was lost."""

    def __init__(self, backend: InputPlumber):
        self.backend = backend
        self.loaded: tuple | None = None

    def apply(self, profile, settings) -> None:
        buttons = handled_buttons(profile, self.backend.device)      # a change of the others is nothing to InputPlumber
        wanted = (profile.id, tuple(sorted((s, tuple((o.type, o.key, o.value) for o in chosen)) for s, chosen in buttons.items())),
                  tuple(sorted(taken_over(profile, self.backend.device))),
                  tuple(sorted(holders(profile, self.backend.device).items()))) if uses_profile(profile, self.backend.device) else ()
        if wanted == self.loaded and self.backend.healthy():
            return
        self.loaded = None
        self.backend.apply(profile)
        self.loaded = wanted

    def heard(self, kind: str, name: str | None) -> bool:
        return self.backend.heard(kind, name)

    def healthy(self) -> bool:
        return self.backend.healthy()
