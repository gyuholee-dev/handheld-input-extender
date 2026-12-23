# SPDX-License-Identifier: GPL-3.0-only
"""Stops the processes of the running game while the app is over it, and lets them go on again.

Steam starts a game under `reaper SteamLaunch AppId=<id>`, which adopts whatever the game leaves behind (Wine's server
too), so the game is what descends from that process. Nothing is written down: `python -m app.services.freezer` lets
every game go on, for a daemon that could not do it itself (the service's ExecStopPost)."""
from __future__ import annotations

import logging
import os
import signal
from pathlib import Path

log = logging.getLogger("app.freezer")


class Freezer:
    def __init__(self, proc: Path = Path("/proc"), send=os.kill):
        self.proc = proc
        self.send = send
        self.app_id: str | None = None       # the game held now

    def freeze(self, app_id: str) -> None:
        if app_id == self.app_id:
            return
        self.thaw()
        stopped: set[int] = set()
        # a process not yet stopped may start another one: looked again until there is nothing new
        while found := [pid for pid in self._games(app_id) if pid not in stopped]:
            for pid in found:
                self._signal(pid, signal.SIGSTOP)
            stopped.update(found)
        if stopped:
            self.app_id = app_id
            log.info("game %s frozen (%d processes)", app_id, len(stopped))

    def thaw(self) -> None:
        if not self.app_id:
            return
        for pid in self._games(self.app_id):
            self._signal(pid, signal.SIGCONT)
        log.info("game %s goes on", self.app_id)
        self.app_id = None

    def thaw_all(self) -> None:
        """Every game of Steam's goes on, whoever stopped it."""
        for pid in self._games(None):
            self._signal(pid, signal.SIGCONT)
        self.app_id = None

    def _signal(self, pid: int, number: int) -> None:
        try:
            self.send(pid, number)
        except ProcessLookupError:
            pass                            # it ended meanwhile
        except OSError as error:
            log.warning("signal %d to process %d: %s", number, pid, error)

    def _games(self, app_id: str | None) -> list[int]:
        """The processes under the reaper of the game, or of every game: parents before children."""
        if not self.proc.is_dir():
            return []
        children: dict[int, list[int]] = {}
        roots = []
        for entry in self.proc.iterdir():
            if not entry.name.isdigit():
                continue
            try:
                stat = (entry / "stat").read_text(errors="replace")
                words = (entry / "cmdline").read_bytes().split(b"\0")
            except OSError:
                continue
            children.setdefault(int(stat.rpartition(")")[2].split()[1]), []).append(int(entry.name))
            if words[0].rpartition(b"/")[2] == b"reaper" and b"SteamLaunch" in words and (
                    app_id is None or f"AppId={app_id}".encode() in words):
                roots.append(int(entry.name))
        found: list[int] = []
        waiting = list(roots)
        while waiting:
            below = children.get(waiting.pop(0), [])
            found += below
            waiting += below
        return found


if __name__ == "__main__":
    Freezer().thaw_all()
