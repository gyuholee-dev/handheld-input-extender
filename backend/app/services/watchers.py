# SPDX-License-Identifier: GPL-3.0-only
"""Which events of the device (watch.py) lead to what: most of them to "look again" for the runner."""
from __future__ import annotations

import asyncio
import logging
from pathlib import Path

from app.services.controller import Effect
from app.services.inputs import InputEffect
from app.services.overlay_feed import RETRY_SECONDS, OverlayEffect
from app.services.panel import PanelEffect
from app.services.runner import Runner
from app.services.screens import NOTICE, Screens
from app.services.watch import DisplayWatcher, ExitWatcher, FileWatcher, MountWatcher, watch_inputplumber

log = logging.getLogger("app.main")


class Watchers:
    """Turns the events of the device into "look again" for the runner."""

    RUNTIME = Path("/run/user")

    @classmethod
    async def start(cls, runner: Runner, effects: list[Effect], screens: Screens, look_for_game_mode) -> "Watchers":
        self = cls()

        def mode_changed() -> None:
            look_for_game_mode(self)
            runner.trigger()

        def files_changed(folder: Path, name: str) -> None:
            if folder == self.RUNTIME:
                self.files.watch(folder / name)
                mode_changed()
            elif folder.parent == self.RUNTIME:
                if name.startswith("gamescope") or name == NOTICE:      # NOTICE: gamescope has set a mode
                    mode_changed()
            else:
                log.info("input devices changed: %s", name)
                runner.trigger()      # an input device appeared or went

        def heard(kind: str, name) -> None:
            if kind == "input":       # a button, not a change: nothing to look at again
                for effect in effects:
                    if isinstance(effect, InputEffect):
                        effect.special(*name)
                return
            if kind != "profile":
                log.info("InputPlumber: %s %s", kind, name or "")
            if any([effect.heard(kind, name) for effect in effects if hasattr(effect, "heard")]) or kind != "profile":
                runner.trigger()

        def mounts_changed() -> None:
            if any([self.files.watch(folder) for folder in self.RUNTIME.glob("*")]):
                mode_changed()

        self.look_again = mode_changed
        self.session = ExitWatcher(mode_changed)
        self.files = FileWatcher(files_changed)
        self.mounts = MountWatcher(mounts_changed)      # before the folders are looked at, so that no mount is missed
        self.files.watch(self.RUNTIME)
        for folder in self.RUNTIME.glob("*"):
            self.files.watch(folder)
        self.files.watch(Path("/dev/input"))
        self.bus = await watch_inputplumber(heard)

        def process_ended() -> None:
            mode_changed()
            runner.later(RETRY_SECONDS + 0.1)      # nothing tells when starting it again would work

        def display_changed() -> None:
            """The kernel tells about the monitor before the game moves to it, or away from it. The move itself is told by the
            guard library; only without that is it looked at again after a while."""
            mode_changed()
            if not screens.state.notices:
                loop.call_later(1.0, mode_changed)
                loop.call_later(3.0, mode_changed)

        loop = asyncio.get_running_loop()
        panels = [effect for effect in effects if isinstance(effect, PanelEffect)]
        self.displays = DisplayWatcher(display_changed, lambda: [panel.backlight_changed() for panel in panels])
        self.overlay = ExitWatcher(process_ended)
        self.panel = ExitWatcher(process_ended)      # the panel process ends: look again, and try again later
        for effect in effects:
            if isinstance(effect, OverlayEffect):
                effect.on_start = lambda pid: loop.call_soon_threadsafe(self.overlay.watch, pid)
            if isinstance(effect, PanelEffect):
                effect.on_start = lambda pid: loop.call_soon_threadsafe(self.panel.watch, pid)
                effect.on_change = runner.trigger
            if isinstance(effect, InputEffect):
                effect.on_lost = runner.trigger
        mode_changed()
        return self

    def close(self) -> None:
        self.mounts.close()
        self.session.close()
        self.overlay.close()
        self.panel.close()
        self.displays.close()
        self.files.close()
        self.bus.disconnect()
