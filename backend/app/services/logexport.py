# SPDX-License-Identifier: GPL-3.0-only
"""One file with everything for looking into a problem: the app's log and what InputPlumber, gamescope and Steam wrote
lately. It is saved in the downloads folder of the desktop user and goes nowhere else.

The daemon runs as root and both places are the user's own: only plain files of that user are read, and the folder written
into has to be theirs.
"""
from __future__ import annotations

import io
import logging
import os
import pwd
import stat
import subprocess
import time
import zipfile
from pathlib import Path
from typing import Callable

from app import config, logsetup

log = logging.getLogger(__name__)
NAME = "input-extender-log.zip"
HOURS = 24                       # of the other logs
TAIL = 1024 * 1024               # of a file of Steam
JOURNAL_LINES = "20000"
STEAM_LOGS = (".local/share/Steam/logs/console_log.txt", ".local/share/Steam/logs/console-linux.txt")
JOURNALS = (("daemon-journal.txt", ["-u", f"{config.APP_NAME}.service"]), ("inputplumber.txt", ["-u", "inputplumber.service"]),
            ("gamescope.txt", ["_COMM=gamescope-wl"]))


class ExportError(Exception):
    pass


def journal(arguments: list[str], since: float) -> str:
    try:
        done = subprocess.run(["journalctl", "--no-pager", "-n", JOURNAL_LINES, "--since", f"@{int(since)}", *arguments],
                              capture_output=True, text=True, errors="replace", timeout=20)
        return done.stdout or done.stderr
    except (OSError, subprocess.TimeoutExpired) as error:
        return f"not available: {error}\n"


def read_own(path: Path, uid: int) -> bytes | None:
    """The end of a plain file of that user; None for anything else (a link to a file of the system, say)."""
    try:
        handle = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError:
        return None
    with os.fdopen(handle, "rb") as file:
        found = os.fstat(file.fileno())
        if not stat.S_ISREG(found.st_mode) or found.st_uid != uid:
            return None
        file.seek(max(0, found.st_size - TAIL))
        return file.read(TAIL)


def inputplumber_state() -> str:
    """All that InputPlumber says of itself at this moment: the profile, the intercept mode, the source devices."""
    try:
        done = subprocess.run(["busctl", "--system", "--json=pretty", "call", "org.shadowblip.InputPlumber",
                               "/org/shadowblip/InputPlumber", "org.freedesktop.DBus.ObjectManager", "GetManagedObjects"],
                              capture_output=True, text=True, errors="replace", timeout=20)
        return done.stdout or done.stderr
    except (OSError, subprocess.TimeoutExpired) as error:
        return f"not available: {error}\n"


def collect(logs: Path, home: Path, uid: int, run: Callable[[list[str], float], str] = journal,
            mapping: Path | None = None, state: Callable[[], str] = inputplumber_state) -> bytes:
    files = sorted(logs.glob(f"{logsetup.FILE_NAME}*")) + sorted(logs.glob(f"{logsetup.RECORD_NAME}*"))
    since = time.time() - HOURS * 3600
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for file in files:
            archive.writestr(f"app/{file.name}", file.read_bytes())
        for name, arguments in JOURNALS:
            archive.writestr(f"system/{name}", run(arguments, since))
        archive.writestr("state/inputplumber.json", state())
        if mapping and mapping.is_file():      # the last profile of ours that InputPlumber was given
            archive.writestr("state/inputplumber-profile.yaml", mapping.read_bytes())
        for relative in STEAM_LOGS:
            data = read_own(home / relative, uid)
            if data is not None:
                archive.writestr(f"steam/{Path(relative).name}", data)
    return buffer.getvalue()


def save(data: bytes, home: Path, uid: int) -> Path:
    folder = home / "Downloads"
    gid = pwd.getpwuid(uid).pw_gid
    try:
        if not folder.exists():
            folder.mkdir()
            if os.geteuid() == 0:
                os.chown(folder, uid, gid, follow_symlinks=False)
        directory = os.open(folder, os.O_RDONLY | os.O_DIRECTORY)
    except OSError as error:
        raise ExportError(f"the downloads folder cannot be used: {error}") from error
    part = f".{NAME}.part"
    try:
        if os.fstat(directory).st_uid != uid:
            raise ExportError("the downloads folder is not the user's own")
        try:
            os.unlink(part, dir_fd=directory)
        except FileNotFoundError:
            pass
        handle = os.open(part, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=directory)
        with os.fdopen(handle, "wb") as file:
            file.write(data)
            if os.geteuid() == 0:
                os.fchown(file.fileno(), uid, gid)
        os.rename(part, NAME, src_dir_fd=directory, dst_dir_fd=directory)      # replaces a link instead of following it
    except OSError as error:
        raise ExportError(f"the file cannot be written: {error}") from error
    finally:
        os.close(directory)
    log.info("log exported to %s", folder / NAME)
    return folder / NAME
