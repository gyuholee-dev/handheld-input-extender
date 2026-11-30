# SPDX-License-Identifier: GPL-3.0-only
"""Sends outputs to the sink (virtual devices, InputPlumber's controller). Several inputs may hold the same key or axis: it stays held until all let go.

Two kinds of output are sequences, run one after another in a thread of their own so that other inputs are not kept
waiting: a special action (the quick access menu) is not held, pressing it sends one short press, of several keys one
after another when it is a shortcut (on-screen keyboard); a shortcut held as long as the input (brightness)
puts its keys down, then pushes its axes, and stays so while the input is held.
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
CHORD_LEAD = 0.1     # Guide is down this long before the stick moves, and stays this long after it
CHORD_PUSH = 0.08    # the shortest push of the stick: a light tap still counts
CHORD_LIMIT = 60.0   # a shortcut is let go after this even if the release never comes

log = logging.getLogger(__name__)


class Sink(Protocol):
    def key(self, device: str, code: int | str, down: bool) -> None: ...
    def axis(self, device: str, code: int | tuple, value: float) -> None: ...
    def wheel(self, steps: int) -> None: ...
    def sync(self, device: str) -> None: ...


class Emitter:
    def __init__(self, sink: Sink, sleep=time.sleep, on_app=lambda key: None):
        self.on_app = on_app      # an app function was asked for
        self.sink = sink
        self.sleep = sleep
        self.lock = threading.RLock()
        self.keys: dict[tuple, int] = {}                          # (device, code) -> holders
        self.axes: dict[tuple, list[float]] = {}                 # (device, axis) -> values held, the last one wins
        self.sequences: queue.Queue = queue.Queue()                   # (action, released) waiting to run
        self.chords: dict[tuple[str, str | None], list[threading.Event]] = {}   # shortcuts whose input is still held
        self.worker: threading.Thread | None = None

    def press(self, kind: str, key: str | None) -> None:
        action = outputs.press_for(kind, key)
        if action is None or action.device == "app":      # app functions act on the release: no finger is left behind
            return
        if action.once:
            self._run(action, None)
            return
        if action.chord:
            released = threading.Event()
            with self.lock:
                self.chords.setdefault((kind, key), []).append(released)
            self._run(action, released)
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
        if action is not None and action.device == "app":
            self.on_app(key)
            return
        if action is None or action.once:
            return
        if action.chord:
            with self.lock:
                held = self.chords.get((kind, key))
                if held:
                    held.pop(0).set()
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

    # ---- sequences

    def _run(self, action, released: threading.Event | None) -> None:
        self.sequences.put((action, released))
        with self.lock:
            if self.worker is None:
                self.worker = threading.Thread(target=self._sequence, name="sequences", daemon=True)
                self.worker.start()

    def _sequence(self) -> None:
        while True:
            action, released = self.sequences.get()
            try:
                for index, code in enumerate(action.keys):
                    if index:
                        self.sleep(CHORD_LEAD)     # Guide has to be down before the other button
                    with self.lock:
                        self._down(action.device, code)
                        self.sink.sync(action.device)
                if action.chord and not action.axes:      # buttons only (magnifier, force quit): held with the input
                    self.sleep(CHORD_PUSH)
                    released.wait(CHORD_LIMIT)
                elif action.chord:
                    self.sleep(CHORD_LEAD)
                    self._push(action, True)
                    self.sleep(CHORD_PUSH)
                    released.wait(CHORD_LIMIT)
                    self._push(action, False)
                    self.sleep(CHORD_LEAD)
                else:
                    self.sleep(ONCE_HOLD)
                with self.lock:
                    for code in reversed(action.keys):
                        self._up(action.device, code)
                    self.sink.sync(action.device)
                self.sleep(ONCE_GAP)
            except OSError as error:
                log.warning("sequence failed: %s", error)
            finally:
                self.sequences.task_done()

    def _push(self, action, on: bool) -> None:
        with self.lock:
            for axis, value in action.axes:
                held = self.axes.setdefault((action.device, axis), [])
                if on:
                    held.append(value)
                elif value in held:
                    held.remove(value)
                self.sink.axis(action.device, axis, held[-1] if held else 0)
            self.sink.sync(action.device)

    def settle(self) -> None:
        """Waits until every sequence asked for has run."""
        self.sequences.join()

    def release_all(self) -> None:
        with self.lock:
            for held in self.chords.values():
                for released in held:
                    released.set()
            self.chords.clear()
        self.settle()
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
