# SPDX-License-Identifier: GPL-3.0-only
"""The daemon's virtual input devices (uinput). Linux only: python-evdev is imported when they are made.

The game pad poses as an Xbox One Elite 2 so that Steam offers its four back buttons. Keyboard and mouse are two devices:
mixed in one, the mouse did not work.
"""
from __future__ import annotations

import logging

from app import outputs

log = logging.getLogger(__name__)

PAD_NAME = "Virtual Xbox One Elite 2 pad"
KEYBOARD_NAME = "HIX Virtual Keyboard"
MOUSE_NAME = "HIX Virtual Mouse"
REL_HWHEEL = 6


def _make_pad():
    from evdev import AbsInfo, UInput

    stick = AbsInfo(value=0, min=outputs.STICK_MIN, max=outputs.STICK_MAX, fuzz=16, flat=128, resolution=0)
    trigger = AbsInfo(value=0, min=0, max=outputs.TRIGGER_MAX, fuzz=0, flat=0, resolution=0)
    hat = AbsInfo(value=0, min=-1, max=1, fuzz=0, flat=0, resolution=0)
    keys = [outputs.BTN_A, outputs.BTN_B, outputs.BTN_X, outputs.BTN_Y, outputs.BTN_TL, outputs.BTN_TR, outputs.BTN_SELECT,
            outputs.BTN_START, outputs.BTN_MODE, outputs.BTN_THUMBL, outputs.BTN_THUMBR, outputs.BTN_GRIPL, outputs.BTN_GRIPR,
            outputs.BTN_GRIPL2, outputs.BTN_GRIPR2]
    axes = [(outputs.ABS_X, stick), (outputs.ABS_Y, stick), (outputs.ABS_RX, stick), (outputs.ABS_RY, stick),
            (outputs.ABS_Z, trigger), (outputs.ABS_RZ, trigger), (outputs.ABS_HAT0X, hat), (outputs.ABS_HAT0Y, hat)]
    return UInput({outputs.EV_KEY: keys, outputs.EV_ABS: axes}, name=PAD_NAME, vendor=0x045E, product=0x0B00, version=1, bustype=3)


def _make_keyboard():
    from evdev import UInput

    return UInput({outputs.EV_KEY: sorted(outputs.KEYBOARD.values())}, name=KEYBOARD_NAME)


def _make_mouse():
    from evdev import UInput

    buttons = [outputs.BTN_LEFT, outputs.BTN_RIGHT, outputs.BTN_MIDDLE, outputs.BTN_SIDE, outputs.BTN_EXTRA]
    return UInput({outputs.EV_KEY: buttons, outputs.EV_REL: [outputs.REL_X, outputs.REL_Y, outputs.REL_WHEEL, REL_HWHEEL]},
                  name=MOUSE_NAME)


MAKERS = {"gamepad": _make_pad, "keyboard": _make_keyboard, "mouse": _make_mouse}


class VirtualDevices:
    """A sink for the emitter. Only the devices asked for exist."""

    def __init__(self):
        self.devices: dict[str, object] = {}

    def ensure(self, needed: set[str]) -> None:
        for name in list(self.devices):
            if name not in needed:
                self.devices.pop(name).close()
                log.info("virtual %s removed", name)
        for name in needed:
            if name not in self.devices:
                self.devices[name] = MAKERS[name]()
                log.info("virtual %s created", name)

    def _write(self, device: str, kind: int, code: int, value: int) -> None:
        target = self.devices.get(device)
        if target is not None:
            target.write(kind, code, value)

    def key(self, device: str, code: int, down: bool) -> None:
        self._write(device, outputs.EV_KEY, code, int(down))

    def axis(self, device: str, code: int, value: int) -> None:
        self._write(device, outputs.EV_ABS, code, value)

    def wheel(self, steps: int) -> None:
        self._write("mouse", outputs.EV_REL, outputs.REL_WHEEL, steps)

    def relative(self, code: int, value: int) -> None:
        self._write("mouse", outputs.EV_REL, code, value)

    def sync(self, device: str) -> None:
        target = self.devices.get(device)
        if target is not None:
            target.syn()
