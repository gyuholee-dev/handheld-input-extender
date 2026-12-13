# SPDX-License-Identifier: GPL-3.0-only
"""`python -m app`: runs the daemon."""
from __future__ import annotations

import logging
import signal
import socket
import sys

import uvicorn

from app import config
from app.logsetup import setup_logging
from app.main import create_app
from app.web import lan_address

log = logging.getLogger("app")


def listen(host: str, port: int) -> socket.socket:
    listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        listener.bind((host, port))
    except OSError:
        listener.close()
        raise
    return listener


def sockets() -> list[socket.socket]:
    """The local port of the API, and the network port of web access. Without the second one the daemon still runs."""
    found = [listen(config.API_HOST, config.api_port())]
    log.info("API on http://%s:%d", config.API_HOST, config.api_port())
    if config.web_port():
        try:
            found.append(listen("0.0.0.0", config.web_port()))
            log.info("web access on http://%s:%d", lan_address(), config.web_port())
        except OSError as error:
            log.error("web access is not served: %s", error)
    return found


class Server(uvicorn.Server):
    def handle_exit(self, sig, frame) -> None:
        # the event streams do not end by themselves, and the server waits for them before shutting the app down
        app = self.config.app
        app.state.controller.end_capture()
        app.state.controller.end_control()
        app.state.feed.close()
        app.state.states.close()
        super().handle_exit(sig, frame)


def main() -> None:
    setup_logging(config.paths().logs)
    # the server sends the signal on after shutting down: leaving this way lets the rest of the log be written
    signal.signal(signal.SIGTERM, lambda number, frame: sys.exit(0))
    settings = uvicorn.Config(create_app(), log_config=None, access_log=False, timeout_graceful_shutdown=3)
    Server(settings).run(sockets=sockets())


if __name__ == "__main__":
    main()
