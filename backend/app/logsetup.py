# SPDX-License-Identifier: GPL-3.0-only
"""The log of the whole app. The daemon keeps it: its own records, those of the processes it starts, and those the screens
send (api/routes.py). Logs are written in English.

Whoever logs only puts the record into a queue; one thread writes it to the app's own files (and to stdout, which the
journal keeps when run as a service). Nothing that handles input waits for a disk.

What the inputs did is not written as it happens: the last of it is kept in memory and written out when an error is logged.
A development install writes it as it happens besides, to a record of its own that is kept for some days (setup_record).
"""
from __future__ import annotations

import atexit
import logging
import os
import queue
import re
import sys
import threading
import time
from collections import deque
from logging.handlers import QueueHandler, QueueListener, RotatingFileHandler, TimedRotatingFileHandler
from pathlib import Path
from typing import IO, Callable

LEVELS = {"debug": logging.DEBUG, "info": logging.INFO, "warn": logging.WARNING, "error": logging.ERROR}
FILE_NAME = "app.log"
MAX_BYTES = 2 * 1024 * 1024
BACKUPS = 4              # app.log and app.log.1 ... .4: 10 MB at most
INPUTS_KEPT = 200
RECORD_NAME = "record.log"
RECORD_DAYS = 7          # one file a day, older ones are deleted

# the record of a development install (services/recorder.py): off, and nothing of it reaches the app's log
record = logging.getLogger("record")
record.propagate = False
record.setLevel(logging.CRITICAL + 1)

CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")
SECRET = re.compile(r"(Bearer\s+)[A-Za-z0-9_\-.=]+")


def clean(text: str) -> str:
    """One record stays one record: later lines are indented, so no text can pass for a line of its own. Tokens are cut out."""
    text = SECRET.sub(r"\1***", CONTROL.sub("?", text.rstrip()))
    return text.replace("\n", "\n    ")


def source_of(record: logging.LogRecord) -> str:
    """Who said it: given by whoever passes a record on, else the module of the daemon or the library."""
    if getattr(record, "source", None):
        return record.source
    if record.name in ("app", "__main__", "root"):
        return "daemon"
    return f"daemon.{record.name.rsplit('.', 1)[-1]}" if record.name.startswith("app.") else record.name


class Line(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        at = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(record.created))
        return f"{at}.{int(record.created % 1 * 1000):03d} {record.levelname:<7} {source_of(record)}: {clean(record.getMessage())}"


class Inputs:
    """The last outputs that were pressed and let go. Noting one costs an append: it is called on the way of every input."""

    def __init__(self, size: int = INPUTS_KEPT):
        self.last: deque[tuple] = deque(maxlen=size)

    def note(self, down: bool, kind: str, key: str | None, value: float | None = None) -> None:
        self.last.append((time.time(), down, kind, key, value))
        if record.isEnabledFor(logging.INFO):
            record.info("daemon %s %s %s %s", "press" if down else "release", kind, key, "" if value is None else value)

    def take(self) -> list[str]:
        lines = []
        while self.last:
            try:
                at, down, kind, key, value = self.last.popleft()
            except IndexError:
                break
            lines.append(f"{time.strftime('%H:%M:%S', time.localtime(at))}.{int(at % 1 * 1000):03d} "
                         f"{'press  ' if down else 'release'} {kind} {key}{'' if value is None else f' {value}'}")
        return lines


inputs = Inputs()


class Queued(QueueHandler):
    def emit(self, record: logging.LogRecord) -> None:
        super().emit(record)
        if record.levelno >= logging.ERROR:
            before = inputs.take()
            if before:
                super().emit(logging.makeLogRecord({"name": "app", "levelno": logging.WARNING, "levelname": "WARNING",
                                                    "msg": "outputs before the error:\n" + "\n".join(before)}))


class LastInfo(logging.Handler):
    """Tells who asked about the last info line (the footer of the screens shows it)."""

    def __init__(self):
        super().__init__(logging.INFO)
        self.line: dict | None = None
        self.listeners: list[Callable[[dict], None]] = []

    def emit(self, record: logging.LogRecord) -> None:
        if record.levelno != logging.INFO or record.name.split(".")[0] not in ("app", "__main__"):      # not a library's
            return
        text = clean(record.getMessage()).split("\n", 1)[0]
        self.line = {"time": record.created, "source": source_of(record), "message": text[:300]}
        for listener in list(self.listeners):
            listener(self.line)


