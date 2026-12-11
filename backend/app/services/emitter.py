# SPDX-License-Identifier: GPL-3.0-only
"""Sends outputs to the sink (virtual devices, InputPlumber's controller). Several inputs may hold the same key or axis: it
stays held until all let go.

Every output is held as long as its input, as a real button is: Steam tells short from long by itself. Menus and shortcuts
are "timed": they are sent from a thread of their own, the keys one after another (Guide first) and then the axes, and
they stay down for a shortest time even when the input is let go at once. Different outputs do not wait for each other.
"""
from __future__ import annotations

import logging
import threading
import time
from typing import Protocol

from app import outputs
from app.logsetup import inputs

LEAD = 0.1          # Guide is down this long before the next button or the stick, and stays this long after the stick
SHORTEST = 0.1      # how long a timed output stays down at least
GAP = 0.05          # a pause before the same output again
LIMIT = 60.0        # a timed output is let go after this even if the release never comes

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
        self.held: dict[tuple, list[threading.Event]] = {}       # timed outputs whose input is still held
        self.turns: dict[tuple, threading.Lock] = {}             # the same timed output runs one at a time
        self.running: set[threading.Thread] = set()

    def press(self, kind: str, key: str | None, value: float | None = None) -> None:
        inputs.note(True, kind, key, value)
        action = outputs.press_for(kind, key, value)
        if action is None or action.device == "app":      # app functions act on the release: no finger is left behind
            return
        if action.timed:
            self._start((kind, key), action)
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

    def send(self, chosen, down: bool) -> None:
        """Presses or releases everything an input is mapped to: all together, released in reverse order."""
        if down:
            for output in chosen:
                self.press(output.type, output.key, output.value)
        else:
            for output in reversed(chosen):
                self.release(output.type, output.key, output.value)

    def release(self, kind: str, key: str | None, value: float | None = None) -> None:
        inputs.note(False, kind, key, value)
        action = outputs.press_for(kind, key, value)
        if action is not None and action.device == "app":
            self.on_app(key)
            return
        if action is None:
            return
        if action.timed:
            with self.lock:
                held = self.held.get((kind, key))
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

    # ---- timed outputs

    def _start(self, identity: tuple, action) -> None:
        released = threading.Event()
        with self.lock:
            self.held.setdefault(identity, []).append(released)
            turn = self.turns.setdefault(identity, threading.Lock())
            thread = threading.Thread(target=self._timed, args=(action, turn, released), name="timed output", daemon=True)
            self.running.add(thread)
            thread.start()

    def _timed(self, action, turn: threading.Lock, released: threading.Event) -> None:
        try:
            with turn:
                for index, code in enumerate(action.keys):
                    if index:
                        self.sleep(LEAD)
                    with self.lock:
                        self._down(action.device, code)
                        self.sink.sync(action.device)
                if action.axes:
                    self.sleep(LEAD)
                    self._push(action, True)
                self.sleep(SHORTEST)
                released.wait(LIMIT)
                if action.axes:
                    self._push(action, False)
                    self.sleep(LEAD)
                with self.lock:
                    for code in reversed(action.keys):
                        self._up(action.device, code)
                    self.sink.sync(action.device)
                self.sleep(GAP)
        except OSError as error:
            log.warning("timed output failed: %s", error)
        finally:
            with self.lock:
                self.running.discard(threading.current_thread())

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
        """Waits until every timed output asked for has been let go (their inputs must have been released)."""
        while True:
            with self.lock:
                thread = next(iter(self.running), None)
            if thread is None:
                return
            thread.join()

    def release_all(self) -> None:
        with self.lock:
            for held in self.held.values():
                for released in held:
                    released.set()
            self.held.clear()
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
