# SPDX-License-Identifier: GPL-3.0-only
import asyncio
import os
import re
import sys
import threading
import traceback

import decky

# Backend modules live in py_modules/, which Decky adds to the import path.
sys.path.insert(0, os.path.join(decky.DECKY_PLUGIN_DIR, "py_modules"))

from hix.client import Client  # noqa: E402

# the scale is given as Xwayland on gamescope reports none: it is Steam's own for this screen (the slider of the size of its text),
# read from Steam's settings, and no larger than MAX_SCALE; its default one on this screen (1920x1200) when they cannot be read
PROGRAM = "/opt/handheld-input-extender/desktop/handheld-input-extender"
STEAM_CONFIG = os.path.join(decky.DECKY_USER_HOME, ".local/share/Steam/config/config.vdf")
DEFAULT_SCALE = 1.8848
MAX_SCALE = 2.5


def steam_scale() -> float:
    try:
        with open(STEAM_CONFIG, encoding="utf-8", errors="replace") as file:
            block = re.search(r'"Current"\s*\{([^}]*)\}', file.read())
        return min(MAX_SCALE, round(float(re.search(r'"ScaleFactor"\s+"([0-9.]+)"', block.group(1)).group(1)), 4))
    except (OSError, AttributeError, ValueError):
        return DEFAULT_SCALE


def app_command(scale: float) -> list:
    return [PROGRAM, "--no-sandbox", "--ozone-platform=x11", f"--force-device-scale-factor={scale}", "--game-mode"]


class Plugin:
    client = Client()

    async def _call(self, function, *args):
        # a request blocks, so it runs off the event loop
        try:
            return await asyncio.get_running_loop().run_in_executor(None, function, *args)
        except Exception:
            decky.logger.exception("request failed")
            await asyncio.get_running_loop().run_in_executor(None, self.client.log, "error", traceback.format_exc())
            raise

    async def get_state(self):
        return await self._call(self.client.state)

    async def activate(self, profile_id: str):
        return await self._call(self.client.activate, profile_id)

    async def set_game_switch(self, enabled: bool):
        return await self._call(self.client.set_game_switch, enabled)

    async def update_settings(self, patch: dict):
        return await self._call(self.client.update_settings, patch)

    async def report_game(self, app_id, name: str, running: list, own: bool = False):
        return await self._call(self.client.report_game, app_id, name, running, own)

    async def report_steam_ui(self, open_: bool):
        return await self._call(self.client.report_steam_ui, open_)

    async def report_plugin_ui(self, loaded: bool):
        return await self._call(self.client.report_plugin_ui, loaded)

    async def report_app_opening(self, opening: bool):
        return await self._call(self.client.report_app_opening, opening)

    async def open_app(self):
        # started in the user's session, not by Steam. A second start while the app runs (it may be in the background) brings
        # that one to the screen and ends (the app sees to it)
        scale = steam_scale()
        # an app that stays in the background keeps the scale it started with: it starts anew when Steam's has changed
        running = await asyncio.create_subprocess_exec("pgrep", "-f", f"^{PROGRAM} .*--game-mode", env={"PATH": "/usr/bin"},
                                                       stdout=asyncio.subprocess.DEVNULL)
        current = await asyncio.create_subprocess_exec("pgrep", "-f", f"^{PROGRAM} .*--force-device-scale-factor={scale} ",
                                                       env={"PATH": "/usr/bin"}, stdout=asyncio.subprocess.DEVNULL)
        if await running.wait() == 0 and await current.wait() != 0:
            await self.quit_app()
        folder = f"/run/user/{os.getuid()}"
        env = {"PATH": "/usr/bin", "XDG_RUNTIME_DIR": folder, "DBUS_SESSION_BUS_ADDRESS": f"unix:path={folder}/bus"}
        process = await asyncio.create_subprocess_exec("systemd-run", "--user", "--quiet", "--collect", "--setenv=DISPLAY=:0",
                                                       *app_command(scale), env=env)
        if await process.wait():
            raise RuntimeError("the app could not be started")

    async def quit_app(self):
        # for the time being: ends the app that stays in the background after its window is closed
        process = await asyncio.create_subprocess_exec("pkill", "-f", f"^{PROGRAM} .*--game-mode", env={"PATH": "/usr/bin"})
        await process.wait()      # 1: there was none
        # until it has ended it holds the single-instance lock, on which a new one would quit
        ended = await asyncio.create_subprocess_exec("pidwait", "-f", f"^{PROGRAM} .*--game-mode", env={"PATH": "/usr/bin"},
                                                     stdout=asyncio.subprocess.DEVNULL)
        await asyncio.wait_for(ended.wait(), 5)

    async def menu_opened(self):
        # the app, if it runs, watches this file and makes way for Steam's menu
        with open(f"/run/user/{os.getuid()}/hix-yield", "w") as file:
            file.write("1")
        # an app that did not come up must not keep the buttons: the menu that opens is the way out of it
        await self._call(self.client.report_app_opening, False)

    async def log(self, level: str, message: str):
        await asyncio.get_running_loop().run_in_executor(None, self.client.log, level, message)

    async def _main(self):
        loop = asyncio.get_running_loop()
        self.stopping = threading.Event()

        def tell(state):
            asyncio.run_coroutine_threadsafe(decky.emit("state", state), loop)

        # its own thread: it blocks for as long as the plugin is loaded
        threading.Thread(target=self.client.follow, args=(tell, self.stopping), daemon=True).start()
        decky.logger.info("Input Extender plugin loaded")
        await self.log("info", "plugin loaded")

    async def _unload(self):
        self.stopping.set()
        decky.logger.info("Input Extender plugin unloaded")
        await self.log("info", "plugin unloaded")
