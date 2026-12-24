# SPDX-License-Identifier: GPL-3.0-only
"""The built-in screen as a touch controller while the game is on an external monitor.

gamescope shows the game on one output. With a monitor connected that is the monitor, and the built-in panel is dark.
hix-panel (native/) lights it and keeps it lit; this effect runs it exactly as long as that is wanted:

  the switch is on, game mode runs, the output of the game is not the built-in panel, and gamescope has the guard library
  (libhix-drm-guard.so) loaded - without it gamescope turns the panel off again within a frame.

What the panel shows is a web page (the daemon's own, #panel) that the desktop app draws offscreen, by the CPU and with the lowest
priority so that the game comes first; what its frames change goes to hix-panel as they are made. The touch regions, their
glow and what moves behind them are all that page; the daemon keeps judging the touches and tells the page what they are. Fingers
on a page region go to the desktop app, which gives them to the page as touches. While the backlight gives no light (Steam dims
it away when nothing is done) the page is not drawn. Whether and how large the panel is lit is told to who wants to know
(the extensions, extensions.py).

What gamescope and the screens are like is not asked here: it is what screens.py last saw. The panel is started only when
nobody uses it (at the start of game mode gamescope lets go of it with its first mode set). Starting and ending hix-panel take
a while and are done on a thread of their own, so that nothing else waits for them. hix-panel gives the panel back by itself on a
hotplug event and when gamescope is gone.
"""
from __future__ import annotations

import contextlib
import json
import logging
import os
import pwd
import select
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Callable

from app import config
from app.logsetup import relay
from app.schemas import Profile, Settings
from app.services import session
from app.services.screens import Screens

log = logging.getLogger(__name__)
RETRY_SECONDS = 5.0       # hix-panel that failed or ended is not started again sooner than this
RESERVED = "/run/hix-drm-reserved"      # what gamescope leaves alone while hix-panel has it (native/)
READY_SECONDS = 3.0       # how long it may take to say that the panel is lit
FRAME_RATE = 240          # the page is drawn at most this often, and only when it changes: higher follows a finger closer


class Renderer:
    """The desktop app drawing the page of the panel: it keeps the picture in a file and says what changed in it. That goes to
    the panel; what changes while the panel is busy is put together and goes at once after."""

    def __init__(self, process: subprocess.Popen, frames: Path, show: Callable[[Path], bool], on_end: Callable[[], None]):
        self.process, self.frames, self.show, self.on_end = process, frames, show, on_end
        self.condition = threading.Condition()
        self.area: tuple[int, int, int, int] | None = None      # changed and not shown yet: left, top, right, bottom
        self.touches: list = []      # not told yet: lists of (finger, x, y)
        self.dark = False            # nothing is to be drawn
        self.told_dark = False
        self.stopped = False
        self.threads = [threading.Thread(target=self._read, name="panel-renderer", daemon=True),
                        threading.Thread(target=self._send, name="panel-frames", daemon=True),
                        threading.Thread(target=self._tell, name="panel-touches", daemon=True)]

    def start(self) -> None:
        for thread in self.threads:
            thread.start()

    def _read(self) -> None:
        for line in self.process.stdout:
            parts = line.split()
            if parts[:1] == ["F"] and len(parts) == 5:
                x, y, width, height = map(int, parts[1:])
                with self.condition:
                    left, top, right, bottom = self.area or (x, y, x + width, y + height)
                    self.area = (min(left, x), min(top, y), max(right, x + width), max(bottom, y + height))
                    self.condition.notify_all()
            elif parts[:1] in (["FAILED"], ["SIZE"]):
                log.warning("panel page: %s", line.strip())
        with self.condition:
            ended = not self.stopped
            self.stopped = True
            self.condition.notify_all()
        if ended:
            log.warning("the page of the panel is not drawn any more")
            self.on_end()

    def _send(self) -> None:
        while True:
            with self.condition:
                self.condition.wait_for(lambda: self.area is not None or self.stopped)
                if self.stopped:
                    return
                area, self.area = self.area, None
            left, top, right, bottom = area
            if not self.show(self.frames / "frame.raw", (left, top, right - left, bottom - top)):
                log.warning("the panel does not take pictures any more")
                self.on_end()
                return

    def touch(self, fingers: list) -> None:
        """All fingers the page has now. Does not wait for the desktop app: the reading of the touchscreen calls this."""
        with self.condition:
            # where the same fingers only moved, the newest place is enough
            if self.touches and [f[0] for f in self.touches[-1]] == [f[0] for f in fingers]:
                self.touches[-1] = fingers
            else:
                self.touches.append(fingers)
            self.condition.notify_all()

    def pause(self, dark: bool) -> None:
        with self.condition:
            self.dark = dark
            self.condition.notify_all()

    def _tell(self) -> None:
        while True:
            with self.condition:
                self.condition.wait_for(lambda: self.touches or self.dark != self.told_dark or self.stopped)
                if self.stopped:
                    return
                if self.dark != self.told_dark:
                    self.told_dark = self.dark
                    line = "pause" if self.dark else "resume"
                else:
                    line = f"touch {json.dumps(self.touches.pop(0))}"
            try:
                self.process.stdin.write(f"{line}\n")
                self.process.stdin.flush()
            except (OSError, ValueError):      # it ended; the reading of its output notices
                return

    def stop(self) -> None:
        with self.condition:
            self.stopped = True
            self.condition.notify_all()
        try:
            self.process.stdin.close()      # it ends when it is not told anything any more
            self.process.wait(timeout=3)
        except (OSError, subprocess.TimeoutExpired):
            self.process.kill()
        for thread in self.threads:
            if thread is not threading.current_thread():
                thread.join(timeout=3)


