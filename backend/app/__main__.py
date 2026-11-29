# SPDX-License-Identifier: GPL-3.0-only
"""`python -m app`: runs the daemon."""
from __future__ import annotations

import uvicorn

from app import config
from app.logsetup import setup_logging
from app.main import create_app


class Server(uvicorn.Server):
    def handle_exit(self, sig, frame) -> None:
        # the event streams do not end by themselves, and the server waits for them before shutting the app down
        app = self.config.app
        app.state.feed.close()
        app.state.states.close()
        super().handle_exit(sig, frame)


def main() -> None:
    setup_logging()
    settings = uvicorn.Config(create_app(), host=config.API_HOST, port=config.api_port(), log_config=None, access_log=False,
                              timeout_graceful_shutdown=3)
    Server(settings).run()


if __name__ == "__main__":
    main()
