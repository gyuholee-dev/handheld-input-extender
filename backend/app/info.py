# SPDX-License-Identifier: GPL-3.0-only
"""What the clients learn about the device (part of /api/info)."""
from __future__ import annotations

from typing import Any

from app.devicedef import Device


def device_info(device: Device) -> dict[str, Any]:
    return {
        "id": device.id,
        "name": device.name,
        "verified": device.verified,
        "buttons": [button.model_dump() for button in device.buttons],
        "has_touch": device.touchscreen is not None,
        "has_wheel": device.wheel is not None,
        "has_haptics": device.haptics is not None,
    }
