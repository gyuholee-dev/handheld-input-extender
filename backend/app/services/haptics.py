# SPDX-License-Identifier: GPL-3.0-only
"""The short vibration of a touch: force feedback written to the pad InputPlumber keeps open for rumble. Linux only.
It does not follow Steam's vibration settings, so the app has its own switch."""
from __future__ import annotations

import logging

log = logging.getLogger(__name__)

STRENGTHS = {"low": (0.25, 30), "mid": (0.5, 30), "high": (1.0, 60)}   # (part of full force, milliseconds)


def motors(strength: str, side: str) -> tuple[int, int, int]:
    """(left motor, right motor, milliseconds)."""
    level, duration = STRENGTHS[strength]
    force = round(level * 0xFFFF)
    return (force if side in ("left", "both") else 0, force if side in ("right", "both") else 0, duration)


class Haptics:
    def __init__(self, device_name: str, left_right: bool):
        self.device_name = device_name
        self.left_right = left_right
        self.device = None
        self.effects: dict[tuple[int, int, int], int] = {}

    def click(self, strength: str, side: str) -> None:
        from evdev import ecodes, ff

        key = motors(strength, side if self.left_right else "both")
        try:
            if self.device is None:
                from app.services.grabbers import find

                self.device = find(self.device_name)
            if key not in self.effects:
                left, right, duration = key
                effect = ff.Effect(ecodes.FF_RUMBLE, -1, 0, ff.Trigger(0, 0), ff.Replay(duration, 0),
                                   ff.EffectType(ff_rumble_effect=ff.Rumble(strong_magnitude=left, weak_magnitude=right)))
                self.effects[key] = self.device.upload_effect(effect)
            self.device.write(ecodes.EV_FF, self.effects[key], 1)
        except OSError as error:
            log.warning("vibration failed: %s", error)
            self.close()

    def close(self) -> None:
        if self.device is not None:
            try:
                for identifier in self.effects.values():
                    self.device.erase_effect(identifier)
                self.device.close()
            except OSError:
                pass
        self.device = None
        self.effects.clear()