last_info = LastInfo()


def watch(listener: Callable[[dict], None]) -> Callable[[], None]:
    """`listener` gets the last info line now (if there is one) and every later one. Returns the way to stop."""
    last_info.listeners.append(listener)
    if last_info.line:
        listener(last_info.line)
    return lambda: listener in last_info.listeners and last_info.listeners.remove(listener)


def level() -> int:
    return LEVELS.get(os.environ.get("HIX_LOG_LEVEL", "").lower(), logging.INFO)


def _crashes() -> None:
    """What nobody caught is logged too, in this thread and in others."""
    log = logging.getLogger("app")
    sys.excepthook = lambda kind, error, trace: log.critical("not caught", exc_info=(kind, error, trace))
    threading.excepthook = lambda caught: log.critical("not caught in thread %s", caught.thread.name if caught.thread else "?",
                                                       exc_info=(caught.exc_type, caught.exc_value, caught.exc_traceback))


def setup_logging(folder: Path | None = None) -> Callable[[], None]:
    """For the daemon. Returns what writes out the rest and ends the writing thread."""
    console = logging.StreamHandler(sys.stdout)
    console.setFormatter(Line())
    handlers: list[logging.Handler] = [console, last_info]
    broken = None
    if folder:
        try:
            folder.mkdir(parents=True, exist_ok=True)
            file = RotatingFileHandler(folder / FILE_NAME, maxBytes=MAX_BYTES, backupCount=BACKUPS, encoding="utf-8")
            file.setFormatter(Line())
            handlers.append(file)
        except OSError as error:      # the daemon runs all the same
            broken = error
    records: queue.SimpleQueue = queue.SimpleQueue()
    listener = QueueListener(records, *handlers, respect_handler_level=True)
    root = logging.getLogger()
    root.handlers[:] = [Queued(records)]
    root.setLevel(level())
    listener.start()
    _crashes()
    if broken:
        logging.getLogger("app").error("no log file: %s", broken)
    done = threading.Event()

    def stop() -> None:
        if not done.is_set():
            done.set()
            listener.stop()
            for handler in handlers:
                if isinstance(handler, RotatingFileHandler):
                    handler.close()

    atexit.register(stop)
    return stop


def setup_record(folder: Path) -> Callable[[], None]:
    """Switches the record on. Written by a thread of its own, as the log is. Returns what ends it."""
    folder.mkdir(parents=True, exist_ok=True)
    file = TimedRotatingFileHandler(folder / RECORD_NAME, when="midnight", backupCount=RECORD_DAYS, encoding="utf-8")
    file.setFormatter(Line())
    records: queue.SimpleQueue = queue.SimpleQueue()
    listener = QueueListener(records, file)
    handler = QueueHandler(records)
    record.addHandler(handler)
    record.setLevel(logging.INFO)
    listener.start()

    def stop() -> None:
        record.setLevel(logging.CRITICAL + 1)
        record.removeHandler(handler)
        listener.stop()
        file.close()

    return stop


def setup_child_logging() -> None:
    """For a process the daemon starts: "LEVEL message" lines on stdout, which the daemon reads (see relay)."""
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter("%(levelname)s %(message)s"))
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(level())


def relay(stream: IO[str], source: str) -> threading.Thread:
    """Puts the lines a process writes into the log until it closes the stream. A line without a level (a traceback, a
    library's own print) belongs to the line before it."""
    log = logging.getLogger("app.relay")

    def read() -> None:
        current = logging.WARNING
        try:
            for line in stream:
                first, _, rest = line.rstrip("\n").partition(" ")
                named = logging.getLevelName(first)
                if isinstance(named, int):
                    current, text = named, rest
                else:
                    text = line.rstrip("\n")
                if text.strip():
                    log.log(current, "%s", text, extra={"source": source})
        except (OSError, ValueError):      # closed under our feet
            pass

    thread = threading.Thread(target=read, name=f"log of {source}", daemon=True)
    thread.start()
    return thread
