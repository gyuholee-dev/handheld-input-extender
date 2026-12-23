# SPDX-License-Identifier: GPL-3.0-only
"""The session on the device: whether game mode runs, and who the desktop user is."""
from __future__ import annotations

import logging
import os
import pwd
import subprocess
import threading
from pathlib import Path

log = logging.getLogger(__name__)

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


def run_as(user: pwd.struct_passwd) -> dict:
    """The arguments of Popen that start a program as that user. None when the daemon is not root: it runs as the user then (or
    on a developer's computer)."""
    if os.geteuid() != 0:
        return {}
    return {"user": user.pw_uid, "group": user.pw_gid, "extra_groups": os.getgrouplist(user.pw_name, user.pw_gid)}


def open_steam_keyboard(run=subprocess.run) -> None:
    """Asks the desktop user's Steam for its on-screen keyboard, without waiting here for the answer."""
    def ask() -> None:
        try:
            account = pwd.getpwuid(desktop_uid())
            run(["steam", "-ifrunning", "steam://open/keyboard"], user=account.pw_uid, group=account.pw_gid, extra_groups=[],
                env={"HOME": account.pw_dir, "XDG_RUNTIME_DIR": f"/run/user/{account.pw_uid}", "PATH": "/usr/bin:/bin"},
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10, check=True)
        except (OSError, KeyError, subprocess.SubprocessError) as error:
            log.warning("Steam's keyboard was not opened: %s", error)

    threading.Thread(target=ask, name="Steam keyboard", daemon=True).start()
