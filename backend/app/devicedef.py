# SPDX-License-Identifier: GPL-3.0-only
"""Device definition files (devices/*.yaml): everything that differs from one handheld to another."""
from __future__ import annotations

from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field, ValidationError

DMI_PRODUCT_NAME = Path("/sys/class/dmi/id/product_name")


class DeviceError(Exception):
    """A device definition that cannot be used; the message says which file and why."""


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Match(Strict):
    dmi_product_name: list[str] = Field(min_length=1)


class KeyInput(Strict):
    """A button InputPlumber does not handle: a key of an input device, which the daemon reads itself."""

    device: str      # the device's name
    code: int        # the Linux key code


class Button(Strict):
    source: str      # the name used in profiles: the InputPlumber capability, or any name for a button with `key`
    label: str       # what is printed on the device
    original: str    # what it does when it is not mapped
    group: str       # heading under which the apps list it
    key: KeyInput | None = None


class Touchscreen(Strict):
    name: str
    rotation: int = Field(default=0)  # 0, 90, 180 or 270: how far the touch axes are turned against the picture
    display: str | None = None        # the DRM connector of its panel (eDP-1): the overlay is only drawn while that one is lit


class Wheel(Strict):
    source_device: str
    up_value: int = 1   # the sign of REL_WHEEL when the wheel is turned up


class Haptics(Strict):
    device: str
    left_right: bool = False


class StickBytes(Strict):
    x: int = Field(ge=0)      # offsets in the report
    y: int = Field(ge=0)


class AnalogReport(Strict):
    """Where the daemon reads sticks and triggers: the reports of a HID interface of the body controller. InputPlumber reads
    it as well; the daemon only reads along. A stick is two bytes (0 to 255, 128 in the middle, small is left and up), a
    trigger one byte (0 to 255)."""

    vendor_id: int
    product_id: int
    interface: int
    size: int = 64
    sticks: dict[Literal["LeftStick", "RightStick"], StickBytes] = Field(default_factory=dict)
    triggers: dict[Literal["LeftTrigger", "RightTrigger"], int] = Field(default_factory=dict)
    buttons: list[int] = Field(default_factory=list)      # the bytes that are 0 while no button is pressed


class Device(Strict):
    id: str = Field(pattern=r"^[a-z0-9-]+$")
    name: str
    verified: bool = False
    match: Match
    composite: str
    buttons: list[Button] = Field(min_length=1)
    touchscreen: Touchscreen | None = None
    wheel: Wheel | None = None
    haptics: Haptics | None = None
    analog: AnalogReport | None = None

    def button(self, source: str) -> Button | None:
        return next((button for button in self.buttons if button.source == source), None)


def load_device(path: Path) -> Device:
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
        device = Device.model_validate(data)
    except (OSError, yaml.YAMLError, ValidationError) as error:
        raise DeviceError(f"{path.name}: {error}") from error
    sources = [button.source for button in device.buttons]
    if len(sources) != len(set(sources)):
        raise DeviceError(f"{path.name}: a button source is listed twice")
    if device.touchscreen and device.touchscreen.rotation not in (0, 90, 180, 270):
        raise DeviceError(f"{path.name}: rotation must be 0, 90, 180 or 270")
    if device.analog:
        offsets = [o for stick in device.analog.sticks.values() for o in (stick.x, stick.y)] + list(device.analog.triggers.values())
        if any(offset >= device.analog.size for offset in offsets):
            raise DeviceError(f"{path.name}: an analog offset is outside the report")
    return device


def read_product_name(path: Path = DMI_PRODUCT_NAME) -> str:
    try:
        return path.read_text(encoding="utf-8").strip()
    except OSError:
        return ""


def find_device(directory: Path, product_name: str) -> Device:
    """The definition whose DMI match names this machine. Files that start with "template" are not definitions."""
    for path in sorted(directory.glob("*.yaml")):
        if path.name.startswith("template"):
            continue
        device = load_device(path)
        if product_name in device.match.dmi_product_name:
            return device
    raise DeviceError(f"no device definition in {directory} matches {product_name!r}")
