# SPDX-License-Identifier: GPL-3.0-only
"""Stops the processes of the running game while the app is over it, and lets them go on again.

Steam starts a game under `reaper SteamLaunch AppId=<id>`, which adopts whatever the game leaves behind (Wine's server
too), so the game is what descends from that process. A streamed game (Remote Play) is Steam's streaming_client with
`--appid <id>` instead, the process itself included. `python -m app.services.freezer` lets every game go on, for a
daemon that could not do it itself (the service's ExecStopPost).

A streaming client is shared with another plugin (StreamHDR), which stops it too, and a signal does not say who sent it.
Each says in a file of its own, in the desktop user's runtime folder, that it holds the client (hix-freeze here,
stream-freeze there: the pid of the holder), and lets it go on only when the other holds it no more. Both take the lock
(stream-freeze.lock) around saying so and signalling."""
from __future__ import annotations

import contextlib
import fcntl
import logging
import os
import signal
from pathlib import Path

from app.services import session

log = logging.getLogger("app.freezer")

OWN, OTHER, LOCK = "hix-freeze", "stream-freeze", "stream-freeze.lock"


class Freezer:
    def __init__(self, proc: Path = Path("/proc"), send=os.kill, runtime: Path | None = None):
        self.proc = proc
        self.send = send
        self._runtime = runtime
        self.app_id: str | None = None       # the game held now

    def freeze(self, app_id: str) -> None:
        if app_id == self.app_id:
            return
        self.thaw()
        stopped: set[int] = set()
        with self._locked(bool(self._find(app_id)[1])):
            if self._find(app_id)[1]:
                self._say_held()
            # a process not yet stopped may start another one: looked again until there is nothing new
            while found := [pid for part in self._find(app_id) for pid in part if pid not in stopped]:
                for pid in found:
                    self._signal(pid, signal.SIGSTOP)
                stopped.update(found)
        if stopped:
            self.app_id = app_id
            log.info("game %s frozen (%d processes)", app_id, len(stopped))

    def thaw(self) -> None:
        if not self.app_id:
            return
        games, clients = self._find(self.app_id)
        for pid in games:
            self._signal(pid, signal.SIGCONT)
        self._release(clients)
        log.info("game %s goes on", self.app_id)
        self.app_id = None

    def thaw_all(self) -> None:
        """Every game of Steam's goes on, whoever stopped it; a streaming client only when it was held from here."""
        games, clients = self._find(None)
        for pid in games:
            self._signal(pid, signal.SIGCONT)
        self._release(clients)
        self.app_id = None

    def _release(self, clients: list[int]) -> None:
        """Lets the streaming clients go on that were held from here, unless the other plugin holds them."""
        if not self._says_held(OWN):
            return
        with self._locked(True):
            (self.runtime / OWN).unlink(missing_ok=True)
            if self._alive(OTHER):
                log.info("the streaming client stays stopped: the other plugin holds it")
                return
            for pid in clients:
                self._signal(pid, signal.SIGCONT)

    @property
    def runtime(self) -> Path:
        return self._runtime or Path(f"/run/user/{session.desktop_uid()}")

    def _says_held(self, name: str) -> bool:
        return (self.runtime / name).is_file()

    def _alive(self, name: str) -> bool:
        """The holder the file names is there: a file left behind by one that died says nothing."""
        try:
            pid = int((self.runtime / name).read_text().strip())
        except (OSError, ValueError):
            return False
        return (self.proc / str(pid)).is_dir()

    def _say_held(self) -> None:
        try:
            file = self.runtime / OWN
            file.write_text(str(os.getpid()))
            file.chmod(0o644)      # the other plugin runs as the desktop user
        except OSError as error:
            log.warning("could not say that the streaming client is held: %s", error)

    @contextlib.contextmanager
    def _locked(self, needed: bool):
        handle = None
        if needed:
            try:      # read only: the daemon (root) and the other plugin (the user) both open it, whoever made it
                handle = os.open(self.runtime / LOCK, os.O_RDONLY | os.O_CREAT, 0o644)
                fcntl.flock(handle, fcntl.LOCK_EX)
            except OSError as error:
                log.warning("no lock for the streaming client: %s", error)
        try:
            yield
        finally:
            if handle is not None:
                os.close(handle)

    def _signal(self, pid: int, number: int) -> None:
        try:
            self.send(pid, number)
        except ProcessLookupError:
            pass                            # it ended meanwhile
        except OSError as error:
            log.warning("signal %d to process %d: %s", number, pid, error)

    def _find(self, app_id: str | None) -> tuple[list[int], list[int]]:
        """The processes under the reaper of the game, or of every game (parents before children), and its streaming
        clients."""
        if not self.proc.is_dir():
            return [], []
        children: dict[int, list[int]] = {}
        roots, clients = [], []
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
            elif words[0].rpartition(b"/")[2] in (b"streaming_client", b"streaming_client.real") and (
                    app_id is None or (b"--appid", app_id.encode()) in zip(words, words[1:])):
                clients.append(int(entry.name))
        found: list[int] = []
        waiting = list(roots)
        while waiting:
            below = children.get(waiting.pop(0), [])
            found += below
            waiting += below
        return found, clients


if __name__ == "__main__":
    Freezer().thaw_all()
