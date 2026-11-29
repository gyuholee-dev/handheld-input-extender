# SPDX-License-Identifier: GPL-3.0-only
"""What is on the overlay at a given moment. Pure: the daemon says what the profile and the fingers are, this says what to draw.

  always   the regions are shown all the time
  touch    they are shown while a finger is on the screen and for hide_delay_ms after
A pressed region is filled stronger and gets a bright edge; after the finger lifts the effect fades out.
"""
from __future__ import annotations

from dataclasses import dataclass

FADE_SECONDS = 0.2
FADE_STEPS = 4


@dataclass(frozen=True)
class Box:
    id: str
    x: float
    y: float
    w: float
    h: float
    label: str
    glow: int        # 0 = not pressed .. FADE_STEPS = pressed


class OverlayModel:
    def __init__(self):
        self.state: dict = {"regions": []}
        self.released: dict[str, float] = {}      # region id -> when the finger left it
        self.pressed: set[str] = set()
        self.last_touch: float | None = None

    def update(self, state: dict, now: float) -> None:
        pressed = set(state.get("pressed", []))
        for identifier in self.pressed - pressed:
            self.released[identifier] = now
        for identifier in pressed:
            self.released.pop(identifier, None)
        self.pressed = pressed
        if state.get("touching") or self.state.get("touching"):
            self.last_touch = now
        self.state = state

    def _shown(self, now: float) -> bool:
        if self.state.get("mode") != "touch" or self.state.get("touching"):
            return True
        return self.last_touch is not None and now - self.last_touch < self.state.get("hide_delay_ms", 0) / 1000

    def _glow(self, identifier: str, now: float) -> int:
        if identifier in self.pressed:
            return FADE_STEPS
        since = self.released.get(identifier)
        if since is None or now - since >= FADE_SECONDS:
            return 0
        return max(1, int((1 - (now - since) / FADE_SECONDS) * FADE_STEPS))

    def boxes(self, now: float) -> list[Box]:
        if not self._shown(now):
            return []
        return [Box(r["id"], r["x"], r["y"], r["w"], r["h"], r.get("label") or "", self._glow(r["id"], now))
                for r in self.state.get("regions", [])]

    def next_change(self, now: float) -> float | None:
        """Seconds until the picture changes by itself, or None."""
        waits = [FADE_SECONDS / FADE_STEPS for since in self.released.values() if now - since < FADE_SECONDS]
        if self.state.get("mode") == "touch" and not self.state.get("touching") and self.last_touch is not None:
            left = self.last_touch + self.state.get("hide_delay_ms", 0) / 1000 - now
            if left > 0:
                waits.append(left)
        return min(waits) if waits else None
