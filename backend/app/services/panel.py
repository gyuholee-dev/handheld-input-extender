# SPDX-License-Identifier: GPL-3.0-only
"""The built-in screen as a touch controller while the game is on an external monitor.

gamescope shows the game on one output. With a monitor connected that is the monitor, and the built-in panel is dark.
hix-panel (native/) lights it and keeps it lit; this effect runs it exactly as long as that is wanted:

  the switch is on, game mode runs, the output of the game is not the built-in panel, and gamescope has the guard library
  (libhix-drm-guard.so) loaded - without it gamescope turns the panel off again within a frame.

What the panel shows is a web page (the daemon's own, #panel) that the desktop app draws offscreen, by the CPU and with the lowest
priority so that the game comes first; its frames go to hix-panel as they are made, the newest one only. The touch regions, their
glow and the picture of the game are all that page; the daemon keeps judging the touches and tells the page what they are.

It is looked at again when the monitor comes or goes (the DisplayWatcher), when gamescope ends and when hix-panel ends
(the ExitWatchers of the daemon). hix-panel gives the panel back by itself on a hotplug event and when gamescope is gone.
"""
from __future__ import annotations

import logging
import os
import pwd
import select
import subprocess
import threading
import time
from pathlib import Path
from typing import Callable

from app import config
from app.schemas import Profile, Settings
from app.services import session

log = logging.getLogger(__name__)
RETRY_SECONDS = 5.0       # hix-panel that failed or ended is not started again sooner than this
READY_SECONDS = 3.0       # how long it may take to say that the panel is lit
GUARD = "libhix-drm-guard.so"
FRAME_RATE = 30           # the page is drawn at most this often: the game comes first


def external_active(internal: str, drm: Path = Path("/sys/class/drm")) -> bool:
    """Whether an output other than the built-in panel shows the picture. A cable that is pulled (or a monitor that did not wake
    up with the device) leaves "enabled" behind on its output, so only a connected output counts."""
    for node in drm.glob("card*-*"):
        name = node.name.split("-", 1)[1]
        if name == internal or name.startswith("Writeback"):
            continue
        try:
            if (node / "status").read_text().strip() == "connected" and (node / "enabled").read_text().strip() == "enabled":
                return True
        except OSError:
            continue
    return False


def guard_loaded(pid: int, proc: Path = session.PROC) -> bool:
    try:
        return GUARD in (proc / str(pid) / "maps").read_text()
    except OSError:
        return False


class Renderer:
    """The desktop app drawing the page of the panel: its frames (files, three taking turns) go to the panel, the newest one only."""

    def __init__(self, process: subprocess.Popen, frames: Path, show: Callable[[Path], bool], on_end: Callable[[], None]):
        self.process, self.frames, self.show, self.on_end = process, frames, show, on_end
        self.condition = threading.Condition()
        self.slot: str | None = None
        self.stopped = False
        self.threads = [threading.Thread(target=self._read, name="panel-renderer", daemon=True),
                        threading.Thread(target=self._send, name="panel-frames", daemon=True)]

    def start(self) -> None:
        for thread in self.threads:
            thread.start()

    def _read(self) -> None:
        for line in self.process.stdout:
            parts = line.split()
            if parts[:1] == ["F"] and len(parts) >= 2:
                with self.condition:
                    self.slot = parts[1]
                    self.condition.notify()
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
                self.condition.wait_for(lambda: self.slot is not None or self.stopped)
                if self.stopped:
                    return
                slot, self.slot = self.slot, None
            if not self.show(self.frames / f"frame{slot}.raw"):
                log.warning("the panel does not take pictures any more")
                self.on_end()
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

    def show(self, file: Path) -> bool:
        """A picture of XRGB pixels from a file; true when the panel took it."""
        try:
            self.process.stdin.write(f"raw {file}\n")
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
                               text=True, env={"PATH": "/usr/bin:/bin", **{k: v for k, v in os.environ.items() if k.startswith("HIX_")}})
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
    as_user = {"user": uid, "group": user.pw_gid, "extra_groups": os.getgrouplist(user.pw_name, user.pw_gid)} if os.geteuid() == 0 else {}
    command = ["nice", "-n", "19", str(binary), "--no-sandbox", "--ozone-platform=x11", "--panel", f"--url={url}",
               f"--size={size[0]}x{size[1]}", f"--fps={FRAME_RATE}", f"--dir={frames}"]
    return subprocess.Popen(command, cwd=binary.parent, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                            text=True, **as_user)


def page_url() -> str | None:
    """The page of the panel, served by the daemon for web access; None when that is switched off."""
    return f"http://{config.API_HOST}:{config.web_port()}/#panel" if config.web_port() else None


class PanelEffect:
    def __init__(self, internal: str | None, binary: Path | None = None, drm: Path = Path("/sys/class/drm"),
                 find_game: Callable[[], tuple[int, int] | None] = session.game_mode_process, start=start_panel,
                 guard=guard_loaded, clock=time.monotonic, desktop: Path | None = None, frames: Path | None = None,
                 render=start_renderer, url: Callable[[], str | None] = page_url):
        self.internal = internal
        self.binary = binary if binary is not None else config.panel_binary()
        self.drm = drm
        self.find_game = find_game
        self.start = start
        self.guard = guard
        self.clock = clock
        self.desktop = desktop if desktop is not None else config.desktop_binary()      # draws the page
        self.frames = frames if frames is not None else Path("/run") / config.APP_NAME / "panel-frames"
        self.render, self.url = render, url
        self.on_start: Callable[[int | None], None] = lambda pid: None      # so that the end of the process can be waited for
        self.enabled = False
        self.panel: Panel | None = None
        self.tried_at = -RETRY_SECONDS
        self.warned: str | None = None

    # what should be
    def target(self) -> int | None:
        """The gamescope to light the panel beside, or None when the panel is not wanted now."""
        return self.candidate() if self.enabled else None

    def candidate(self) -> int | None:
        """Like target, whatever the switch says: where the panel could be lit now."""
        if not self.internal or not self.binary.exists() or not self.desktop.exists() or not self.url():
            return None
        game = self.find_game()
        if game is None or not external_active(self.internal, self.drm):
            return None
        if not self.guard(game[0]):
            self._warn("the guard library is not loaded in gamescope: restart game mode once")
            return None
        return game[0]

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

    def healthy(self) -> bool:
        wanted = self.target()
        running = self.panel is not None and self.panel.alive()
        if not wanted:
            return not running
        if running:
            return self.panel.gamescope == wanted
        return self.clock() - self.tried_at < RETRY_SECONDS      # time to try again when it is over

    def _follow(self) -> None:
        wanted = self.target()
        if self.panel and (not self.panel.alive() or self.panel.gamescope != wanted):
            self._end()
        if wanted and self.panel is None and self.clock() - self.tried_at >= RETRY_SECONDS:
            self.tried_at = self.clock()
            self.panel = self.start(self.binary, wanted, self.internal)
            if self.panel:
                self.on_start(self.panel.process.pid)
                try:
                    process = self.render(self.desktop, self.url(), self.frames, self.panel.size)
                except OSError as error:
                    log.warning("the page of the panel could not be drawn: %s", error)
                    self._end()
                    return
                panel = self.panel
                panel.renderer = Renderer(process, self.frames, panel.show, lambda: panel.process.terminate())      # the panel is lit and shows nothing: let go of it
                panel.renderer.start()

    def _end(self) -> None:
        self.on_start(None)
        if self.panel:
            self.panel.stop()
            log.info("built-in panel released")
        self.panel = None

    def close(self) -> None:
        self.enabled = False
        self._end()
