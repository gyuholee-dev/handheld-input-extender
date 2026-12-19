# SPDX-License-Identifier: GPL-3.0-only
import asyncio
import os
import sys
import threading
import traceback

import decky

# Backend modules live in py_modules/, which Decky adds to the import path.
sys.path.insert(0, os.path.join(decky.DECKY_PLUGIN_DIR, "py_modules"))

from hix.client import Client  # noqa: E402

# the scale is given as Xwayland on gamescope reports none: the screen is 1920x1200 and the app is drawn for 960x600
APP = ["/opt/handheld-input-extender/desktop/handheld-input-extender", "--no-sandbox", "--ozone-platform=x11",
       "--force-device-scale-factor=1.5", "--game-mode"]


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

    async def open_app(self):
        # started in the user's session, not by Steam. A second start while the app runs (it may be in the background) brings
        # that one to the screen and ends (the app sees to it)
        folder = f"/run/user/{os.getuid()}"
        env = {"PATH": "/usr/bin", "XDG_RUNTIME_DIR": folder, "DBUS_SESSION_BUS_ADDRESS": f"unix:path={folder}/bus"}
        process = await asyncio.create_subprocess_exec("systemd-run", "--user", "--quiet", "--collect", "--setenv=DISPLAY=:0",
                                                       *APP, env=env)
        if await process.wait():
            raise RuntimeError("the app could not be started")

    async def quit_app(self):
        # for the time being: ends the app that stays in the background after its window is closed
        process = await asyncio.create_subprocess_exec("pkill", "-f", f"^{APP[0]} .*--game-mode", env={"PATH": "/usr/bin"})
        await process.wait()      # 1: there was none

    async def menu_opened(self):
        # the app, if it runs, watches this file and makes way for Steam's menu
        with open(f"/run/user/{os.getuid()}/hix-yield", "w") as file:
            file.write("1")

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
