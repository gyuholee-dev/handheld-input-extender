# SPDX-License-Identifier: GPL-3.0-only
"""What is on the overlay at a given moment. Pure: the daemon says what the profile and the fingers are, this says what to draw.

  always   the regions are shown all the time
  touch    only the regions that are being pressed are shown, and for hide_delay_ms after they were let go
A pressed region is filled stronger and gets a bright edge; after the finger lifts the effect fades out.
A page region is never drawn: its page is on the built-in screen only while the game is on another one, and the overlay is
only there while it is not.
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
    kind: str = "button"                       # button, stick or slider
    value: tuple[float, float] | float | None = None     # a stick (x, y) or a slider 0..1 while a finger is on it
    horizontal: bool = False                   # a slider along its width


class OverlayModel:
    def __init__(self):
        self.state: dict = {"regions": []}
        self.released: dict[str, float] = {}      # region id -> when the finger left it
        self.pressed: set[str] = set()

    def update(self, state: dict, now: float) -> None:
        pressed = set(state.get("pressed", []))
        for identifier in self.pressed - pressed:
            self.released[identifier] = now
        for identifier in pressed:
            self.released.pop(identifier, None)
        self.pressed = pressed
        self.state = state

    def _delay(self) -> float:
        return self.state.get("hide_delay_ms", 0) / 1000

    def _shown(self, identifier: str, now: float) -> bool:
        if self.state.get("mode") != "touch" or identifier in self.pressed:
            return True
        since = self.released.get(identifier)
        return since is not None and now - since < self._delay()

    def _glow(self, identifier: str, now: float) -> int:
        if identifier in self.pressed:
            return FADE_STEPS
        since = self.released.get(identifier)
        if since is None or now - since >= FADE_SECONDS:
            return 0
        return max(1, int((1 - (now - since) / FADE_SECONDS) * FADE_STEPS))

    def boxes(self, now: float) -> list[Box]:
        values = self.state.get("values", {})
        return [Box(r["id"], r["x"], r["y"], r["w"], r["h"], r.get("label") or "", self._glow(r["id"], now), r.get("kind", "button"),
                    tuple(values[r["id"]]) if isinstance(values.get(r["id"]), list) else values.get(r["id"]), bool(r.get("horizontal")))
                for r in self.state.get("regions", []) if r.get("kind") != "page" and self._shown(r["id"], now)]

    def next_change(self, now: float) -> float | None:
        """Seconds until the picture changes by itself, or None."""
        waits = [FADE_SECONDS / FADE_STEPS for since in self.released.values() if now - since < FADE_SECONDS]
        if self.state.get("mode") == "touch":
            waits += [self._delay() - (now - since) for identifier, since in self.released.items()
                      if identifier not in self.pressed and now - since < self._delay()]
        return min(waits) if waits else None
