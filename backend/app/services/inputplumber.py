# SPDX-License-Identifier: GPL-3.0-only
"""Everything that depends on InputPlumber: body buttons are remapped by loading a profile into it, and the game pad
outputs of touch regions and the wheel are put into its controller."""
from __future__ import annotations

import asyncio
import logging
import os
import subprocess
import threading
from pathlib import Path
from typing import Any, Callable

import yaml

from app import outputs
from app.devicedef import Device
from app.schemas import Profile

log = logging.getLogger(__name__)

DEFAULT_PROFILE = Path("/usr/share/inputplumber/profiles/default.yaml")
NAME_PREFIX = "HIX "
# a trigger is two inputs, the press and the analog value: source -> the output that means "as it is"
TRIGGERS = {"LeftTrigger": "LT", "RightTrigger": "RT"}
Runner = Callable[[list[str]], str]


class BackendError(Exception):
    pass


def run_command(command: list[str]) -> str:
    try:
        done = subprocess.run(command, capture_output=True, text=True, timeout=10, env={**os.environ, "LC_ALL": "C"})
    except (OSError, subprocess.TimeoutExpired) as error:
        raise BackendError(str(error)) from error
    if done.returncode != 0:
        raise BackendError(f"{' '.join(command)}: {(done.stderr or done.stdout).strip()}")
    return done.stdout


def build_profile(profile: Profile, device: Device, original: dict[str, Any]) -> dict[str, Any]:
    """The default profile with the mappings of this profile put over it."""
    changed = {source: output for source, output in profile.buttons.items()
               if device.button(source) and not device.button(source).key and not (output.type == "gamepad" and output.key == TRIGGERS.get(source))}
    mapping = [entry for entry in original.get("mapping", [])
               if entry.get("source_event", {}).get("gamepad", {}).get("button") not in changed]
    for source, output in changed.items():
        mapping.append({
            "name": f"{source} (hix)",
            "source_event": {"gamepad": {"button": source}},
            "target_events": outputs.inputplumber_targets(output.type, output.key),
        })
        if source in TRIGGERS:   # or the analog value would still reach the game next to the new output
            mapping.append({"name": f"{source} analog (hix)", "source_event": {"gamepad": {"trigger": {"name": source}}},
                            "target_events": []})
    return {"version": 1, "kind": "DeviceProfile", "name": NAME_PREFIX + profile.id, "mapping": mapping}


def device_id(listing: str, composite: str) -> str | None:
    """Reads the table of `inputplumber devices list`."""
    for line in listing.splitlines():
        cells = [cell.strip() for cell in line.replace("|", "│").split("│")]
        if len(cells) >= 3 and cells[1].isdigit() and cells[2] == composite:
            return cells[1]
    return None


class EventBus:
    """`SendEvent` of the composite device over DBus, in a thread of its own so that any thread may call it."""

    SERVICE = "org.shadowblip.InputPlumber"
    ROOT = "/org/shadowblip/InputPlumber"
    COMPOSITE = "org.shadowblip.Input.CompositeDevice"
    TIMEOUT = 1.0

    def __init__(self, composite: str):
        self.composite = composite
        self.lock = threading.Lock()
        self.loop: asyncio.AbstractEventLoop | None = None
        self.bus = None
        self.path: str | None = None

    def send(self, capability: str, value: bool | float | list[float]) -> None:
        with self.lock:
            if self.loop is None:
                self.loop = asyncio.new_event_loop()
                threading.Thread(target=self.loop.run_forever, name="InputPlumber events", daemon=True).start()
        future = asyncio.run_coroutine_threadsafe(self._send(capability, value), self.loop)
        try:
            future.result(self.TIMEOUT)
        except Exception as error:      # DBus errors have no common base class
            future.cancel()
            raise BackendError(f"SendEvent {capability}: {error or type(error).__name__}") from error

    async def _call(self, path: str, interface: str, member: str, signature: str = "", body: list | None = None):
        from dbus_fast import Message

        return await self.bus.call(Message(destination=self.SERVICE, path=path, interface=interface, member=member,
                                           signature=signature, body=body or []))

    async def _find(self) -> str:
        reply = await self._call(self.ROOT, "org.freedesktop.DBus.ObjectManager", "GetManagedObjects")
        if reply.error_name:
            raise BackendError(reply.error_name)
        for path, interfaces in reply.body[0].items():
            name = interfaces.get(self.COMPOSITE, {}).get("Name")
            if name is not None and name.value == self.composite:
                return path
        raise BackendError(f"InputPlumber has no device named {self.composite}")

    async def _send(self, capability: str, value) -> None:
        from dbus_fast import BusType, Variant
        from dbus_fast.aio import MessageBus

        kind = "b" if isinstance(value, bool) else "ad" if isinstance(value, list) else "d"
        error = ""
        for _ in range(2):      # the path changes when InputPlumber makes the device anew: look it up once more
            if self.bus is None or not self.bus.connected:
                self.bus = await MessageBus(bus_type=BusType.SYSTEM).connect()
                self.path = None
            if self.path is None:
                self.path = await self._find()
            reply = await self._call(self.path, self.COMPOSITE, "SendEvent", "sv", [capability, Variant(kind, value)])
            if not reply.error_name:
                return
            error, self.path = f"{reply.error_name} {reply.body}", None
        raise BackendError(error)


