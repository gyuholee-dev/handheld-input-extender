# SPDX-License-Identifier: GPL-3.0-only
"""Development installs only (HIX_DEV): what is needed to look into a fault after it has happened, written as it happens to
record.log (logsetup.setup_record).

  body   the button bytes of the controller's own reports: what the device saw
  steam  the button bytes of InputPlumber's controller: what Steam was sent
  keys   the keys and mouse buttons InputPlumber sent
  also   a node of these going away and coming back, suspend and resume

Only changes are written. It reads along in a thread of its own, so nothing on the way of an input waits for it. What the
daemon itself knows (profiles loaded, the app opening and closing, its own outputs) is written where it happens.

Linux only.
"""
from __future__ import annotations

import asyncio
import logging
import os
import struct
import threading
from pathlib import Path
from typing import Callable

from app.devicedef import Device
from app.logsetup import record
from app.services import analog
from app.services.watch import FileWatcher

log = logging.getLogger(__name__)

VIRTUAL_VENDOR = ":000028DE:"      # InputPlumber's controller is a Steam Deck's
VIRTUAL_BUTTONS = slice(8, 16)
KEY_DEVICES = ("InputPlumber Keyboard", "InputPlumber Mouse")
EVENT = struct.Struct("llHHi")     # struct input_event
EV_KEY, REPEAT = 1, 2

Decode = Callable[[bytes], list[str]]


def changes(name: str, kind: Callable[[bytes], object], take: Callable[[bytes], bytes]) -> Decode:
    """Lines for reports of a device: `take` picks the button bytes, `kind` tells which reports are alike."""
    last: dict[object, bytes] = {}

    def decode(data: bytes) -> list[str]:
        which, now = kind(data), take(data)
        before, last[which] = last.get(which), now
        return [] if now == before or (before is None and not any(now)) else [f"{name} {now.hex()}"]

    return decode


def body(device: Device) -> Decode:
    offsets = device.analog.buttons
    return changes("body", lambda data: (data[0], data[2]), lambda data: bytes(data[i] for i in offsets if i < len(data)))


def steam() -> Decode:
    decode = changes("steam", lambda data: 0, lambda data: data[VIRTUAL_BUTTONS])
    return lambda data: decode(data) if data[:3:2] == b"\x01\x09" else []      # the input report; others are answers to Steam


def keys(data: bytes) -> list[str]:
    lines = []
    for offset in range(0, len(data) - EVENT.size + 1, EVENT.size):
        _, _, kind, code, value = EVENT.unpack_from(data, offset)
        if kind == EV_KEY and value != REPEAT:
            lines.append(f"keys {code} {'press' if value else 'release'}")
    return lines


def text(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8")
    except OSError:
        return ""


def nodes(device: Device, sysfs: Path = Path("/sys/class")) -> dict[str, tuple[int, Callable[[], Decode]]]:
    """What is there to be read now: path -> (bytes of one read, what makes its decoder)."""
    found: dict[str, tuple[int, Callable[[], Decode]]] = {}
    if device.analog:
        try:
            source = analog.find_hidraw(device.analog, sysfs / "hidraw")
            source.close()
            found[source.path] = (device.analog.size, lambda: body(device))
        except (OSError, analog.DeviceMissing):
            pass
    for node in sysfs.glob("hidraw/hidraw*"):
        if VIRTUAL_VENDOR in text(node / "device" / "uevent"):
            found[f"/dev/{node.name}"] = (64, steam)
    for node in sysfs.glob("input/event*"):
        if text(node / "device" / "name").strip() in KEY_DEVICES:
            found[f"/dev/input/{node.name}"] = (EVENT.size * 64, lambda: keys)
    return found


class Recorder:
    def __init__(self, device: Device):
        self.device = device
        self.open: dict[str, int] = {}
        self.loop = asyncio.new_event_loop()
        self.thread = threading.Thread(target=self._run, name="recorder", daemon=True)
        self.thread.start()

    def stop(self) -> None:
        self.loop.call_soon_threadsafe(self.loop.stop)
        self.thread.join(2)

    def _run(self) -> None:
        asyncio.set_event_loop(self.loop)
        self.loop.create_task(self._start())
        try:
            self.loop.run_forever()
        finally:
            for path in list(self.open):
                self._close(path)
            self.loop.close()

    async def _start(self) -> None:
        try:
            files = FileWatcher(lambda folder, name: name.startswith(("hidraw", "event")) and self._look())
            files.watch(Path("/dev"))
            files.watch(Path("/dev/input"))
            self._look()
            await self._watch_sleep()
        except Exception:      # the daemon runs all the same
            log.exception("the record of inputs could not be started")

    def _look(self) -> None:
        """Opens what has appeared and lets go of what is gone."""
        there = nodes(self.device)
        for path in [path for path in self.open if path not in there]:
            self._close(path)
        for path, (size, decoder) in there.items():
            if path in self.open:
                continue
            try:
                handle = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
            except OSError as error:
                record.info("cannot read %s: %s", path, error)
                continue
            self.open[path] = handle
            self.loop.add_reader(handle, self._read, path, size, decoder())
            record.info("reading %s", path)

    def _read(self, path: str, size: int, decode: Decode) -> None:
        handle = self.open[path]
        try:
            while data := os.read(handle, size):
                for line in decode(data):
                    record.info("%s", line)
        except BlockingIOError:
            return
        except OSError:
            pass
        self._close(path)      # an error or the end: the device is gone

    def _close(self, path: str) -> None:
        handle = self.open.pop(path, None)
        if handle is None:
            return
        self.loop.remove_reader(handle)
        os.close(handle)
        record.info("gone %s", path)

    async def _watch_sleep(self) -> None:
        from dbus_fast import BusType, Message, MessageType
        from dbus_fast.aio import MessageBus

        bus = await MessageBus(bus_type=BusType.SYSTEM).connect()

        def heard(message) -> None:
            if message.message_type == MessageType.SIGNAL and message.member == "PrepareForSleep":
                record.info("suspend" if message.body[0] else "resume")

        bus.add_message_handler(heard)
        await bus.call(Message(destination="org.freedesktop.DBus", path="/org/freedesktop/DBus", interface="org.freedesktop.DBus",
                               member="AddMatch", signature="s",
                               body=["type='signal',interface='org.freedesktop.login1.Manager',member='PrepareForSleep'"]))
