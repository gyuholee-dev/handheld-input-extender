# SPDX-License-Identifier: GPL-3.0-only
"""The log: one line per record on stdout (the journal keeps it when run as a service). Logs are written in English."""
from __future__ import annotations

import logging
import os
import sys

LEVELS = {"debug": logging.DEBUG, "info": logging.INFO, "warn": logging.WARNING, "error": logging.ERROR}


def setup_logging(name: str = "daemon") -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter(f"[{name}] %(levelname)s %(message)s"))
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(LEVELS.get(os.environ.get("HIX_LOG_LEVEL", "").lower(), logging.INFO))