class PadEvents:
    """The game pad outputs of touch regions and the wheel. They reach Steam as input of the body controller itself and
    do not pass the loaded profile."""

    def __init__(self, composite: str, send: Callable[[str, Any], None] | None = None):
        self.send = send or EventBus(composite).send
        self.sticks: dict[str, list[float]] = {}     # a stick is sent as (x, y) in one event

    def key(self, capability: str, down: bool) -> None:
        self._send(capability, bool(down))

    def axis(self, code: tuple[str, int | None], value: float) -> None:
        capability, index = code
        if index is None:
            self._send(capability, float(value))
            return
        stick = self.sticks.setdefault(capability, [0.0, 0.0])
        stick[index] = float(value)
        self._send(capability, list(stick))

    def _send(self, capability: str, value) -> None:
        try:
            self.send(capability, value)
        except BackendError as error:
            log.warning("%s", error)


class InputPlumber:
    def __init__(self, device: Device, runtime: Path, original: Path = DEFAULT_PROFILE, run: Runner = run_command):
        self.device = device
        self.original = original
        self.file = runtime / "inputplumber-profile.yaml"
        self.run = run
        self.expected: str | None = None     # the name that should be loaded while one of our profiles is in use
        self.lost = False                    # set by InputPlumber's signals when our profile is no longer there

    def _command(self, *args: str) -> str:
        found = device_id(self.run(["inputplumber", "devices", "list"]), self.device.composite)
        if found is None:
            raise BackendError(f"InputPlumber has no device named {self.device.composite}")
        return self.run(["inputplumber", "device", found, *args])

    def apply(self, profile: Profile) -> None:
        if not profile.buttons:
            self.reset()
            return
        original = yaml.safe_load(self.original.read_text(encoding="utf-8"))
        built = build_profile(profile, self.device, original)
        self.file.parent.mkdir(parents=True, exist_ok=True)
        self.file.write_text(yaml.safe_dump(built, sort_keys=False, allow_unicode=True), encoding="utf-8")
        self.file.chmod(0o644)
        self.expected = built["name"]
        self.lost = False
        self._command("profile", "load", str(self.file))
        log.info("InputPlumber profile loaded: %s (%d buttons)", built["name"], len(profile.buttons))

    def reset(self) -> None:
        """Back to InputPlumber's own default profile."""
        self.expected = None
        self.lost = False
        self._command("profile", "load", str(self.original))

    def heard(self, kind: str, name: str | None) -> bool:
        """An event of InputPlumber. True when our profile has to be loaded again."""
        if self.expected is None:
            return False
        if kind in ("restarted", "devices") or (kind == "profile" and name != self.expected):
            self.lost = True
        return self.lost

    def healthy(self) -> bool:
        """False when our profile should be loaded and an event said it is not. Nothing is asked here."""
        return not self.lost
