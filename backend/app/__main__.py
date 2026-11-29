# SPDX-License-Identifier: GPL-3.0-only
"""`python -m app`: runs the daemon."""
from __future__ import annotations

import uvicorn

from app import config
from app.logsetup import setup_logging
from app.main import create_app


def main() -> None:
    setup_logging()
    uvicorn.run(create_app(), host=config.API_HOST, port=config.api_port(), log_config=None, access_log=False,
                timeout_graceful_shutdown=3)  # the overlay's stream does not end by itself


if __name__ == "__main__":
    main()
