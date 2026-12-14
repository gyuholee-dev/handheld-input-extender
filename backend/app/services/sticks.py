# SPDX-License-Identifier: GPL-3.0-only
"""The sticks as a mouse while the buttons work the device's own app: the right one moves the pointer, the left one scrolls
what is under it (the settings can swap them). InputPlumber sends the sticks nowhere then, their position is read from the controller's reports and the
daemon moves a mouse of its own. Not by way of Steam: what its desktop layout does with a stick is the user's to change.

No timer: the reports come all the time (125 a second on the Legion Go 2), also while a stick is held still, and each one
moves by what has passed since the last."""
from __future__ import annotations

import math
import time

from app import outputs
from app.devicedef import Device
from app.schemas import CONTROL_ID
from app.services import analog
from app.services.grabbers import Grabber
from app.services.virtualdev import REL_HWHEEL, REL_HWHEEL_HI_RES, REL_WHEEL_HI_RES, VirtualDevices

# tuned by hand; the pointer against Steam's mouse stick. The settings scale the two speeds.
DEADZONE = 0.15         # of the way to the rim: nothing moves within it
TOP_SPEED = 2000.0      # counts a second at the rim (the desktop's pointer acceleration comes on top)
TOP_SCROLL = 1800.0     # of the fine wheel a second at the rim: 120 are a notch
CURVE = 2.0             # above 1: slower than the stick near the middle, for small movements
NOTCH = 120
LONGEST_STEP = 0.05     # seconds: a late report does not make a jump


def speed(out: float) -> float:
    """From 0 to 1: how fast for a stick that far from the middle."""
    return 0.0 if out <= DEADZONE else ((min(1.0, out) - DEADZONE) / (1 - DEADZONE)) ** CURVE


def velocity(x: float, y: float) -> tuple[float, float]:
    """The pointer's speed for a stick at (x, y), each from -1 to 1: the stick's direction, faster the further out."""
    out = math.hypot(x, y)
    if not speed(out):
        return 0.0, 0.0
    return x / out * TOP_SPEED * speed(out), y / out * TOP_SPEED * speed(out)


def scrolling(x: float, y: float) -> tuple[float, float]:
    """The wheel's speed (sideways, up and down) for a stick at (x, y). One way at a time, that of the axis further out: a
    thumb that pushes up does not drift sideways. Up and right are positive, as a wheel has them."""
    fast = TOP_SCROLL * speed(math.hypot(x, y))
    if abs(x) > abs(y):
        return math.copysign(fast, x), 0.0
    return 0.0, math.copysign(fast, -y)


class Part:
    """What is left of a whole count for the next report (slow movement is not lost), for one stick."""

    def __init__(self):
        self.left = [0.0, 0.0]

    def take(self, velocity: tuple[float, float], passed: float) -> list[int]:
        """The whole counts to send now."""
        if velocity == (0.0, 0.0):
            self.left = [0.0, 0.0]
            return [0, 0]
        counts = []
        for axis in (0, 1):
            self.left[axis] += velocity[axis] * passed
            counts.append(int(self.left[axis]))
            self.left[axis] -= counts[axis]
        return counts


class StickMouse:
    def __init__(self, device: Device, hidraw=analog.find_hidraw, grabber=Grabber,
                 mouse: VirtualDevices | None = None, clock=time.monotonic):
        self.device = device
        self.hidraw, self.grabber, self.clock = hidraw, grabber, clock
        self.mouse = mouse or VirtualDevices()
        self.reader = None
        self.last = 0.0
        self.pointer_factor = self.scroll_factor = 1.0
        self.swapped = False
        self._rest()

    def _rest(self) -> None:
        self.pointer, self.wheel = Part(), Part()
        self.notches = [0, 0]       # of the fine wheel, towards the next whole notch

    def apply(self, profile, settings) -> None:
        if settings:
            self.pointer_factor = settings.app_control.pointer_speed / 100
            self.scroll_factor = settings.app_control.scroll_speed / 100
            self.swapped = settings.app_control.swap_sticks
        spec = self.device.analog
        wanted = profile.id == CONTROL_ID and bool(spec) and bool(spec.sticks)
        if self.reader and (not wanted or not self.reader.alive):
            self.close()
        if wanted and not self.reader:
            self.mouse.ensure({"pointer"})      # made once and kept: a device coming and going costs time
            self._rest()
            self.last = self.clock()
            self.reader = self.grabber(self.hidraw(spec), self._report, grab=False)

    def healthy(self) -> bool:
        return not self.reader or self.reader.alive

    def _report(self, data: bytes) -> None:
        now = self.clock()
        passed, self.last = min(LONGEST_STEP, now - self.last), now
        sticks = analog.decode(data, self.device.analog)
        pointing, turning = ("LeftStick", "RightStick") if self.swapped else ("RightStick", "LeftStick")
        move = velocity(*sticks.get(pointing, (0.0, 0.0)))
        scroll = scrolling(*sticks.get(turning, (0.0, 0.0)))
        moved = self.pointer.take((move[0] * self.pointer_factor, move[1] * self.pointer_factor), passed)
        turned = self.wheel.take((scroll[0] * self.scroll_factor, scroll[1] * self.scroll_factor), passed)
        sent = False
        for code, value in zip((outputs.REL_X, outputs.REL_Y), moved):
            if value:
                self.mouse.relative(code, value, "pointer")
                sent = True
        for axis, (fine, whole) in enumerate(((REL_HWHEEL_HI_RES, REL_HWHEEL), (REL_WHEEL_HI_RES, outputs.REL_WHEEL))):
            if not turned[axis]:
                continue
            self.mouse.relative(fine, turned[axis], "pointer")
            sent = True
            # what reads no fine wheel gets a notch for every 120 of it
            self.notches[axis] += turned[axis]
            notches = int(self.notches[axis] / NOTCH)
            if notches:
                self.notches[axis] -= notches * NOTCH
                self.mouse.relative(whole, notches, "pointer")
        if sent:
            self.mouse.sync("pointer")

    def close(self) -> None:
        if self.reader:
            self.reader.close()
            self.reader = None
