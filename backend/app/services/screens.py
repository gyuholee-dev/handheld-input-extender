# SPDX-License-Identifier: GPL-3.0-only
"""What gamescope and the screens are like, as last seen.

It is looked at when something tells that it may have changed (game mode starts or ends, the kernel reports a monitor,
gamescope sets a mode - the guard library tells that -, a panel or overlay process ends) and kept. Everything else, the paths
of input and drawing among it, reads what was kept and asks nothing.
"""
from __future__ import annotations

import logging
from pathlib import Path
from typing import Callable, NamedTuple

from app.services import session

log = logging.getLogger(__name__)
GUARD = "libhix-drm-guard.so"
NOTICE = "hix-modeset"          # the file the guard library replaces in the user's runtime folder after a mode set


def _read(node: Path, name: str) -> str:
    try:
        return (node / name).read_text().strip()
    except OSError:
        return ""


def external_active(internal: str, drm: Path = Path("/sys/class/drm")) -> bool:
    """Whether an output other than the built-in panel shows the picture. A cable that is pulled (or a monitor that did not wake
    up with the device) leaves "enabled" behind on its output, so only a connected output counts."""
    for node in drm.glob("card*-*"):
        name = node.name.split("-", 1)[1]
        if name == internal or name.startswith("Writeback"):
            continue
        if _read(node, "status") == "connected" and _read(node, "enabled") == "enabled":
            return True
    return False


def display_lit(connector: str | None, drm: Path = Path("/sys/class/drm")) -> bool:
    """Whether the output is in use. True when it cannot be told: no connector named, or none of that name."""
    if not connector:
        return True
    found = [_read(node, "enabled") for node in drm.glob(f"card*-{connector}")]
    return not found or "enabled" in found


def guard_loaded(pid: int, proc: Path = session.PROC) -> bool:
    try:
        return GUARD in (proc / str(pid) / "maps").read_text()
    except OSError:
        return False


class State(NamedTuple):
    game: int | None = None          # the process of game mode
    guard: bool = False              # it has the guard library loaded
    external: bool = False           # a monitor shows the picture
    free: bool = False               # the built-in panel is used by nobody
    lit: bool = True                 # the built-in panel is where the game is shown
    notices: bool = False            # the guard library tells about mode sets (it has done so at least once)


class Screens:
    def __init__(self, internal: str | None, drm: Path = Path("/sys/class/drm"),
                 find_game: Callable[[], tuple[int, int] | None] = session.game_mode_process,
                 guard: Callable[[int], bool] = guard_loaded, runtime: Path = Path("/run/user")):
        self.internal, self.drm, self.find_game, self.guard, self.runtime = internal, drm, find_game, guard, runtime
        self.state = State()

    def look(self) -> State:
        game = self.find_game()
        external = bool(self.internal) and external_active(self.internal, self.drm)
        used = bool(self.internal) and display_lit(self.internal, self.drm)
        before, self.state = self.state, State(game=game[0] if game else None,
                           guard=bool(game) and self.guard(game[0]),
                           external=external,
                           free=bool(self.internal) and not used,
                           lit=(used or not self.internal) and not external,
                           notices=bool(game) and (self.runtime / str(game[1]) / NOTICE).exists())
        if self.state != before:
            log.info("screens: game mode %s, monitor %s, built-in screen %s", "on" if self.state.game else "off",
                     "in use" if self.state.external else "none", "shows the game" if self.state.lit else "free" if self.state.free else "in use")
        return self.state