class Panel:
    """One hix-panel process, and the renderer that draws on it."""

    def __init__(self, process: subprocess.Popen, gamescope: int, size: tuple[int, int] = (1920, 1200)):
        self.process = process
        self.gamescope = gamescope
        self.size = size
        self.renderer: Renderer | None = None

    def show(self, file: Path, area: tuple[int, int, int, int]) -> bool:
        """A picture of XRGB pixels in a file, of which the area (x, y, width, height) changed; true when the panel took it."""
        try:
            self.process.stdin.write(f"part {' '.join(map(str, area))} {file}\n")
            self.process.stdin.flush()
            while True:       # a line that is not the answer ("hotplug") is not for this call
                line = self.process.stdout.readline().strip()
                if line in ("ok", ""):
                    return line == "ok"
                if line.startswith("error"):
                    return False
        except (OSError, ValueError):
            return False

    def alive(self) -> bool:
        return self.process.poll() is None

    def stop(self) -> None:
        """Closing its input is the polite way: it gives the panel back and goes."""
        if self.renderer:
            self.renderer.stop()
            self.renderer = None
        try:
            if self.process.stdin:
                self.process.stdin.close()
            self.process.wait(timeout=3)
        except (OSError, subprocess.TimeoutExpired):
            self.process.terminate()
            try:
                self.process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
        # hix-panel removes this itself unless it crashed or was killed; left behind, gamescope would never light the panel again
        with contextlib.suppress(OSError):
            Path(os.environ.get("HIX_DRM_RESERVED") or RESERVED).unlink()
        if self.process.stdout:
            self.process.stdout.close()


def size_of(line: str) -> tuple[int, int]:
    """(width, height) out of the line "ready 1920x1200 ..." that hix-panel prints."""
    try:
        width, height = line.split()[1].split("x")
        return int(width), int(height)
    except (IndexError, ValueError):
        return 1920, 1200


def start_panel(binary: Path, gamescope: int, connector: str) -> Panel | None:
    """Starts hix-panel and waits until it says that the panel is lit; None when it could not."""
    process = subprocess.Popen([str(binary), "run", str(gamescope), connector], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                               stderr=subprocess.PIPE, text=True, env={"PATH": "/usr/bin:/bin", **{k: v for k, v in os.environ.items() if k.startswith("HIX_")}})
    relay(process.stderr, "panel")
    ready, _, _ = select.select([process.stdout], [], [], READY_SECONDS)
    line = process.stdout.readline().strip() if ready else ""
    panel = Panel(process, gamescope, size_of(line))
    if line.startswith("ready"):
        log.info("built-in panel on: %s", line)
        return panel
    log.warning("hix-panel did not light the panel: %s", line or "no answer")
    panel.stop()
    return None


def start_renderer(binary: Path, url: str, frames: Path, size: tuple[int, int]) -> subprocess.Popen:
    """The desktop app in its mode for the panel, as the desktop user and with the lowest priority."""
    uid = session.desktop_uid()
    user = pwd.getpwuid(uid)
    frames.mkdir(parents=True, exist_ok=True)
    if os.geteuid() == 0:
        os.chown(frames, uid, user.pw_gid)
    env = {"PATH": "/usr/bin:/bin", "HOME": user.pw_dir, "DISPLAY": os.environ.get("HIX_OVERLAY_DISPLAY", ":0"), "XDG_RUNTIME_DIR": f"/run/user/{uid}"}
    command = ["nice", "-n", "19", str(binary), "--no-sandbox", "--ozone-platform=x11", "--panel", f"--url={url}",
               f"--size={size[0]}x{size[1]}", f"--fps={FRAME_RATE}", f"--dir={frames}"]
    return subprocess.Popen(command, cwd=binary.parent, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                            text=True, **session.run_as(user))


def page_url() -> str | None:
    """The page of the panel, served by the daemon for web access; None when that is switched off."""
    return f"http://{config.API_HOST}:{config.web_port()}/#panel" if config.web_port() else None


