# SPDX-License-Identifier: GPL-3.0-only
"""The left stick as the direction pad, while the buttons work the device's own app: InputPlumber sends the stick nowhere
then, and its position is read from the controller's reports."""
from __future__ import annotations

import logging
from typing import Callable

from app.devicedef import Device
from app.schemas import CONTROL_ID
from app.services import analog
from app.services.grabbers import Grabber

log = logging.getLogger(__name__)

ON, OFF = 72, 48      # how far from the middle (of 127) a direction starts and ends: apart, so that it does not flicker


class StickArrows:
    def __init__(self, device: Device, hidraw=analog.find_hidraw, grabber=Grabber):
        self.device = device
        self.hidraw, self.grabber = hidraw, grabber
        self.told: Callable[[str, bool], None] = lambda source, pressed: None
        self.reader = None
        self.held: str | None = None

    def apply(self, profile, settings) -> None:
        spec = self.device.analog
        wanted = profile.id == CONTROL_ID and bool(spec) and "LeftStick" in spec.sticks
        if self.reader and (not wanted or not self.reader.alive):
            self.close()
        if wanted and not self.reader:
            self.reader = self.grabber(self.hidraw(spec), self._report, grab=False)

    def healthy(self) -> bool:
        return not self.reader or self.reader.alive

    def direction(self, x: int, y: int) -> str | None:
        """One direction at a time: that of the axis further from the middle. The held one lasts down to OFF."""
        away = {"DPadLeft": 128 - x, "DPadRight": x - 128, "DPadUp": 128 - y, "DPadDown": y - 128}
        furthest = max(away, key=away.get)
        if away[furthest] >= ON:
            return furthest
        return self.held if self.held and away[self.held] >= OFF else None

    def _report(self, data: bytes) -> None:
        stick = self.device.analog.sticks["LeftStick"]
        self._hold(self.direction(data[stick.x], data[stick.y]))

    def _hold(self, direction: str | None) -> None:
        if direction == self.held:
            return
        before, self.held = self.held, direction
        if before:
            self.told(before, False)
        if direction:
            self.told(direction, True)

    def close(self) -> None:
        if self.reader:
            self.reader.close()
            self.reader = None
        self._hold(None)
