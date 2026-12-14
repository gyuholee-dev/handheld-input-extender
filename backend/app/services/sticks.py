# SPDX-License-Identifier: GPL-3.0-only
"""The left stick as the mouse pointer, while the buttons work the device's own app: InputPlumber sends the stick nowhere
then, its position is read from the controller's reports and the daemon moves a mouse of its own. Not by way of Steam: what
its desktop layout does with a stick is the user's to change.

No timer: the reports come all the time (125 a second on the Legion Go 2), also while the stick is held still, and each one
moves the pointer by what has passed since the last."""
from __future__ import annotations

import math
import time

from app import outputs
from app.devicedef import Device
from app.schemas import CONTROL_ID
from app.services import analog
from app.services.grabbers import Grabber
from app.services.virtualdev import VirtualDevices

# tuned by hand against Steam's right stick: its wide dead zone and high top speed, but not as fast when pushed part of the way
DEADZONE = 0.15         # of the way to the rim: nothing moves within it
TOP_SPEED = 2000.0      # counts a second at the rim (the desktop's pointer acceleration comes on top)
CURVE = 2.0             # above 1: slower than the stick near the middle, for small movements
LONGEST_STEP = 0.05     # seconds: a late report does not make the pointer jump


def velocity(x: float, y: float) -> tuple[float, float]:
    """The pointer's speed for a stick at (x, y), each from -1 to 1: the stick's direction, faster the further out."""
    out = math.hypot(x, y)
    if out <= DEADZONE:
        return 0.0, 0.0
    speed = TOP_SPEED * ((min(1.0, out) - DEADZONE) / (1 - DEADZONE)) ** CURVE
    return x / out * speed, y / out * speed


class StickPointer:
    def __init__(self, device: Device, hidraw=analog.find_hidraw, grabber=Grabber,
                 mouse: VirtualDevices | None = None, clock=time.monotonic):
        self.device = device
        self.hidraw, self.grabber, self.clock = hidraw, grabber, clock
        self.mouse = mouse or VirtualDevices()
        self.reader = None
        self.last = 0.0
        self.rest = [0.0, 0.0]      # what is left of a count, for the next report: slow movement is not lost

    def apply(self, profile, settings) -> None:
        spec = self.device.analog
        wanted = profile.id == CONTROL_ID and bool(spec) and "LeftStick" in spec.sticks
        if self.reader and (not wanted or not self.reader.alive):
            self.close()
        if wanted and not self.reader:
            self.mouse.ensure({"mouse"})      # made once and kept: a device coming and going costs time
            self.rest, self.last = [0.0, 0.0], self.clock()
            self.reader = self.grabber(self.hidraw(spec), self._report, grab=False)

    def healthy(self) -> bool:
        return not self.reader or self.reader.alive

    def _report(self, data: bytes) -> None:
        now = self.clock()
        passed, self.last = min(LONGEST_STEP, now - self.last), now
        speed = velocity(*analog.decode(data, self.device.analog)["LeftStick"])
        if speed == (0.0, 0.0):
            self.rest = [0.0, 0.0]
            return
        moved = False
        for axis, code in enumerate((outputs.REL_X, outputs.REL_Y)):
            self.rest[axis] += speed[axis] * passed
            whole = int(self.rest[axis])
            if whole:
                self.rest[axis] -= whole
                self.mouse.relative(code, whole)
                moved = True
        if moved:
            self.mouse.sync("mouse")

    def close(self) -> None:
        if self.reader:
            self.reader.close()
            self.reader = None
