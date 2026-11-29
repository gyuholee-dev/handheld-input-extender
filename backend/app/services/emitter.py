# SPDX-License-Identifier: GPL-3.0-only
"""Sends outputs to virtual devices. Several inputs may hold the same key or axis: it stays held until all let go."""
from __future__ import annotations

import threading
import time
from typing import Protocol

from app import outputs

CHORD_DELAY = 0.05   # Guide has to be down before A for Steam to take it as the quick access chord


class Sink(Protocol):
    def key(self, device: str, code: int, down: bool) -> None: ...
    def axis(self, device: str, code: int, value: int) -> None: ...
    def wheel(self, steps: int) -> None: ...
    def sync(self, device: str) -> None: ...


class Emitter:
    def __init__(self, sink: Sink, sleep=time.sleep):
        self.sink = sink
        self.sleep = sleep
        self.lock = threading.RLock()
        self.keys: dict[tuple[str, int], int] = {}                    # (device, code) -> holders
        self.axes: dict[tuple[str, int], list[int]] = {}              # (device, axis) -> values held, the last one wins

    def press(self, kind: str, key: str | None) -> None:
        action = outputs.press_for(kind, key)
        if action is None:
            return
        with self.lock:
            for index, code in enumerate(action.keys):
                if index:
                    self.sink.sync(action.device)
                    self.sleep(CHORD_DELAY)
                holders = self.keys.get((action.device, code), 0)
                self.keys[(action.device, code)] = holders + 1
                if not holders:
                    self.sink.key(action.device, code, True)
            for axis, value in action.axes:
                self.axes.setdefault((action.device, axis), []).append(value)
                self.sink.axis(action.device, axis, value)
            if action.wheel:
                self.sink.wheel(action.wheel)
            self.sink.sync(action.device)

    def release(self, kind: str, key: str | None) -> None:
        action = outputs.press_for(kind, key)
        if action is None:
            return
        with self.lock:
            for code in reversed(action.keys):
                holders = self.keys.get((action.device, code), 0)
                if holders == 1:
                    del self.keys[(action.device, code)]
                    self.sink.key(action.device, code, False)
                elif holders > 1:
                    self.keys[(action.device, code)] = holders - 1
            for axis, value in action.axes:
                held = self.axes.get((action.device, axis), [])
                if value in held:
                    held.remove(value)
                    self.sink.axis(action.device, axis, held[-1] if held else 0)
            self.sink.sync(action.device)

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
    """Which virtual devices a list of Output values needs."""
    return {output.type for output in chosen if output.type != "none"}
