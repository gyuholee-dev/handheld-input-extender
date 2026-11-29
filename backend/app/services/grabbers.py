# SPDX-License-Identifier: GPL-3.0-only
"""Taking an input device for the daemon alone (EVIOCGRAB) and reading it in a thread. Linux only.

A grab ends by itself when the process ends, so a crash leaves the touchscreen and the mouse working.
"""
from __future__ import annotations

import logging
import select
import threading
from typing import Callable

log = logging.getLogger(__name__)


class DeviceMissing(OSError):
    pass


def find(name: str, needs_abs: int | None = None):
    import evdev

    for path in evdev.list_devices():
        device = evdev.InputDevice(path)
        if device.name == name:
            codes = [code for code, _ in device.capabilities().get(evdev.ecodes.EV_ABS, [])]
            if needs_abs is None or needs_abs in codes:
                return device
        device.close()
    raise DeviceMissing(f"input device not found: {name}")


class Grabber:
    def __init__(self, device, handle: Callable, lost: Callable[[], None] = lambda: None):
        self.device = device
        self.handle = handle
        self.lost = lost
        self.stopping = threading.Event()
        self.alive = True
        device.grab()
        self.thread = threading.Thread(target=self._run, name=f"grab {device.name}", daemon=True)
        self.thread.start()

    def _run(self) -> None:
        try:
            while not self.stopping.is_set():
                if select.select([self.device.fd], [], [], 0.2)[0]:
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
            for release in (self.device.ungrab, self.device.close):
                try:
                    release()
                except OSError:
                    pass

    def close(self) -> None:
        self.stopping.set()
        self.thread.join(timeout=2)
