# SPDX-License-Identifier: GPL-3.0-only
"""Everything that depends on InputPlumber: body buttons are remapped by loading a profile into it, and the game pad
outputs of touch regions and the wheel are put into its controller."""
from __future__ import annotations

import asyncio
import logging
import threading
from pathlib import Path
from typing import Any, Callable

import yaml

from app import outputs
from app.devicedef import Device
from app.logsetup import record
from app.schemas import CAPTURE_ID, CONTROL_ID, Profile

log = logging.getLogger(__name__)

DEFAULT_PROFILE = Path("/usr/share/inputplumber/profiles/default.yaml")
NAME_PREFIX = "HIX "
# Never taken from Steam, also while the app is worked with the controller: its menu and quick menu, the right stick's click
# and touch, and the triggers, which its desktop layout clicks with.
STEAM_BUTTONS = ("Guide", "QuickAccess", "RightStick", "RightStickTouch", "LeftTrigger", "RightTrigger")
STEAM_ANALOG = ("LeftTrigger", "RightTrigger")
Loader = Callable[[str], None]


class BackendError(Exception):
    pass


def taken_over(profile: Profile, device: Device) -> set[str]:
    """The sticks and triggers whose own value InputPlumber must not send: the daemon sends them. Those mapped as analog or
    as buttons, and the outputs that analog inputs go to."""
    if not device.analog:
        return set()
    return profile.takes()


def handled_buttons(profile: Profile, device: Device) -> dict:
    """The mapped body buttons that InputPlumber handles: not those the daemon reads itself."""
    return {source: chosen for source, chosen in profile.buttons.items() if device.button(source) and not device.button(source).key}


def uses_profile(profile: Profile, device: Device) -> bool:
    """Whether InputPlumber needs a profile of ours for this one."""
    return bool(profile.id in (CAPTURE_ID, CONTROL_ID) or handled_buttons(profile, device) or profile.layers or taken_over(profile, device))


def holders(profile: Profile, device: Device) -> dict[str, str]:
    """The body buttons that hold a layer: button -> layer id. Only those InputPlumber handles: the daemon cannot hold a
    layer by a key it reads itself."""
    return {layer.hold: layer.id for layer in profile.layers if device.button(layer.hold) and not device.button(layer.hold).key}


def captured_buttons(device: Device) -> list[str]:
    """The buttons that can be chosen by pressing them: those InputPlumber handles. A stick's touch is not one, as a thumb
    that only rests on the stick would choose it."""
    return [button.source for button in device.buttons if not button.key and not button.source.endswith("StickTouch")]


def controlled_buttons(device: Device) -> list[str]:
    """The buttons the app is worked with: all that InputPlumber handles but those left to Steam."""
    return [button.source for button in device.buttons if not button.key and button.source not in STEAM_BUTTONS]


def capture_profile(device: Device, original: dict[str, Any]) -> dict[str, Any]:
    """While a screen waits for a button."""
    return told_profile(device, original, CAPTURE_ID, captured_buttons(device), outputs.CAPTURE_SIGNAL)


def control_profile(device: Device, original: dict[str, Any]) -> dict[str, Any]:
    """While the buttons work the device's own app."""
    return told_profile(device, original, CONTROL_ID, controlled_buttons(device), outputs.CONTROL_SIGNAL, left=STEAM_ANALOG)


def told_profile(device: Device, original: dict[str, Any], name: str, buttons: list[str], signal: str,
                 left: tuple[str, ...] = ()) -> dict[str, Any]:
    """Each of `buttons` sends its own signal and nothing else; the sticks and triggers send nothing, but those in `left`."""
    mapping = [entry for entry in original.get("mapping", [])
               if entry.get("source_event", {}).get("gamepad", {}).get("button") not in buttons]
    mapping += [{"name": f"{source} {name} (hix)", "source_event": {"gamepad": {"button": source}},
                 "target_events": [{"dbus": signal + source}]} for source in buttons]
    mapping += [{"name": f"{source} {name} (hix)",
                 "source_event": {"gamepad": {"axis" if kind == "stick" else "trigger": {"name": source}}},
                 "target_events": []} for source, kind in outputs.ANALOG.items() if source not in left]
    return {"version": 1, "kind": "DeviceProfile", "name": NAME_PREFIX + name, "mapping": mapping}


