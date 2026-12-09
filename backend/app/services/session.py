# SPDX-License-Identifier: GPL-3.0-only
"""The session on the device: whether game mode runs, and who the desktop user is."""
from __future__ import annotations

import os
import pwd
from pathlib import Path

PROC = Path("/proc")
GAME_MODE_PROCESS = "gamescope-wl"


def _processes(proc: Path):
    for entry in proc.iterdir():
        if entry.name.isdigit():
            try:
                yield entry, (entry / "comm").read_text().strip()
            except OSError:
                continue


def game_mode_process(proc: Path = PROC) -> tuple[int, int] | None:
    """(pid, user id) of game mode, or None when the device is not in game mode."""
    try:
        for entry, comm in _processes(proc):
            if comm == GAME_MODE_PROCESS:
                return int(entry.name), entry.stat().st_uid
    except OSError:
        return None
    return None


def game_mode_uid(proc: Path = PROC) -> int | None:
    found = game_mode_process(proc)
    return found[1] if found else None


def desktop_uid() -> int:
    """Who may use the API: HIX_USER_ID, else the owner of game mode, else the first ordinary user."""
    if os.environ.get("HIX_USER_ID"):
        return int(os.environ["HIX_USER_ID"])
    uid = game_mode_uid()
    return uid if uid is not None else 1000


def desktop_home() -> Path:
    """The home folder of that user: where Steam keeps its library cache."""
    return Path(pwd.getpwuid(desktop_uid()).pw_dir)
