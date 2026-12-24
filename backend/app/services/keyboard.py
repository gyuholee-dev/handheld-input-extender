# SPDX-License-Identifier: GPL-3.0-only
"""Which the screens are used with: a real keyboard or mouse, or the body controller. The controller reaches them as keys and
mouse buttons too, so those themselves cannot tell. Told here:

  a key of a real keyboard, or a button of a real mouse (USB or Bluetooth), goes down    -> keyboard
  a button of the body controller goes down                -> controller

Only that some key or button went down is looked at, never which; moving a mouse or turning its wheel says nothing. The controller's reports come all the time, so they are only read
while the answer is "keyboard". Nothing is taken from anyone: the devices are only read along.
"""
from __future__ import annotations

import logging
import threading
from pathlib import Path
from typing import Callable

from app.devicedef import Device
from app.services import analog
from app.services.grabbers import NODES, SYSFS, Grabber

log = logging.getLogger(__name__)

BUS_USB, BUS_BLUETOOTH = 3, 5
EV_KEY, KEY_ENTER, KEY_A, BTN_LEFT = 1, 28, 30, 272


def _word(entry: Path, name: str) -> int:
    return int((entry / "device" / name).read_text().strip(), 16)


def keyboards_and_mice(device: Device, sysfs: Path = SYSFS) -> list[str]:
    """The event nodes of the real keyboards (with letters and Enter) and mice (with a left button): on USB or Bluetooth, not
    the body controller's own and not made by a program."""
    found = []
    body = device.analog.vendor_id if device.analog else None
    for entry in sorted(sysfs.glob("event*")):
        try:
            keys = 0
            for word in (entry / "device" / "capabilities" / "key").read_text().split():      # the highest first
                keys = keys << 64 | int(word, 16)
            if not (keys >> KEY_ENTER & 1 and keys >> KEY_A & 1 or keys >> BTN_LEFT & 1) or _word(entry, "id/bustype") not in (BUS_USB, BUS_BLUETOOTH):
                continue
            where = str(entry.resolve())
            if _word(entry, "id/vendor") != body and ("/devices/virtual/" not in where or "/uhid/" in where):
                found.append(entry.name)
        except (OSError, ValueError):      # just gone
            continue
    return found


class KeyboardWatch:
    def __init__(self, device: Device, scan: Callable | None = None, opened: Callable | None = None, hidraw=analog.find_hidraw,
                 grabber=Grabber):
        self.device = device
        self.scan = scan or (lambda: keyboards_and_mice(device))
        self.opened, self.hidraw, self.grabber = opened, hidraw, grabber
        self.told: Callable[[bool], None] = lambda keyboard: None
        self.readers: dict[str, object] = {}
        self.pad = None                  # reads the controller, while the answer is "keyboard"
        self.lock = threading.Lock()

    def apply(self, profile=None, settings=None) -> None:
        """The same whatever the profile: reads the keyboards and mice that are there now."""
        wanted = set(self.scan())
        for node in [node for node, reader in self.readers.items() if not reader.alive]:
            self.readers.pop(node).close()
        for node in set(self.readers) - wanted:
            self.readers.pop(node).close()
        for node in wanted - set(self.readers):
            opened = self.opened
            if opened is None:
                import evdev

                opened = evdev.InputDevice
            try:
                self.readers[node] = self.grabber(opened(str(NODES / node)), self._key, grab=False)
            except OSError as error:
                log.warning("%s is not read: %s", node, error)

    def healthy(self) -> bool:
        """False when a keyboard or a mouse came or went."""
        return set(self.scan()) == {node for node, reader in self.readers.items() if reader.alive}

    def _key(self, event) -> None:
        if event.type != EV_KEY or event.value != 1 or self.pad or not self.device.analog or not self.device.analog.buttons:
            return
        with self.lock:
            if self.pad:
                return
            try:
                self.pad = self.grabber(self.hidraw(self.device.analog), self._report, lost=self._lost, grab=False)
            except OSError as error:      # without the controller there is no way back: stay as it is
                log.warning("the controller is not read: %s", error)
                return
        self.told(True)

    def _lost(self) -> None:
        """The controller cannot be read any more: it is not held on to, and the next key opens it anew."""
        with self.lock:
            pad, self.pad = self.pad, None
        if pad:
            self.told(False)
            threading.Thread(target=pad.close, name="controller read", daemon=True).start()

    def _report(self, data: bytes) -> None:
        if not any(data[index] for index in self.device.analog.buttons):
            return
        with self.lock:
            pad, self.pad = self.pad, None
        if pad:
            self.told(False)
            threading.Thread(target=pad.close, name="controller read", daemon=True).start()      # not from its own thread

    def close(self) -> None:
        with self.lock:
            pad, self.pad = self.pad, None
        for reader in [*self.readers.values(), *([pad] if pad else [])]:
            reader.close()
        self.readers = {}
