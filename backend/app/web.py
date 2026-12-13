# SPDX-License-Identifier: GPL-3.0-only
"""Web access: the app's screens in a browser of another computer on the network.

The daemon listens on a second port, for the network. Requests that arrive there pass this front door: no token and no
password (not yet), but only what the app's screens need — their files, the profiles, the settings and the notice of
changes. Everything else, switching included, stays with the local port. Two things keep a web page of another site, open
in a browser of the same network, from using it: a request that changes something must come from this page itself, and the
address asked for must be this machine's own name or an address (not a foreign name pointed here).
"""
from __future__ import annotations

import ipaddress
import logging
import re
import socket
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from starlette.responses import JSONResponse, PlainTextResponse
from starlette.staticfiles import StaticFiles

log = logging.getLogger(__name__)
CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; "
       "connect-src 'self'; frame-src http://127.0.0.1:*; object-src 'none'; base-uri 'self'; frame-ancestors 'none'")
PROFILE = r"[a-z0-9-]{1,40}"
ALLOWED = (
    ("GET", re.compile(r"/api/(info|profiles|settings|events|capture|overlay/stream|panel/picture)")),
    ("POST", re.compile(r"/api/(profiles|log|log/export)")),
    ("PUT", re.compile(rf"/api/profiles/{PROFILE}")),
    ("DELETE", re.compile(rf"/api/profiles/{PROFILE}")),
    ("PATCH", re.compile(r"/api/settings")),
)
STREAMS = ("/api/events", "/api/capture", "/api/overlay/stream")
MAX_STREAMS = 8          # open pages that follow changes; each one holds a thread
MAX_BODY = 256 * 1024


def lan_address() -> str:
    """The address other computers would use. Connecting a UDP socket sends nothing; it only picks a route."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        try:
            probe.connect(("10.255.255.255", 1))
            return probe.getsockname()[0]
        except OSError:
            return "127.0.0.1"


def own_host(host: str) -> bool:
    """Whether the Host header names this machine: an IP address, localhost, its host name, or that name under .local."""
    name = urlsplit(f"//{host}").hostname or ""
    try:
        ipaddress.ip_address(name)
        return True
    except ValueError:
        own = socket.gethostname().lower()
        return name in ("localhost", own, f"{own}.local")


def _header(scope: dict, name: bytes) -> str:
    return next((value.decode("latin-1") for key, value in scope.get("headers", []) if key == name), "")


class WebGate:
    """ASGI middleware: connections to the web port get these rules, all others go on unchanged."""

    def __init__(self, app: Any, port: int, folder: Path):
        self.app = app
        self.port = port
        self.static = StaticFiles(directory=folder, html=True) if (folder / "index.html").is_file() else None
        self.streams = 0

    async def __call__(self, scope: dict, receive: Any, send: Any) -> None:
        if scope["type"] == "lifespan" or (scope.get("server") or ("", 0))[1] != self.port:
            return await self.app(scope, receive, send)
        if scope["type"] != "http":
            return await send({"type": "websocket.close", "code": 1008})

        def refuse(status: int, why: str):
            log.warning("refused %s %s: %s", scope["method"], scope["path"][:100], why)
            return JSONResponse({"detail": why}, status_code=status)(scope, receive, send)

        method, path, host = scope["method"], scope["path"], _header(scope, b"host")
        if not own_host(host):
            return await refuse(403, "unknown host name")
        if method not in ("GET", "HEAD"):
            origin = _header(scope, b"origin")
            if origin and urlsplit(origin).netloc != host:
                return await refuse(403, "request from another site")
            length = _header(scope, b"content-length")
            if method != "DELETE" and (not _header(scope, b"content-type").startswith("application/json")
                                       or not length.isdigit() or int(length) > MAX_BODY):
                return await refuse(400, "a JSON body of reasonable size is required")

        async def with_policy(message: dict) -> None:
            if message["type"] == "http.response.start":
                message["headers"] = [*message.get("headers", []), (b"content-security-policy", CSP.encode()),
                                      (b"x-content-type-options", b"nosniff")]
            await send(message)

        if path.startswith("/api"):
            if not any(method == allowed and pattern.fullmatch(path) for allowed, pattern in ALLOWED):
                return await refuse(403, "not available through web access")
            flagged = {**scope, "hix_web": True}
            if path not in STREAMS:
                return await self.app(flagged, receive, with_policy)
            if self.streams >= MAX_STREAMS:
                return await refuse(503, "too many open pages")
            self.streams += 1
            try:
                return await self.app(flagged, receive, with_policy)
            finally:
                self.streams -= 1
        if self.static is None or method not in ("GET", "HEAD"):
            return await PlainTextResponse("Not found", status_code=404)(scope, receive, send)
        async def asked_again(message: dict) -> None:
            if message["type"] == "http.response.start":      # or a browser keeps showing the screens of before an update
                message["headers"] = [*message.get("headers", []), (b"cache-control", b"no-cache")]
            await with_policy(message)

        try:
            await self.static(scope, receive, asked_again)
        except Exception as error:      # a file that is not there
            if getattr(error, "status_code", None) != 404:
                raise
            await PlainTextResponse("Not found", status_code=404)(scope, receive, send)
