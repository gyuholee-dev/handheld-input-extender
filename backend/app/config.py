# SPDX-License-Identifier: GPL-3.0-only
"""Paths and process-wide constants. Every path can be moved with an environment variable (tests, development on a Mac)."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

APP_NAME = "handheld-input-extender"
API_HOST = "127.0.0.1"
DEFAULT_API_PORT = 9475
DEFAULT_WEB_PORT = 9476      # the app in a browser of the network (web.py); HIX_WEB_PORT=0 switches it off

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
    def logs(self) -> Path:
        return self.data / "logs"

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


def web_port() -> int:
    return int(os.environ.get("HIX_WEB_PORT", DEFAULT_WEB_PORT))


def web_folder() -> Path:
    """The built screens of the app: HIX_WEB_DIR, else web/ beside the sources (installed), else frontend/dist."""
    installed = REPOSITORY_ROOT / "web"
    return _path("HIX_WEB_DIR", installed if installed.is_dir() else REPOSITORY_ROOT / "frontend" / "dist")


def panel_binary() -> Path:
    """hix-panel, built from native/ (HIX_PANEL_BIN moves it)."""
    return _path("HIX_PANEL_BIN", REPOSITORY_ROOT / "native" / "hix-panel")


def desktop_binary() -> Path:
    """The desktop app (an Electron with this app inside); it draws the page of the built-in panel too (HIX_DESKTOP moves it)."""
    return _path("HIX_DESKTOP", Path("/opt") / APP_NAME / "desktop" / APP_NAME)
