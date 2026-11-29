# SPDX-License-Identifier: GPL-3.0-only
"""`python -m app.overlay`: follows the daemon's overlay stream and draws it. Started by the daemon as the desktop user."""
from __future__ import annotations

import json
import logging
import queue
import threading
import time
import urllib.request

from app import config
from app.logsetup import setup_logging
from app.overlay.model import OverlayModel
from app.overlay.window import OverlayWindow

log = logging.getLogger("overlay")


def follow(updates: queue.Queue) -> None:
    """Puts every state the daemon sends into the queue; None when the stream ends."""
    try:
        token = config.paths().token_file.read_text().strip()
        request = urllib.request.Request(f"http://{config.API_HOST}:{config.api_port()}/api/overlay/stream",
                                         headers={"Authorization": f"Bearer {token}"})
        with urllib.request.urlopen(request, timeout=30) as stream:
            for line in stream:
                if line.startswith(b"data: "):
                    updates.put(json.loads(line[6:]))
    except (OSError, ValueError) as error:
        log.warning("stream ended: %s", error)
    updates.put(None)


def main() -> None:
    setup_logging("overlay")
    updates: queue.Queue = queue.Queue()
    threading.Thread(target=follow, args=(updates,), daemon=True).start()
    window, model = OverlayWindow(), OverlayModel()
    log.info("overlay on a %dx%d screen", window.width, window.height)
    try:
        while True:
            wait = model.next_change(time.monotonic())
            try:
                state = updates.get(timeout=min(wait, 1.0) if wait is not None else 1.0)
                if state is None:
                    return
                model.update(state, time.monotonic())
                while not updates.empty():
                    state = updates.get()
                    if state is None:
                        return
                    model.update(state, time.monotonic())
            except queue.Empty:
                pass
            if window.exposed():
                window.redraw()
            look = model.state
            window.show(model.boxes(time.monotonic()), look.get("color", "#5c8df6"), look.get("opacity", 0.35), look.get("labels", True))
    finally:
        window.close()


if __name__ == "__main__":
    main()
