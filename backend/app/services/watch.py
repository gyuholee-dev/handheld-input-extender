# SPDX-License-Identifier: GPL-3.0-only
"""Everything the daemon waits for. Nothing here asks again and again: each source tells when something happens.

  InputPlumber   DBus signals: the service (re)appears, a composite device appears, a profile name changes, a body button
                 asks for a special operation
  game mode      inotify on the users' runtime folders, changes of the mount table (a user's folder gets its own file
                 system mounted over it only after it appears, and has to be watched again then), a pidfd for the end of
                 gamescope, and the plugin reporting from Steam
  input devices  inotify on /dev/input (InputPlumber's mouse comes back after a restart)
  child process  a pidfd for its end
  screens        kernel uevents: a monitor plugged in or out, the built-in backlight changed

Linux only.
"""
from __future__ import annotations

import asyncio
import ctypes
import logging
import os
import select
import socket
import struct
import threading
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

    def watch(self, folder: Path) -> bool:
        """True when this began a watch: the folder is new, or something else is mounted at its path by now."""
        if not folder.is_dir():
            return False
        identifier = self.libc.inotify_add_watch(self.fd, os.fsencode(folder), IN_CREATE | IN_DELETE | IN_MOVED_TO | IN_MOVED_FROM)
        if identifier < 0 or self.folders.get(identifier) == folder:
            return False      # an error, or the same file system as before
        for old in [key for key, path in self.folders.items() if path == folder]:
            self.libc.inotify_rm_watch(self.fd, old)
            del self.folders[old]
        self.folders[identifier] = folder
        return True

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


class MountWatcher:
    """`changed()` when something is mounted or unmounted. The kernel flags /proc/self/mountinfo for poll(); the wait is a
    thread of its own because the event loop only waits for readability, which that file always has."""

    def __init__(self, changed: Callable[[], None], table: str = "/proc/self/mountinfo"):
        self.changed = changed
        self.loop = asyncio.get_running_loop()
        self.file = open(table, "rb")
        self.wake_read, self.wake_write = os.pipe()
        self.thread = threading.Thread(target=self._run, name="mounts", daemon=True)
        self.thread.start()

    def _run(self) -> None:
        waiting = select.poll()
        waiting.register(self.file.fileno(), select.POLLPRI | select.POLLERR)
        waiting.register(self.wake_read, select.POLLIN)
        while True:
            for fd, _ in waiting.poll():
                if fd == self.wake_read:
                    return
                self.loop.call_soon_threadsafe(self.changed)

    def close(self) -> None:
        os.write(self.wake_write, b"x")
        self.thread.join(timeout=2)
        self.file.close()
        os.close(self.wake_read)
        os.close(self.wake_write)


class DisplayWatcher:
    """Kernel uevents of the drm subsystem (a monitor plugged in or pulled out): `changed()`; of the backlight subsystem (the
    brightness was set): `lighting()`. What the uevent says is not looked at, the caller looks."""

    def __init__(self, changed: Callable[[], None], lighting: Callable[[], None] = lambda: None):
        self.changed, self.lighting = changed, lighting
        self.sock = socket.socket(socket.AF_NETLINK, socket.SOCK_DGRAM | socket.SOCK_NONBLOCK, 15)      # NETLINK_KOBJECT_UEVENT
        self.sock.bind((0, 1))                                                                         # the kernel's group
        asyncio.get_running_loop().add_reader(self.sock.fileno(), self._read)

    def _read(self) -> None:
        try:
            data = self.sock.recv(8192)
        except BlockingIOError:
            return
        said = data.split(b"\0")
        if b"SUBSYSTEM=drm" in said:
            self.changed()
        elif b"SUBSYSTEM=backlight" in said:
            self.lighting()

    def close(self) -> None:
        asyncio.get_running_loop().remove_reader(self.sock.fileno())
        self.sock.close()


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
