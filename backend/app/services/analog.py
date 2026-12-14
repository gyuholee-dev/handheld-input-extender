# SPDX-License-Identifier: GPL-3.0-only
"""Sticks and triggers, done by the daemon. It reads the reports of the body controller along with InputPlumber and sends:

  analogs         the input's value times the sensitivity, to the analog output it is mapped to
  analog_buttons  buttons that are held while the input is pushed past a threshold

The profile that InputPlumber has takes these inputs out (and the outputs they go to): what reaches the game from them is
only what is sent from here. Linux only for the reader; the rest is plain computing.
"""
from __future__ import annotations

import logging
import math
import os
import threading
from pathlib import Path
from typing import Callable

from app.devicedef import AnalogReport
from app.schemas import Analog, AnalogButtons, Output
from app.services.grabbers import DeviceMissing

log = logging.getLogger(__name__)

SYSFS = Path("/sys/class/hidraw")
STICK_RANGE = 127.0          # the far end is 127 from the middle (128), the near end 128: the near end is clamped
MIDDLE = 128
DIRECTIONS = ("up", "down", "left", "right")
MAX_HYSTERESIS = 0.1


def output_capability(name: str) -> str:
    return f"Gamepad:Axis:{name}" if name.endswith("Stick") else f"Gamepad:Trigger:{name}"


def decode(report: bytes, spec: AnalogReport) -> dict[str, tuple[float, float] | float]:
    """Sticks as (x, y) from -1 to 1 (up and left are negative, as InputPlumber wants them), triggers from 0 to 1."""
    values: dict[str, tuple[float, float] | float] = {}
    for name, stick in spec.sticks.items():
        values[name] = tuple(max(-1.0, min(1.0, (report[offset] - MIDDLE) / STICK_RANGE)) for offset in (stick.x, stick.y))
    for name, offset in spec.triggers.items():
        values[name] = report[offset] / 255
    return values


def scale(value: tuple[float, float] | float, sensitivity: float) -> tuple[float, float] | float:
    """A stick keeps its direction and stops at the rim; a trigger stops at full."""
    if isinstance(value, tuple):
        x, y = value[0] * sensitivity, value[1] * sensitivity
        length = math.hypot(x, y)
        return (x / length, y / length) if length > 1 else (x, y)
    return min(1.0, value * sensitivity)


def pushed(name: str, value, threshold: float, held: set[str]) -> set[str]:
    """Which buttons of an input are down. One that is down stays down until the input is clearly back."""
    margin = min(MAX_HYSTERESIS, threshold / 2)

    def past(amount: float, button: str) -> bool:
        return amount > threshold - (margin if button in held else 0)

    if not isinstance(value, tuple):
        return {"pull"} if past(value, "pull") else set()
    x, y = value
    amounts = {"up": -y, "down": y, "left": -x, "right": x}
    return {button for button, amount in amounts.items() if past(amount, button)}


CROSS_DEADZONE = 0.1      # of a stick's direction sent to a trigger: a stick at rest is not quite in the middle


def combine(analogs: dict[str, Analog], values: dict) -> dict[str, tuple[float, float] | float]:
    """What each analog output gets from all the inputs that go to it, added up and held within its range."""
    total: dict = {}

    def stick(name: str, x: float, y: float) -> None:
        before = total.get(name, (0.0, 0.0))
        total[name] = (before[0] + x, before[1] + y)

    def trigger(name: str, amount: float) -> None:
        total[name] = total.get(name, 0.0) + amount

    for source, analog in analogs.items():
        if source not in values:
            continue
        value = scale(values[source], analog.sensitivity)
        if not isinstance(value, tuple):
            trigger(analog.output, value)
        elif not analog.directions:
            stick(analog.output, *value)
        else:
            x, y = value
            for direction, amount in (("up", -y), ("down", y), ("left", -x), ("right", x)):
                target, _, way = analog.directions.get(direction, f"{analog.output}:{direction}").partition(":")
                amount = max(0.0, amount)
                if way:
                    stick(target, amount * {"left": -1, "right": 1}.get(way, 0), amount * {"up": -1, "down": 1}.get(way, 0))
                elif target != "none":
                    trigger(target, max(0.0, amount - CROSS_DEADZONE) / (1 - CROSS_DEADZONE))
    return {name: scale(value, 1.0) for name, value in total.items()}


