# SPDX-License-Identifier: GPL-3.0-only
"""Everything the daemon waits for. Nothing here asks again and again: each source tells when something happens.

  InputPlumber   DBus signals: the service (re)appears, a composite device appears, a profile name changes, a body button
                 asks for a special operation
  game mode      inotify on the users' runtime folders, and a pidfd for the end of gamescope
  input devices  inotify on /dev/input (InputPlumber's mouse comes back after a restart)
  child process  a pidfd for its end

Linux only.
"""
from __future__ import annotations

import asyncio
import ctypes
import logging
import os
import struct
from pathlib import Path
from typing import Callable

log = logging.getLogger(__name__)

IP_NAME = "org.shadowblip.InputPlumber"
IP_PATH = "/org/shadowblip/InputPlumber"

IN_CREATE, IN_DELETE, IN_MOVED_TO, IN_MOVED_FROM = 0x100, 0x200, 0x80, 0x40
IN_NONBLOCK, IN_CLOEXEC = 0o4000, 0o2000000


class FileWatcher:
    """inotify: `changed(folder, name)` when an entry of a watched folder appears or goes."""

    def __init__(self, changed: Callable[[Path, str], None]):
        self.changed = changed
        self.libc = ctypes.CDLL(None, use_errno=True)
        self.fd = self.libc.inotify_init1(IN_NONBLOCK | IN_CLOEXEC)
        if self.fd < 0:
            raise OSError(ctypes.get_errno(), "inotify_init1 failed")
        self.folders: dict[int, Path] = {}
        asyncio.get_running_loop().add_reader(self.fd, self._read)

    def watch(self, folder: Path) -> None:
        if folder in self.folders.values() or not folder.is_dir():
            return
        identifier = self.libc.inotify_add_watch(self.fd, os.fsencode(folder), IN_CREATE | IN_DELETE | IN_MOVED_TO | IN_MOVED_FROM)
        if identifier >= 0:
            self.folders[identifier] = folder

    def _read(self) -> None:
        try:
            data = os.read(self.fd, 64 * 1024)
        except BlockingIOError:
            return
        offset = 0
        while offset + 16 <= len(data):
            identifier, mask, _, length = struct.unpack_from("iIII", data, offset)
            name = data[offset + 16:offset + 16 + length].split(b"\0", 1)[0].decode(errors="replace")
            offset += 16 + length
            folder = self.folders.get(identifier)
            if mask & 0x8000:                       # IN_IGNORED: the folder is gone
                self.folders.pop(identifier, None)
            elif folder is not None:
                self.changed(folder, name)

    def close(self) -> None:
        asyncio.get_running_loop().remove_reader(self.fd)
        os.close(self.fd)


class ExitWatcher:
    """pidfd: `ended()` once when the watched process ends. One process at a time."""

    def __init__(self, ended: Callable[[], None]):
        self.ended = ended
        self.pid: int | None = None
        self.fd: int | None = None

    def watch(self, pid: int | None) -> None:
        if pid == self.pid:
            return
        self.close()
        if pid is None:
            return
        try:
            self.fd = os.pidfd_open(pid)
        except ProcessLookupError:
            self.ended()
            return
        self.pid = pid
        asyncio.get_running_loop().add_reader(self.fd, self._exit)

    def _exit(self) -> None:
        self.close()
        self.ended()

    def close(self) -> None:
        if self.fd is not None:
            asyncio.get_running_loop().remove_reader(self.fd)
            os.close(self.fd)
        self.fd = self.pid = None


def inputplumber_event(member: str, path: str, body: list) -> tuple | None:
    """What a DBus signal means: ("restarted", None), ("devices", None), ("profile", name), ("input", (name, pressed))
    or nothing."""
    if member == "InputEvent" and path.startswith(IP_PATH + "/devices/target/dbus") and len(body) > 1:
        return ("input", (body[0], body[1] > 0.5))
    if member == "NameOwnerChanged" and body and body[0] == IP_NAME:
        return ("restarted", None)
    # only a composite device: the others are InputPlumber noticing input devices, the daemon's own virtual ones among them
    if member in ("InterfacesAdded", "InterfacesRemoved") and path == IP_PATH and body and str(body[0]).startswith(IP_PATH + "/CompositeDevice"):
        return ("devices", None)
    if member == "PropertiesChanged" and path.startswith(IP_PATH + "/CompositeDevice") and len(body) > 1 and "ProfileName" in body[1]:
        value = body[1]["ProfileName"]
        return ("profile", getattr(value, "value", value))
    return None


async def watch_inputplumber(heard: Callable[[str, str | None], None]):
    """Subscribes to InputPlumber's signals; returns the bus (disconnect() ends it)."""
    from dbus_fast import BusType, Message, MessageType
    from dbus_fast.aio import MessageBus

    bus = await MessageBus(bus_type=BusType.SYSTEM).connect()

    def handle(message) -> None:
        if message.message_type == MessageType.SIGNAL:
            event = inputplumber_event(message.member, message.path, message.body)
            if event:
                heard(*event)

    bus.add_message_handler(handle)
    for rule in (f"type='signal',sender='org.freedesktop.DBus',member='NameOwnerChanged',arg0='{IP_NAME}'",
                 f"type='signal',sender='{IP_NAME}',path_namespace='{IP_PATH}'"):
        await bus.call(Message(destination="org.freedesktop.DBus", path="/org/freedesktop/DBus", interface="org.freedesktop.DBus",
                               member="AddMatch", signature="s", body=[rule]))
    return bus
