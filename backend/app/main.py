# SPDX-License-Identifier: GPL-3.0-only
"""Builds the daemon: device definition, effects, controller and API."""
from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import secrets

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from app import __version__, config
from app.api.routes import router
from app.devicedef import Device, find_device, read_product_name
from app.services import session
from app.services.controller import Controller, Effect
from app.services.inputplumber import InputPlumber
from app.services.inputs import InputEffect
from app.services.overlay_feed import Feed, OverlayEffect
from app.services.store import Store, StoreError

log = logging.getLogger(__name__)
POLL_SECONDS = 1.0


class RemapEffect:
    """Body buttons: an InputPlumber profile, loaded only when the mapping changes or was lost."""

    def __init__(self, backend: InputPlumber):
        self.backend = backend
        self.loaded: tuple | None = None

    def apply(self, profile, settings) -> None:
        wanted = (profile.id, tuple(sorted((s, o.type, o.key) for s, o in profile.buttons.items()))) if profile.buttons else ()
        if wanted == self.loaded and self.backend.healthy():
            return
        self.loaded = None
        self.backend.apply(profile)
        self.loaded = wanted

    def healthy(self) -> bool:
        return self.backend.healthy()


class FakeEffect:
    """HIX_FAKE=1: nothing is done to any device (development on a computer that is not the handheld)."""

    def apply(self, profile, settings) -> None:
        log.info("(fake) apply %s", profile.id)

    def healthy(self) -> bool:
        return True


def is_fake() -> bool:
    return os.environ.get("HIX_FAKE") == "1"


def load_device(paths: config.Paths) -> Device:
    return find_device(paths.devices, os.environ.get("HIX_DEVICE_PRODUCT") or ("83N0" if is_fake() else read_product_name()))


def build_effects(device: Device, paths: config.Paths, feed: Feed) -> list[Effect]:
    if is_fake():
        return [FakeEffect()]
    # the buttons first: the wheel grab takes InputPlumber's mouse, which a new profile does not replace
    overlay = OverlayEffect(feed)
    return [RemapEffect(InputPlumber(device, paths.runtime)), InputEffect(device, on_touch=overlay.touch), overlay]


def write_token(paths: config.Paths) -> str:
    """A new token for this run, readable by the desktop user only."""
    token = secrets.token_urlsafe(32)
    paths.runtime.mkdir(parents=True, exist_ok=True)
    file = paths.token_file
    file.unlink(missing_ok=True)
    handle = os.open(file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(handle, "w") as stream:
        stream.write(token)
    if os.geteuid() == 0:
        os.chown(file, session.desktop_uid(), -1)
    return token


def create_app(paths: config.Paths | None = None, effects: list[Effect] | None = None, game_mode=None) -> FastAPI:
    paths = paths or config.paths()
    device = load_device(paths)
    store = Store(paths)
    feed = Feed()
    controller = Controller(
        store,
        build_effects(device, paths, feed) if effects is None else effects,
        game_mode or ((lambda: True) if is_fake() else (lambda: session.game_mode_uid() is not None)),
    )

    async def poll() -> None:
        while True:
            try:
                await asyncio.to_thread(controller.refresh)
            except Exception:  # the daemon keeps running; the next round tries again
                log.exception("refresh failed")
            await asyncio.sleep(POLL_SECONDS)

    @contextlib.asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.token = write_token(paths)
        task = asyncio.create_task(poll())
        log.info("daemon %s started for %s", __version__, device.name)
        try:
            yield
        finally:
            task.cancel()
            feed.close()
            await asyncio.to_thread(controller.stop)
            log.info("daemon stopped")

    app = FastAPI(title="Handheld Input Extender", version=__version__, lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.controller = controller
    app.state.device = device
    app.state.feed = feed
    app.include_router(router)

    @app.exception_handler(StoreError)
    async def store_error(request: Request, error: StoreError) -> JSONResponse:
        return JSONResponse({"detail": str(error)}, status_code=error.status)

    @app.exception_handler(ValidationError)
    async def validation_error(request: Request, error: ValidationError) -> JSONResponse:
        return JSONResponse({"detail": error.errors(include_url=False, include_context=False, include_input=False)}, status_code=422)

    return app
