# SPDX-License-Identifier: GPL-3.0-only
"""The wheel: each notch is one short press, all notches are sent in order; the click is held as long as it is."""
from __future__ import annotations

import logging
import queue
import threading
import time

from app.schemas import Output
from app.services.emitter import Emitter

log = logging.getLogger(__name__)
TAP_SECONDS = 0.04
GAP_SECONDS = 0.02


class Wheel:
    def __init__(self, mapping: dict[str, list[Output]], emitter: Emitter, up_value: int = 1, sleep=time.sleep):
        self.mapping = mapping
        self.emitter = emitter
        self.up_value = 1 if up_value >= 0 else -1
        self.sleep = sleep
        self.notches: queue.Queue = queue.Queue()
        self.clicked = False
        self.worker = threading.Thread(target=self._run, name="wheel", daemon=True)
        self.worker.start()

    def rotate(self, value: int) -> bool:
        """A REL_WHEEL value. False when this direction is not mapped (the event is then passed on)."""
        chosen = self.mapping.get("up" if value * self.up_value > 0 else "down")
        if chosen is None:
            return False
        for _ in range(abs(value)):
            self.notches.put(chosen)
        return True

    def click(self, down: bool) -> bool:
        chosen = self.mapping.get("click")
        if chosen is None:
            return False
        if down != self.clicked:
            self.clicked = down
            self.emitter.send(chosen, down)
        return True

    def _run(self) -> None:
        while (chosen := self.notches.get()) is not None:
            try:
                self.emitter.send(chosen, True)
                self.sleep(TAP_SECONDS)
                self.emitter.send(chosen, False)
                self.sleep(GAP_SECONDS)
            except OSError as error:
                log.warning("wheel output failed: %s", error)

    def change(self, mapping: dict[str, list[Output]]) -> None:
        """Another mapping: notches that wait are forgotten, a click that now does something else is let go."""
        self._forget()
        if self.clicked and mapping.get("click") != self.mapping.get("click"):
            self.click(False)
        self.mapping = mapping

    def _forget(self) -> None:
        while not self.notches.empty():
            try:
                self.notches.get_nowait()
            except queue.Empty:
                break

    def close(self) -> None:
        self._forget()
        self.notches.put(None)
        self.worker.join(timeout=2)
        self.click(False)
