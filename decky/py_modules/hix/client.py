# SPDX-License-Identifier: GPL-3.0-only
"""The plugin's way to the daemon: its local API with the token of this run. No decky imports, so it can be tested anywhere."""
import http.client
import json
import os
import threading
import urllib.error
import urllib.request

TOKEN_FILE = os.environ.get("HIX_TOKEN_FILE", "/run/handheld-input-extender/token")
URL = f"http://127.0.0.1:{os.environ.get('HIX_API_PORT', '9475')}/api"
TIMEOUT = 5


class Client:
    def __init__(self, url: str = URL, token_file: str = TOKEN_FILE):
        self.url = url
        self.token_file = token_file
        self.last_report = None      # told again when the daemon comes back, as it starts without it
        self.steam_ui_open = False   # likewise
        self.ui_loaded = False       # likewise

    def request(self, method: str, path: str, body=None):
        """The answer as data, or None when the daemon cannot be reached."""
        try:
            with open(self.token_file, encoding="utf-8") as file:
                token = file.read().strip()
            request = urllib.request.Request(
                self.url + path, method=method, data=None if body is None else json.dumps(body).encode(),
                headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
            with urllib.request.urlopen(request, timeout=TIMEOUT) as answer:
                body = answer.read()
                return json.loads(body) if body else {}
        except urllib.error.HTTPError as error:
            if error.code in (404, 409):      # refused (a locked profile, a deleted one): show how things are
                return self.state() if path != "/state" else None
            return None
        except (OSError, ValueError, http.client.HTTPException):
            return None

    def state(self):
        return self.request("GET", "/state")

    def activate(self, profile_id: str):
        return self.request("POST", "/state/activate", {"profile_id": profile_id})

    def set_game_switch(self, enabled: bool):
        return self.request("PUT", "/state/game-switch", {"enabled": enabled})

    def update_settings(self, patch: dict):
        if self.request("PATCH", "/settings", patch) is None:
            return None
        return self.state()

    def report_game(self, app_id, name: str, running: list, own: bool = False):
        self.last_report = {"app_id": app_id, "name": name, "running": running, "own": own}
        return self.request("PUT", "/state/game", self.last_report)

    def report_steam_ui(self, open_: bool):
        self.steam_ui_open = open_
        return self.request("PUT", "/state/steam-ui", {"open": open_})

    def report_plugin_ui(self, loaded: bool):
        self.ui_loaded = loaded
        return self.request("PUT", "/state/plugin-ui", {"loaded": loaded})

    def report_app_opening(self, opening: bool):
        return self.request("PUT", "/state/app-opening", {"opening": opening})

    def log(self, level: str, message: str) -> None:
        """Into the daemon's log; lost when the daemon cannot be reached (the plugin's own log keeps it too)."""
        self.request("POST", "/log", {"source": "decky", "records": [{"level": level, "message": message[:4000]}]})

    def follow(self, tell, stop: threading.Event, retry_seconds: float = 2.0) -> None:
        """Blocks: `tell(state)` for every change of the daemon, `tell(None)` when it is gone. While there is no connection
        it tries again after a pause; with a connection it only waits for what the daemon sends."""
        while not stop.is_set():
            try:
                with open(self.token_file, encoding="utf-8") as file:
                    token = file.read().strip()
                # the daemon does nothing in game mode unless this is read
                request = urllib.request.Request(self.url + "/events?screen=plugin", headers={"Authorization": f"Bearer {token}"})
                with urllib.request.urlopen(request, timeout=60) as stream:
                    if self.ui_loaded:
                        self.report_plugin_ui(True)
                    if self.last_report:
                        self.request("PUT", "/state/game", self.last_report)
                    if self.steam_ui_open:
                        self.report_steam_ui(True)
                    named = False      # an event with a name (the log's line) is not a state
                    for line in stream:
                        if stop.is_set():
                            return
                        if line.startswith(b"event: "):
                            named = True
                        elif line.startswith(b"data: ") and not named:
                            tell(json.loads(line[6:]))
                        elif line == b"\n":
                            named = False
            except (OSError, ValueError, http.client.HTTPException):
                pass
            if stop.is_set():
                return
            tell(None)
            stop.wait(retry_seconds)