class PanelEffect:
    def __init__(self, screens: Screens, binary: Path | None = None, start=start_panel, clock=time.monotonic,
                 desktop: Path | None = None, frames: Path | None = None, render=start_renderer,
                 url: Callable[[], str | None] = page_url, run: Callable[[Callable[[], None]], object] | None = None,
                 backlights: Path = Path("/sys/class/backlight")):
        self.backlights = backlights
        self.was_dark: bool | None = None
        self.screens = screens
        self.binary = binary if binary is not None else config.panel_binary()
        self.start = start
        self.clock = clock
        self.desktop = desktop if desktop is not None else config.desktop_binary()      # draws the page
        self.frames = frames if frames is not None else Path("/run") / config.APP_NAME / "panel-frames"
        self.render, self.url = render, url
        self.worker = None if run else ThreadPoolExecutor(max_workers=1, thread_name_prefix="panel")
        self.run = run or self.worker.submit
        self.on_start: Callable[[int | None], None] = lambda pid: None      # so that the end of the process can be waited for
        self.on_change: Callable[[], None] = lambda: None                   # the work on the thread is done: look again
        self.on_lit: Callable[[tuple[int, int] | None], None] = lambda size: None      # the panel is lit, or not any more
        self.extensions = None                                             # who shows pages of its own on it, if anyone
        self.enabled = False
        self.busy = False
        self.panel: Panel | None = None
        self.tried_at = -RETRY_SECONDS
        self.warned: str | None = None

    def dark(self) -> bool:
        """The built-in screen gives no light."""
        try:
            return any(int((node / "actual_brightness").read_text()) == 0 for node in self.backlights.glob("*"))
        except (OSError, ValueError):
            return False

    def backlight_changed(self) -> None:
        dark = self.dark()
        if dark != self.was_dark:      # brightness steps say nothing; only off and on do
            self.was_dark = dark
            log.info("built-in screen %s", "dark" if dark else "lit")
        panel = self.panel
        renderer = panel.renderer if panel else None
        if renderer:
            renderer.pause(dark)

    def touch(self, fingers: list) -> None:
        panel = self.panel
        renderer = panel.renderer if panel else None
        if renderer:
            renderer.touch(fingers)

    # what should be
    def target(self) -> int | None:
        """The gamescope to light the panel beside, or None when the panel is not wanted now."""
        return self.candidate() if self.enabled else None

    def candidate(self) -> int | None:
        """Like target, whatever the switch says: where the panel could be lit now."""
        state = self.screens.state
        if not self.screens.internal or state.game is None or not state.external:
            return None
        if not self.binary.exists() or not self.desktop.exists() or not self.url():
            return None
        if not state.guard:
            self._warn("the guard library is not loaded in gamescope: restart game mode once")
            return None
        return state.game

    def _warn(self, text: str) -> None:
        if text != self.warned:
            log.warning(text)
            self.warned = text

    def status(self) -> str:
        """For the screens: on, off (switch off), waiting (wanted, not yet there)."""
        if self.panel and self.panel.alive():
            return "on"
        return "waiting" if self.enabled else "off"

    def apply(self, profile: Profile, settings: Settings) -> None:
        self.enabled = settings.touch_panel.enabled
        self._follow()

    def _stale(self, wanted: int | None) -> bool:
        return self.panel is not None and (not self.panel.alive() or self.panel.gamescope != wanted)

    def _startable(self, wanted: int | None) -> bool:
        return bool(wanted) and self.screens.state.free and self.clock() - self.tried_at >= RETRY_SECONDS

    def healthy(self) -> bool:
        if self.busy:
            return True      # on_change asks again when it is done
        wanted = self.target()
        return not (self._stale(wanted) or (self.panel is None and self._startable(wanted)))

    def _follow(self) -> None:
        if not self.busy and not self.healthy():
            self.busy = True
            self.run(self._work)

    def _work(self) -> None:
        try:
            wanted = self.target()
            if self._stale(wanted):
                self._end()
            if self.panel is None and self._startable(wanted):
                self._light(wanted)
        except Exception:      # the thread has nobody to tell
            log.exception("the built-in panel")
        finally:
            self.busy = False
            self.on_change()

    def _light(self, gamescope: int) -> None:
        self.tried_at = self.clock()
        panel = self.start(self.binary, gamescope, self.screens.internal)
        if not panel:
            return
        self.panel = panel
        self.on_start(panel.process.pid)
        try:
            process = self.render(self.desktop, self.url(), self.frames, panel.size)
        except OSError as error:
            log.warning("the page of the panel could not be drawn: %s", error)
            self._end()
            return
        panel.renderer = Renderer(process, self.frames, panel.show, lambda: panel.process.terminate())      # the panel is lit and shows nothing: let go of it
        panel.renderer.start()
        panel.renderer.pause(self.dark())
        self.on_lit(panel.size)

    def _end(self) -> None:
        self.on_start(None)
        if self.panel:
            self.on_lit(None)
            self.panel.stop()
            log.info("built-in panel released")
            self.panel = None
            self.screens.look()      # it is nobody's again, or gamescope's

    def close(self) -> None:
        self.enabled = False
        if self.worker:
            self.worker.shutdown(wait=True)
        self._end()
