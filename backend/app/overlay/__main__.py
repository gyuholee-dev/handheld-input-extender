# SPDX-License-Identifier: GPL-3.0-only
"""`python -m app.overlay`: follows the daemon's overlay stream and draws it. Started by the daemon as the desktop user."""
from __future__ import annotations

import json
import logging
import os
import queue
import select
import threading
import time
import urllib.request

from Xlib.error import DisplayError

from app import config
from app.logsetup import setup_child_logging
from app.overlay.model import OverlayModel
from app.overlay.window import OverlayWindow

log = logging.getLogger("overlay")


def follow(updates: queue.Queue, wake: int) -> None:
    """Puts every state the daemon sends into the queue and wakes the drawing loop; None when the stream ends."""
    def put(item) -> None:
        updates.put(item)
        os.write(wake, b"x")

    try:
        token = config.paths().token_file.read_text().strip()
        request = urllib.request.Request(f"http://{config.API_HOST}:{config.api_port()}/api/overlay/stream",
                                         headers={"Authorization": f"Bearer {token}"})
        with urllib.request.urlopen(request, timeout=60) as stream:
            for line in stream:
                if line.startswith(b"data: "):
                    put(json.loads(line[6:]))
    except (OSError, ValueError) as error:
        log.warning("stream ended: %s", error)
    put(None)


def main() -> None:
    setup_child_logging()
    updates: queue.Queue = queue.Queue()
    woken, wake = os.pipe()
    threading.Thread(target=follow, args=(updates, wake), daemon=True).start()
    try:
        window = OverlayWindow()
    except DisplayError as error:      # the screen is not there (game mode is ending or has not begun): the daemon tries again
        log.warning("no screen to draw on: %s", error)
        return
    model = OverlayModel()
    log.info("overlay on a %dx%d screen", window.width, window.height)
    try:
        while True:
            # waits for the daemon, for the X server, or for the moment the picture changes by itself (fade, hiding)
            ready = select.select([woken, window.display.fileno()], [], [], model.next_change(time.monotonic()))[0]
            if woken in ready:
                os.read(woken, 4096)
            while not updates.empty():
                state = updates.get()
                if state is None:
                    return
                model.update(state, time.monotonic())
            if window.exposed():
                window.redraw()
            look = model.state
            window.show(model.boxes(time.monotonic()), look.get("color", "#5c8df6"), look.get("opacity", 0.35), look.get("labels", True))
    finally:
        window.close()


if __name__ == "__main__":
    main()
