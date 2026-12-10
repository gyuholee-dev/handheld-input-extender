# SPDX-License-Identifier: GPL-3.0-only
"""Extensions: separate programs that give the built-in panel a page for the game on screen. Nothing of what they do is known
here: a program is started, it says where its page is, the page of the panel puts that underneath, and the program is ended.

  found    a folder of the extensions folder with extension.json (Manifest below)
  told     HIX_API, HIX_APP_ID, HIX_WIDTH and HIX_HEIGHT in its environment
  says     one line "ready http://127.0.0.1:<port>/" on its output when its page can be asked for
  wanted   the panel is lit and an extension names the app id of the game on screen
  runs     as the desktop user, with the lowest priority, in a process group of its own

Starting and ending are done on one thread, in the order things were asked for; that a program said "ready" or ended is waited
for, not looked up. Only a program that says nothing, or does not end when asked, meets a time limit.
"""
from __future__ import annotations

import json
import logging
import os
import pwd
import re
import signal
import subprocess
import threading
from pathlib import Path
from typing import Callable, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.services import session

log = logging.getLogger(__name__)
READY_SECONDS = 10.0      # a program that has not said where its page is by then is ended
STOP_SECONDS = 3.0        # one that has not ended this long after being asked is killed
READY = re.compile(r"ready (http://127\.0\.0\.1:\d{1,5}(?:/\S*)?)")


class Manifest(BaseModel):
    """extension.json; what is not known here is left alone."""
    model_config = ConfigDict(extra="ignore")

    api: Literal[1]
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,39}$")
    name: str
    version: str
    apps: list[str]
    command: list[str] = Field(min_length=1)


def find(folder: Path, app_id: str) -> tuple[Path, Manifest] | None:
    """The first extension (by folder name) for this game."""
    try:
        entries = sorted(folder.iterdir())
    except OSError:
        return None
    for entry in entries:
        file = entry / "extension.json"
        if not file.is_file():
            continue
        try:
            manifest = Manifest.model_validate(json.loads(file.read_text()))
        except (OSError, ValueError, ValidationError) as error:
            log.warning("extension %s is left out: %s", entry.name, str(error).splitlines()[0])
            continue
        if app_id in manifest.apps:
            return entry, manifest
    return None


def start_program(folder: Path, command: list[str], given: dict[str, str]) -> subprocess.Popen:
    """As the desktop user and with the lowest priority; what it writes to its error output goes to this app's log."""
    root = os.geteuid() == 0
    uid = session.desktop_uid() if root else os.getuid()
    user = pwd.getpwuid(uid)
    env = {"PATH": "/usr/bin:/bin", "HOME": user.pw_dir, "USER": user.pw_name, "XDG_RUNTIME_DIR": f"/run/user/{uid}",
           "PYTHONDONTWRITEBYTECODE": "1", **given}
    as_user = {"user": uid, "group": user.pw_gid, "extra_groups": os.getgrouplist(user.pw_name, user.pw_gid)} if root else {}
    return subprocess.Popen(["nice", "-n", "19", *command], cwd=folder, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                            text=True, errors="replace", start_new_session=True, **as_user)


def _signal(process: subprocess.Popen, number: int) -> None:
    try:
        os.killpg(process.pid, number)      # with whatever it has started
    except (ProcessLookupError, PermissionError):
        pass


class ExtensionHost:
    def __init__(self, folder: Path, show: Callable[[str | None], None], start=start_program,
                 ready_seconds: float = READY_SECONDS, stop_seconds: float = STOP_SECONDS):
        self.folder, self.show, self.start = folder, show, start
        self.ready_seconds, self.stop_seconds = ready_seconds, stop_seconds
        self.condition = threading.Condition()
        self.app_id: str | None = None
        self.size: tuple[int, int] | None = None
        self.closed = False
        self.lock = threading.Lock()      # which program is the current one, and what is shown of it
        self.process: subprocess.Popen | None = None
        self.timer: threading.Timer | None = None
        self.thread = threading.Thread(target=self._work, name="extensions", daemon=True)
        self.thread.start()

    # ---- what is the case; neither of these waits

    def game(self, app_id: str | None) -> None:
        with self.condition:
            self.app_id = app_id
            self.condition.notify_all()

    def panel(self, size: tuple[int, int] | None) -> None:
        """The size of the lit panel, or None when it is not lit."""
        with self.condition:
            self.size = size
            self.condition.notify_all()

    def close(self) -> None:
        with self.condition:
            self.closed = True
            self.condition.notify_all()
        self.thread.join(timeout=self.stop_seconds * 2 + 1)

    # ----

    def _wanted(self) -> tuple[str, tuple[int, int]] | None:
        return (self.app_id, self.size) if self.app_id and self.size and not self.closed else None

    def _work(self) -> None:
        done = None
        while True:
            with self.condition:
                self.condition.wait_for(lambda: self.closed or self._wanted() != done)
                wanted, closed = self._wanted(), self.closed
            try:
                self._end()
                if wanted:
                    self._begin(*wanted)
            except Exception:      # the thread has nobody to tell
                log.exception("extension")
            done = wanted
            if closed:
                return

    def _begin(self, app_id: str, size: tuple[int, int]) -> None:
        found = find(self.folder, app_id)
        if not found:
            return
        folder, manifest = found
        given = {"HIX_API": "1", "HIX_APP_ID": app_id, "HIX_WIDTH": str(size[0]), "HIX_HEIGHT": str(size[1])}
        try:
            process = self.start(folder, manifest.command, given)
        except (OSError, KeyError, subprocess.SubprocessError) as error:
            log.warning("extension %s could not be started: %s", manifest.id, error)
            return
        log.info("extension %s started for %s", manifest.id, app_id)
        ready = threading.Event()
        timer = threading.Timer(self.ready_seconds, self._late, (process, manifest.id, ready))
        timer.daemon = True
        with self.lock:
            self.process, self.timer = process, timer
        timer.start()
        threading.Thread(target=self._listen, args=(process, manifest.id, ready), name="extension-output", daemon=True).start()
        threading.Thread(target=self._await, args=(process, manifest.id), name="extension-end", daemon=True).start()

    def _listen(self, process: subprocess.Popen, name: str, ready: threading.Event) -> None:
        for line in process.stdout:      # read on, so that it never waits to write
            said = READY.fullmatch(line.strip())
            if said and not ready.is_set():
                with self.lock:
                    if self.process is process:
                        ready.set()
                        self.timer.cancel()
                        log.info("extension %s is ready", name)
                        self.show(said[1])
        process.stdout.close()

    def _late(self, process: subprocess.Popen, name: str, ready: threading.Event) -> None:
        with self.lock:
            if self.process is process and not ready.is_set():
                log.warning("extension %s did not say that it is ready", name)
                _signal(process, signal.SIGKILL)

    def _await(self, process: subprocess.Popen, name: str) -> None:
        code = process.wait()
        with self.lock:
            if self.process is not process:
                return      # it was asked to
            log.warning("extension %s ended by itself (%s)", name, code)
            _signal(process, signal.SIGKILL)      # what it left behind
            self.timer.cancel()
            self.process = None
            self.show(None)

    def _end(self) -> None:
        with self.lock:
            process, self.process = self.process, None
            if process is None:
                return
            self.timer.cancel()
            self.show(None)
        _signal(process, signal.SIGTERM)
        try:
            process.wait(timeout=self.stop_seconds)
        except subprocess.TimeoutExpired:
            pass
        _signal(process, signal.SIGKILL)      # it, or what it left behind
        process.wait()
        log.info("extension ended")
