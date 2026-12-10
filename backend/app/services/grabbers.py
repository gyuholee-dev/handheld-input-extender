# SPDX-License-Identifier: GPL-3.0-only
"""Taking an input device for the daemon alone (EVIOCGRAB) and reading it in a thread. Linux only.

A grab ends by itself when the process ends, so a crash leaves the touchscreen and the mouse working.
"""
from __future__ import annotations

import logging
import os
import select
import threading
from pathlib import Path
from typing import Callable

log = logging.getLogger(__name__)


class DeviceMissing(OSError):
    pass


SYSFS = Path("/sys/class/input")
NODES = Path("/dev/input")


def _has_abs(entry: Path, code: int) -> bool:
    words = (entry / "device" / "capabilities" / "abs").read_text().split()      # hex words of 64 bits, the highest first
    bits = 0
    for word in words:
        bits = bits << 64 | int(word, 16)
    return bool(bits >> code & 1)


def find(name: str, needs_abs: int | None = None, sysfs: Path = SYSFS, opened: Callable | None = None):
    """The input device of that name. Which one it is comes from sysfs, and only that one is opened: closing an event device
    takes the kernel tens of milliseconds for all of them together, which input would have to wait for."""
    if opened is None:
        import evdev

        opened = evdev.InputDevice
    for entry in sorted(sysfs.glob("event*"), key=lambda entry: int(entry.name[5:])):
        try:
            if (entry / "device" / "name").read_text().rstrip("\n") != name or (needs_abs is not None and not _has_abs(entry, needs_abs)):
                continue
            return opened(str(NODES / entry.name))
        except (OSError, ValueError):      # a node without a device behind it (seen on the handheld), or one just gone
            continue
    raise DeviceMissing(f"input device not found: {name}")


class Grabber:
    """With grab=False the device is only read along: the system keeps receiving what it sends."""

    def __init__(self, device, handle: Callable, lost: Callable[[], None] = lambda: None, grab: bool = True):
        self.device = device
        self.handle = handle
        self.lost = lost
        self.stopping = threading.Event()
        self.released = threading.Event()      # nothing is read and the grab is over
        self.alive = True
        self.grabbed = grab
        if grab:
            device.grab()
        self.wake_read, self.wake_write = os.pipe()     # lets close() end the wait without a time limit
        self.thread = threading.Thread(target=self._run, name=f"grab {device.name}", daemon=True)
        self.thread.start()

    def _run(self) -> None:
        try:
            while not self.stopping.is_set():
                if self.device.fd in select.select([self.device.fd, self.wake_read], [], [])[0]:
                    for event in self.device.read():
                        self.handle(event)
        except OSError as error:      # the device went away (InputPlumber restarted)
            log.warning("lost %s: %s", self.device.name, error)
            self.alive = False
            self.lost()
        except Exception:
            log.exception("reading %s failed; the device is released", self.device.name)
            self.alive = False
            self.lost()
        finally:
            if self.grabbed:
                self._quietly(self.device.ungrab)
            self.released.set()
            self._quietly(self.device.close)      # slow, and nobody waits for it

    @staticmethod
    def _quietly(release: Callable[[], None]) -> None:
        try:
            release()
        except OSError:
            pass

    def set_grab(self, grab: bool) -> None:
        """Takes the device for the daemon alone, or goes back to reading along; the reading goes on."""
        if grab != self.grabbed:
            (self.device.grab if grab else self.device.ungrab)()
            self.grabbed = grab

    def close(self) -> None:
        if self.stopping.is_set():
            return
        self.stopping.set()
        os.write(self.wake_write, b"x")
        if self.released.wait(2):
            os.close(self.wake_read)
            os.close(self.wake_write)
