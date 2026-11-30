# SPDX-License-Identifier: GPL-3.0-only
"""Sends outputs to the sink (virtual devices, InputPlumber's controller). Several inputs may hold the same key or axis: it stays held until all let go.

A special action (the quick access menu) is not held: pressing it sends one short press, however long the input is held,
in a thread of its own so that other inputs are not kept waiting.
"""
from __future__ import annotations

import logging
import queue
import threading
import time
from typing import Protocol

from app import outputs

ONCE_HOLD = 0.1      # how long a special action stays down; Steam acts when it is let go
ONCE_GAP = 0.05      # a pause before the next one

log = logging.getLogger(__name__)


class Sink(Protocol):
    def key(self, device: str, code: int | str, down: bool) -> None: ...
    def axis(self, device: str, code: int | tuple, value: float) -> None: ...
    def wheel(self, steps: int) -> None: ...
    def sync(self, device: str) -> None: ...


class Emitter:
    def __init__(self, sink: Sink, sleep=time.sleep):
        self.sink = sink
        self.sleep = sleep
        self.lock = threading.RLock()
        self.keys: dict[tuple, int] = {}                          # (device, code) -> holders
        self.axes: dict[tuple, list[float]] = {}                 # (device, axis) -> values held, the last one wins
        self.sequences: queue.Queue = queue.Queue()                   # special actions waiting to run
        self.worker: threading.Thread | None = None

    def press(self, kind: str, key: str | None) -> None:
        action = outputs.press_for(kind, key)
        if action is None:
            return
        if action.once:
            self._run_once(action)
            return
        with self.lock:
            for code in action.keys:
                self._down(action.device, code)
            for axis, value in action.axes:
                self.axes.setdefault((action.device, axis), []).append(value)
                self.sink.axis(action.device, axis, value)
            if action.wheel:
                self.sink.wheel(action.wheel)
            self.sink.sync(action.device)

    def release(self, kind: str, key: str | None) -> None:
        action = outputs.press_for(kind, key)
        if action is None or action.once:
            return
        with self.lock:
            for code in reversed(action.keys):
                self._up(action.device, code)
            for axis, value in action.axes:
                held = self.axes.get((action.device, axis), [])
                if value in held:
                    held.remove(value)
                    self.sink.axis(action.device, axis, held[-1] if held else 0)
            self.sink.sync(action.device)

    def _down(self, device: str, code: int | str) -> None:
        holders = self.keys.get((device, code), 0)
        self.keys[(device, code)] = holders + 1
        if not holders:
            self.sink.key(device, code, True)

    def _up(self, device: str, code: int | str) -> None:
        holders = self.keys.get((device, code), 0)
        if holders == 1:
            del self.keys[(device, code)]
            self.sink.key(device, code, False)
        elif holders > 1:
            self.keys[(device, code)] = holders - 1

    # ---- special actions

    def _run_once(self, action) -> None:
        self.sequences.put(action)
        with self.lock:
            if self.worker is None:
                self.worker = threading.Thread(target=self._sequence, name="special actions", daemon=True)
                self.worker.start()

    def _sequence(self) -> None:
        while True:
            action = self.sequences.get()
            try:
                with self.lock:
                    for code in action.keys:
                        self._down(action.device, code)
                    self.sink.sync(action.device)
                self.sleep(ONCE_HOLD)
                with self.lock:
                    for code in reversed(action.keys):
                        self._up(action.device, code)
                    self.sink.sync(action.device)
                self.sleep(ONCE_GAP)
            except OSError as error:
                log.warning("special action failed: %s", error)
            finally:
                self.sequences.task_done()

    def settle(self) -> None:
        """Waits until every special action asked for has run."""
        self.sequences.join()

    def release_all(self) -> None:
        with self.lock:
            devices = set()
            for device, code in list(self.keys):
                self.sink.key(device, code, False)
                devices.add(device)
            for (device, axis), held in self.axes.items():
                if held:
                    self.sink.axis(device, axis, 0)
                    devices.add(device)
            self.keys.clear()
            self.axes.clear()
            for device in devices:
                self.sink.sync(device)


def devices_needed(chosen) -> set[str]:
    """Which devices a list of Output values needs."""
    return {outputs.press_for(output.type, output.key).device for output in chosen if output.type != "none"}
