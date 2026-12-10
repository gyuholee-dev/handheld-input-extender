# SPDX-License-Identifier: GPL-3.0-only
"""Taking an input device for the daemon alone (EVIOCGRAB) and reading it in a thread. Linux only.

A grab ends by itself when the process ends, so a crash leaves the touchscreen and the mouse working.
"""
from __future__ import annotations

import logging
import os
import select
import threading
from typing import Callable

log = logging.getLogger(__name__)


class DeviceMissing(OSError):
    pass


def find(name: str, needs_abs: int | None = None):
    import evdev

    for path in evdev.list_devices():
        try:
            device = evdev.InputDevice(path)
        except OSError:      # a node without a device behind it (seen on the handheld), or one just gone
            continue
        if device.name == name:
            codes = [code for code, _ in device.capabilities().get(evdev.ecodes.EV_ABS, [])]
            if needs_abs is None or needs_abs in codes:
                return device
        device.close()
    raise DeviceMissing(f"input device not found: {name}")


class Grabber:
    """With grab=False the device is only read along: the system keeps receiving what it sends."""

    def __init__(self, device, handle: Callable, lost: Callable[[], None] = lambda: None, grab: bool = True):
        self.device = device
        self.handle = handle
        self.lost = lost
        self.stopping = threading.Event()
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
            for release in (self.device.ungrab, self.device.close) if self.grabbed else (self.device.close,):
                try:
                    release()
                except OSError:
                    pass

    def close(self) -> None:
        if self.stopping.is_set():
            return
        self.stopping.set()
        os.write(self.wake_write, b"x")
        self.thread.join(timeout=2)
        if not self.thread.is_alive():
            os.close(self.wake_read)
            os.close(self.wake_write)