def build_profile(profile: Profile, device: Device, original: dict[str, Any]) -> dict[str, Any]:
    """The default profile with the mappings of this profile put over it."""
    changed = handled_buttons(profile, device)
    held_by = holders(profile, device)
    mapping = [entry for entry in original.get("mapping", [])
               if entry.get("source_event", {}).get("gamepad", {}).get("button") not in changed | held_by.keys()]
    for source, layer_id in held_by.items():
        mapping.append({"name": f"{source} holds layer (hix)", "source_event": {"gamepad": {"button": source}},
                        "target_events": [{"dbus": outputs.layer_signal(layer_id)}]})
    for source, chosen in changed.items():
        mapping.append({
            "name": f"{source} (hix)",
            "source_event": {"gamepad": {"button": source}},
            "target_events": [{"dbus": outputs.many_signal(source)}] if len(chosen) > 1 else
                             [target for output in chosen for target in outputs.inputplumber_targets(output.type, output.key, output.value)],
        })
    for source in sorted(taken_over(profile, device)):     # the daemon sends these, or they go nowhere
        kind = "axis" if outputs.ANALOG[source] == "stick" else "trigger"
        mapping.append({"name": f"{source} analog (hix)", "source_event": {"gamepad": {kind: {"name": source}}}, "target_events": []})
        if kind == "trigger":      # the trigger is also a button (its click): it would still reach the game
            mapping.append({"name": f"{source} click (hix)", "source_event": {"gamepad": {"button": source}}, "target_events": []})
    return {"version": 1, "kind": "DeviceProfile", "name": NAME_PREFIX + profile.id, "mapping": mapping}


class EventBus:
    """Methods of the composite device over DBus, in a thread of its own so that any thread may call them. (The
    `inputplumber` command line takes more than half a second a call.)"""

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
        self._wait(self._send(capability, value), f"SendEvent {capability}")

    def load_profile(self, path: str) -> None:
        self._wait(self._method("LoadProfilePath", "s", [path]), f"LoadProfilePath {path}")

    def _wait(self, call, what: str) -> None:
        with self.lock:
            if self.loop is None:
                self.loop = asyncio.new_event_loop()
                threading.Thread(target=self.loop.run_forever, name="InputPlumber events", daemon=True).start()
        future = asyncio.run_coroutine_threadsafe(call, self.loop)
        try:
            future.result(self.TIMEOUT)
        except Exception as error:      # DBus errors have no common base class
            future.cancel()
            raise BackendError(f"{what}: {error or type(error).__name__}") from error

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
        from dbus_fast import Variant

        kind = "b" if isinstance(value, bool) else "ad" if isinstance(value, list) else "d"
        await self._method("SendEvent", "sv", [capability, Variant(kind, value)])

    async def _method(self, member: str, signature: str, body: list) -> None:
        from dbus_fast import BusType
        from dbus_fast.aio import MessageBus

        error = ""
        for _ in range(2):      # the path changes when InputPlumber makes the device anew: look it up once more
            if self.bus is None or not self.bus.connected:
                self.bus = await MessageBus(bus_type=BusType.SYSTEM).connect()
                self.path = None
            if self.path is None:
                self.path = await self._find()
            reply = await self._call(self.path, self.COMPOSITE, member, signature, body)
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

    def analog(self, capability: str, value: tuple[float, float] | float) -> None:
        """A stick (x, y) or a trigger as a whole."""
        if isinstance(value, tuple):
            self.sticks[capability] = list(value)
            self._send(capability, list(value))
        else:
            self._send(capability, float(value))

    def _send(self, capability: str, value) -> None:
        try:
            self.send(capability, value)
        except BackendError as error:
            log.warning("%s", error)


class InputPlumber:
    def __init__(self, device: Device, runtime: Path, original: Path = DEFAULT_PROFILE, load: Loader | None = None):
        self.device = device
        self.original = original
        self.file = runtime / "inputplumber-profile.yaml"
        self.load = load or EventBus(device.composite).load_profile
        self.expected: str | None = None     # the name that should be loaded while one of our profiles is in use
        self.lost = False                    # set by InputPlumber's signals when our profile is no longer there

    def apply(self, profile: Profile) -> None:
        if not uses_profile(profile, self.device):
            self.reset()
            return
        original = yaml.safe_load(self.original.read_text(encoding="utf-8"))
        told = {CAPTURE_ID: capture_profile, CONTROL_ID: control_profile}.get(profile.id)
        built = told(self.device, original) if told else build_profile(profile, self.device, original)
        self.file.parent.mkdir(parents=True, exist_ok=True)
        self.file.write_text(yaml.safe_dump(built, sort_keys=False, allow_unicode=True), encoding="utf-8")
        self.file.chmod(0o644)
        self.expected = built["name"]
        self.lost = False
        self.load(str(self.file))
        log.info("InputPlumber profile loaded: %s (%d buttons)", built["name"], len(profile.buttons))
        record.info("profile loaded %s: %s", built["name"], ", ".join(
            f"{entry['name'].removesuffix(' (hix)')}={entry['target_events']}" for entry in built["mapping"]
            if entry.get("name", "").endswith("(hix)")))

    def reset(self) -> None:
        """Back to InputPlumber's own default profile."""
        self.expected = None
        self.lost = False
        self.load(str(self.original))
        record.info("profile loaded: InputPlumber's default")

    def heard(self, kind: str, name: str | None) -> bool:
        """An event of InputPlumber. True when our profile has to be loaded again."""
        if self.expected is None:
            return False
        if kind in ("restarted", "devices") or (kind == "profile" and name != self.expected):
            if not self.lost:
                log.info("our InputPlumber profile may be gone (%s %s)", kind, name or "")
            self.lost = True
        return self.lost

    def healthy(self) -> bool:
        """False when our profile should be loaded and an event said it is not. Nothing is asked here."""
        return not self.lost
