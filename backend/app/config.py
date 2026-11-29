# SPDX-License-Identifier: GPL-3.0-only
"""Paths and process-wide constants. Every path can be moved with an environment variable (tests, development on a Mac)."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

APP_NAME = "handheld-input-extender"
API_HOST = "127.0.0.1"
DEFAULT_API_PORT = 9475

REPOSITORY_ROOT = Path(__file__).resolve().parents[2]


def _path(variable: str, default: Path) -> Path:
    value = os.environ.get(variable)
    return Path(value).expanduser() if value else default


@dataclass(frozen=True)
class Paths:
    data: Path       # profiles and settings, kept across reboots
    runtime: Path    # the token, generated InputPlumber profiles: gone after a reboot
    devices: Path    # device definition files

    @property
    def profiles(self) -> Path:
        return self.data / "profiles"

    @property
    def settings_file(self) -> Path:
        return self.data / "settings.json"

    @property
    def token_file(self) -> Path:
        return self.runtime / "token"


def paths() -> Paths:
    return Paths(
        data=_path("HIX_DATA_DIR", Path("/var/lib") / APP_NAME),
        runtime=_path("HIX_RUNTIME_DIR", Path("/run") / APP_NAME),
        devices=_path("HIX_DEVICES_DIR", REPOSITORY_ROOT / "devices"),
    )


def api_port() -> int:
    return int(os.environ.get("HIX_API_PORT", DEFAULT_API_PORT))
