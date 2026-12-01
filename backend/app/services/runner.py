# SPDX-License-Identifier: GPL-3.0-only
"""Applies the profile again whenever an event says that something may have changed. After a failure it tries again a few
times with growing pauses, and events do not shorten a pause: a failing attempt may itself cause events. Nothing runs
while all is well and nothing happens."""
from __future__ import annotations

import asyncio
import logging

from app.services.controller import Controller

log = logging.getLogger(__name__)
RETRY_SECONDS = (1, 2, 5, 10, 30)


class Runner:
    def __init__(self, controller: Controller, retries: tuple[float, ...] = RETRY_SECONDS):
        self.controller = controller
        self.retries = retries
        self.loop = asyncio.get_running_loop()
        self.dirty = asyncio.Event()
        self.failures = 0
        self.not_before = 0.0      # after a failure: no further attempt until then
        self.timer: asyncio.TimerHandle | None = None
        self.task = self.loop.create_task(self._run())

    def trigger(self) -> None:
        """May be called from any thread."""
        self.loop.call_soon_threadsafe(self.dirty.set)

    def later(self, seconds: float) -> None:
        self.loop.call_soon_threadsafe(lambda: self.loop.call_later(seconds, self.dirty.set))

    async def _run(self) -> None:
        while True:
            await self.dirty.wait()
            pause = self.not_before - self.loop.time()
            if pause > 0:
                await asyncio.sleep(pause)
            self.dirty.clear()
            if self.timer:
                self.timer.cancel()
                self.timer = None
            try:
                await asyncio.to_thread(self.controller.refresh)
                failed = self.controller.error is not None
            except Exception:  # the daemon keeps running
                log.exception("refresh failed")
                failed = True
            if not failed:
                self.failures, self.not_before = 0, 0.0
                continue
            pause = self.retries[min(self.failures, len(self.retries) - 1)]
            self.not_before = self.loop.time() + pause
            if self.failures < len(self.retries):
                self.timer = self.loop.call_later(pause, self.dirty.set)
                self.failures += 1

    def close(self) -> None:
        if self.timer:
            self.timer.cancel()
        self.task.cancel()
