# SPDX-License-Identifier: GPL-3.0-only
"""The daemon's virtual input devices (uinput). Linux only: python-evdev is imported when they are made.

Keyboard and mouse are two devices: mixed in one, the mouse did not work. There is no virtual game pad: game pad outputs go
to `pad`, which puts them into the controller InputPlumber already has (a second one would get its own Steam layout).
"""
from __future__ import annotations

import logging
import threading

from app import outputs

log = logging.getLogger(__name__)

KEYBOARD_NAME = "HIX Virtual Keyboard"
MOUSE_NAME = "HIX Virtual Mouse"
POINTER_NAME = "HIX Virtual Pointer"
REL_HWHEEL = 6
REL_WHEEL_HI_RES, REL_HWHEEL_HI_RES = 11, 12      # 120 to a notch of the wheel


def _make_keyboard():
    from evdev import UInput

    # every key code: besides the outputs it passes on the other keys of a grabbed keyboard
    return UInput({outputs.EV_KEY: list(range(1, 249))}, name=KEYBOARD_NAME)


def _make_mouse():
    from evdev import UInput

    buttons = [outputs.BTN_LEFT, outputs.BTN_RIGHT, outputs.BTN_MIDDLE, outputs.BTN_SIDE, outputs.BTN_EXTRA]
    return UInput({outputs.EV_KEY: buttons, outputs.EV_REL: [outputs.REL_X, outputs.REL_Y, outputs.REL_WHEEL, REL_HWHEEL]},
                  name=MOUSE_NAME)


def _make_pointer():
    """The sticks' mouse. A device of its own: one that says it has a fine wheel is read by it alone, and the wheel steps
    of the other mouse would be lost."""
    from evdev import UInput

    return UInput({outputs.EV_KEY: [outputs.BTN_LEFT, outputs.BTN_RIGHT, outputs.BTN_MIDDLE],
                   outputs.EV_REL: [outputs.REL_X, outputs.REL_Y, outputs.REL_WHEEL, REL_HWHEEL,
                                    REL_WHEEL_HI_RES, REL_HWHEEL_HI_RES]}, name=POINTER_NAME)


MAKERS = {"keyboard": _make_keyboard, "mouse": _make_mouse, "pointer": _make_pointer}


class VirtualDevices:
    """A sink for the emitter. Only the devices asked for exist."""

    def __init__(self, pad=None):
        self.pad = pad       # takes the game pad outputs: key(code, down), axis(code, value)
        self.devices: dict[str, object] = {}

    def ensure(self, needed: set[str]) -> None:
        for name in list(self.devices):
            if name not in needed:
                # removing takes the kernel tens of milliseconds: not while input waits
                threading.Thread(target=self.devices.pop(name).close, name="virtual device removal", daemon=True).start()
                log.info("virtual %s removed", name)
        for name in needed:
            if name in MAKERS and name not in self.devices:
                self.devices[name] = MAKERS[name]()
                log.info("virtual %s created", name)

    def _write(self, device: str, kind: int, code: int, value: int) -> None:
        target = self.devices.get(device)
        if target is not None:
            target.write(kind, code, value)

    def key(self, device: str, code: int | str, down: bool) -> None:
        if device == "gamepad":
            if self.pad is not None:
                self.pad.key(code, down)
            return
        self._write(device, outputs.EV_KEY, code, int(down))

    def axis(self, device: str, code: int | tuple, value: float) -> None:
        if device == "gamepad":
            if self.pad is not None:
                self.pad.axis(code, value)
            return
        self._write(device, outputs.EV_ABS, code, int(value))

    def analog(self, capability: str, value: tuple[float, float] | float) -> None:
        """What the daemon sends of a stick or a trigger: (x, y) or a value."""
        if self.pad is not None:
            self.pad.analog(capability, value)

    def relay(self, code: int, value: int) -> None:
        """A key of a grabbed keyboard, passed on as it came (value 2 is the key repeating)."""
        self._write("keyboard", outputs.EV_KEY, code, value)

    def wheel(self, steps: int) -> None:
        self._write("mouse", outputs.EV_REL, outputs.REL_WHEEL, steps)

    def relative(self, code: int, value: int, device: str = "mouse") -> None:
        self._write(device, outputs.EV_REL, code, value)

    def sync(self, device: str) -> None:
        target = self.devices.get(device)
        if target is not None:
            target.syn()