class AnalogMapper:
    """The mapping of one profile. feed() takes what decode() returns, one report at a time."""

    def __init__(self, analogs: dict[str, Analog], buttons: dict[str, AnalogButtons],
                 send: Callable[[str, tuple[float, float] | float], None], press: Callable[[list[Output], bool], None]):
        self.analogs, self.buttons = analogs, buttons
        self.send, self.press = send, press
        self.last: dict[str, tuple[float, float] | float] = {}
        self.held: dict[str, set[str]] = {name: set() for name in buttons}
        self.values: dict = {}            # the newest report
        self.lock = threading.Lock()      # its own: the reading thread must not wait for whoever is ending it
        self.stopped = False

    def feed(self, values: dict) -> None:
        with self.lock:
            if not self.stopped:      # a report that was already read when everything was let go presses nothing again
                self.values = values
                self._feed(values)

    def change(self, analogs: dict[str, Analog], buttons: dict[str, AnalogButtons]) -> None:
        """Another mapping while the reading goes on, put into effect at once. What it does the same stays as it is: nothing
        goes to the middle or is let go in between."""
        with self.lock:
            for source, held in self.held.items():
                old = self.buttons[source].outputs
                new = buttons[source].outputs if source in buttons else {}
                for button in [b for b in held if old.get(b) != new.get(b)]:
                    if button in old:
                        self.press(old[button], False)
                    held.discard(button)
            targets = {name for analog in analogs.values() for name in analog.targets()}
            for output in [o for o in self.last if o not in targets]:      # nothing goes there any more
                out = self.last.pop(output)
                self.send(output_capability(output), (0.0, 0.0) if isinstance(out, tuple) else 0.0)
            self.analogs, self.buttons = analogs, buttons
            self.held = {name: self.held.get(name, set()) for name in buttons}
            self._feed(self.values)

    def _feed(self, values: dict) -> None:
        for output, out in combine(self.analogs, values).items():
            zero = (0.0, 0.0) if isinstance(out, tuple) else 0.0
            if out != self.last.get(output, zero):
                self.last[output] = out
                self.send(output_capability(output), out)
        for source, converted in self.buttons.items():
            if source in values:
                now = pushed(source, values[source], converted.threshold, self.held[source])
                for button in (b for b in now - self.held[source] if b in converted.outputs):
                    self.press(converted.outputs[button], True)
                for button in (b for b in self.held[source] - now if b in converted.outputs):
                    self.press(converted.outputs[button], False)
                self.held[source] = now

    def stop(self) -> None:
        """Everything is let go and the outputs go back to the middle. Nothing is sent after this."""
        with self.lock:
            self.stopped = True
            self._let_go()

    def _let_go(self) -> None:
        for source, converted in self.buttons.items():
            for button in self.held[source]:
                if button in converted.outputs:
                    self.press(converted.outputs[button], False)
            self.held[source] = set()
        for output, out in self.last.items():
            self.send(output_capability(output), (0.0, 0.0) if isinstance(out, tuple) else 0.0)
        self.last = {}


class HidrawSource:
    """A hidraw node read for reports. read() gives the newest report only: one that was waiting is out of date."""

    name = "hidraw"

    def __init__(self, path: str, size: int):
        self.path, self.size = path, size
        self.fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)

    def read(self) -> list[bytes]:
        newest = None
        while True:
            try:
                data = os.read(self.fd, self.size)
            except BlockingIOError:
                break
            if not data:      # the end of the file: the device is gone
                raise OSError("hidraw closed")
            if len(data) == self.size:
                newest = data
        return [newest] if newest else []

    def close(self) -> None:
        os.close(self.fd)


def find_hidraw(spec: AnalogReport, sysfs: Path = SYSFS) -> HidrawSource:
    """The node of the HID interface the definition names."""
    wanted = f"{spec.vendor_id:08X}:{spec.product_id:08X}"
    for node in sorted(sysfs.glob("hidraw*")):
        try:
            ids = next(line.split("=")[1] for line in (node / "device" / "uevent").read_text().splitlines() if line.startswith("HID_ID="))
            interface = int((node / "device" / ".." / "bInterfaceNumber").read_text().strip())
        except (OSError, StopIteration, ValueError, IndexError):
            continue
        if ids.upper().endswith(wanted) and interface == spec.interface:
            return HidrawSource(f"/dev/{node.name}", spec.size)
    raise DeviceMissing(f"hidraw interface not found: {wanted} interface {spec.interface}")
