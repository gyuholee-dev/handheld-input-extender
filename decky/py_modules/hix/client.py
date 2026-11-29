# SPDX-License-Identifier: GPL-3.0-only
"""The plugin's way to the daemon: its local API with the token of this run. No decky imports, so it can be tested anywhere."""
import json
import os
import urllib.error
import urllib.request

TOKEN_FILE = os.environ.get("HIX_TOKEN_FILE", "/run/handheld-input-extender/token")
URL = f"http://127.0.0.1:{os.environ.get('HIX_API_PORT', '9475')}/api"
TIMEOUT = 5


class Client:
    def __init__(self, url: str = URL, token_file: str = TOKEN_FILE):
        self.url = url
        self.token_file = token_file

    def request(self, method: str, path: str, body=None):
        """The answer as data, or None when the daemon cannot be reached."""
        try:
            with open(self.token_file, encoding="utf-8") as file:
                token = file.read().strip()
            request = urllib.request.Request(
                self.url + path, method=method, data=None if body is None else json.dumps(body).encode(),
                headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
            with urllib.request.urlopen(request, timeout=TIMEOUT) as answer:
                return json.load(answer)
        except urllib.error.HTTPError as error:
            if error.code in (404, 409):      # refused (a locked profile, a deleted one): show how things are
                return self.state() if path != "/state" else None
            return None
        except (OSError, ValueError):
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

    def report_game(self, app_id, name: str, running: list):
        return self.request("PUT", "/state/game", {"app_id": app_id, "name": name, "running": running})
