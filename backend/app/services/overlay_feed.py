# SPDX-License-Identifier: GPL-3.0-only
"""The daemon's side of the overlay: runs the overlay process as the desktop user while a profile has regions, and tells it the
regions and what the fingers do. The switch that shows or hides the regions only changes what is drawn (an empty picture): the
process and its window stay as they are, so that switching it again and again does not make windows appear and vanish in Steam's
display."""
from __future__ import annotations

import logging
import os
import pwd
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Callable

from app import outputs
from app.logsetup import relay
from app.schemas import Output, Profile, Settings
from app.services import session

log = logging.getLogger(__name__)
RETRY_SECONDS = 5.0     # a crashed overlay is not started again sooner than this


def label_of(output: Output) -> str:
    if output.type == "none":
        return ""
    if output.type == "keyboard":
        return output.key.removeprefix("Key")
    if output.type == "app":
        return outputs.APP[output.key]
    if output.type == "system":
        return outputs.SYSTEM[output.key][0]
    return (outputs.GAMEPAD if output.type == "gamepad" else outputs.MOUSE)[output.key][0]


def region_label(region) -> str:
    if region.type == "page":
        return ""
    if region.type == "stick":
        return {"LeftStick": "LS", "RightStick": "RS"}[region.stick]
    if region.type == "slider":
        return {"LeftTrigger": "LT", "RightTrigger": "RT"}[region.trigger]
    return " + ".join(label_of(o) for o in region.outputs)


class Feed:
    """The state the overlay draws; readers wait for the next change."""

    def __init__(self):
        self.condition = threading.Condition()
        self.state: dict = {"regions": [], "pressed": [], "touching": False, "values": {}}
        self.version = 0
        self.closed = False

    def change(self, **values) -> None:
        with self.condition:
            new = {**self.state, **values}
            if new != self.state:
                self.state = new
                self.version += 1
                self.condition.notify_all()

    def wait(self, seen: int, timeout: float) -> tuple[int, dict | None]:
        """(version, state); the state is None when nothing changed within the timeout."""
        with self.condition:
            self.condition.wait_for(lambda: self.version != seen or self.closed, timeout)
            return self.version, self.state if self.version != seen else None

    def close(self) -> None:
        with self.condition:
            self.closed = True
            self.condition.notify_all()


def start_overlay() -> subprocess.Popen:
    """As the desktop user, on Steam's display."""
    uid = session.desktop_uid()
    user = pwd.getpwuid(uid)
    env = {"PATH": "/usr/bin:/bin", "HOME": user.pw_dir, "DISPLAY": os.environ.get("HIX_OVERLAY_DISPLAY", ":0"),
           "XDG_RUNTIME_DIR": f"/run/user/{uid}", "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUNBUFFERED": "1"}
    env.update({k: v for k, v in os.environ.items() if k.startswith("HIX_")})
    as_user = {"user": uid, "group": user.pw_gid, "extra_groups": os.getgrouplist(user.pw_name, user.pw_gid)} if os.geteuid() == 0 else {}
    process = subprocess.Popen([sys.executable, "-m", "app.overlay"], cwd=Path(__file__).resolve().parents[2], env=env, stdout=subprocess.PIPE,
                               stderr=subprocess.STDOUT, text=True, errors="replace", **as_user)
    relay(process.stdout, "overlay")
    return process


class OverlayEffect:
    def __init__(self, feed: Feed, start=start_overlay, clock=time.monotonic, lit: Callable[[], bool] = lambda: True):
        self.feed = feed
        self.on_start = lambda pid: None    # so that the end of the process can be waited for
        self.start = start
        self.clock = clock
        self.process = None
        self.wanted = False
        self.started_at = 0.0
        self.last: tuple[Profile, Settings] | None = None
        self.touch_off = False
        self.hidden = False
        self.lit = lit                  # whether the screen of the touch panel shows the picture
        self.was_lit = True
        self.lock = threading.RLock()   # the runner and the app functions both come here

    def set_view(self, touch_off: bool, hidden: bool) -> None:
        """Touch switched off leaves the button that switches it on again; hidden shows nothing otherwise."""
        with self.lock:
            if (touch_off, hidden) == (self.touch_off, self.hidden):
                return
            self.touch_off, self.hidden = touch_off, hidden
            if self.last:
                self.apply(*self.last)

    def apply(self, profile: Profile, settings: Settings) -> None:
        with self.lock:
            self._apply(profile, settings)

    def close(self) -> None:
        with self.lock:
            self.wanted = False
            self.last = None
            self._follow()

    def _apply(self, profile: Profile, settings: Settings) -> None:
        self.last = (profile, settings)
        overlay = settings.overlay
        self.was_lit = self.lit()       # on another screen the touch regions would mean nothing: the panel is dark
        self.wanted = bool(profile.regions) and self.was_lit      # the switch (overlay.enabled) is not asked: it only empties the picture
        shown = [r for r in profile.regions
                 if (r.type == "button" and any((o.type, o.key) == ("app", "TOUCH_TOGGLE") for o in r.outputs) if self.touch_off else not self.hidden)]
        regions = [{"id": r.id, "kind": r.type, "x": r.x, "y": r.y, "w": r.w, "h": r.h, "label": r.label or region_label(r),
                    "horizontal": r.type == "slider" and r.orientation == "horizontal"}
                   for r in shown] if overlay.enabled else []      # the built-in panel draws them too, when the game is elsewhere
        self.feed.change(regions=regions, color=profile.overlay.color, opacity=profile.overlay.opacity, labels=profile.overlay.labels,
                         mode=overlay.mode, hide_delay_ms=overlay.hide_delay_ms)
        self._follow()

    def touch(self, pressed: list[str], touching: bool) -> None:
        self.feed.change(pressed=pressed, touching=touching)

    def values(self, values: dict) -> None:
        self.feed.change(values=values)

    def healthy(self) -> bool:
        """False when the overlay should run and does not, and it is time to try again."""
        if self.lit() != self.was_lit:      # the monitor came or went
            return False
        if not self.wanted or (self.process and self.process.poll() is None):
            return True
        return self.clock() - self.started_at < RETRY_SECONDS

    def _follow(self) -> None:
        running = self.process is not None and self.process.poll() is None
        if self.wanted and not running:
            self.started_at = self.clock()
            self.process = self.start()
            log.info("overlay started")
            self.on_start(getattr(self.process, "pid", None))
        elif not self.wanted and self.process is not None:
            self.on_start(None)
            self.process.terminate()
            try:
                self.process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self.process.kill()
            self.process = None
            log.info("overlay stopped")
