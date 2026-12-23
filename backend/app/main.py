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

from app import __version__, config, logsetup
from app.api.routes import router
from app.devicedef import Device, find_device, read_product_name
from app.services import session
from app.services.controller import Controller, Effect
from app.services.extensions import ExtensionHost
from app.services.inputplumber import InputPlumber
from app.services.inputs import InputEffect
from app.services.keyboard import KeyboardWatch
from app.services.panel import PanelEffect
from app.services.recorder import Recorder
from app.services.overlay_feed import Feed, OverlayEffect
from app.services.runner import Runner
from app.services.remap import RemapEffect
from app.services.screens import Screens
from app.services.sticks import StickMouse
from app.services.store import Store, StoreError
from app.services.watchers import Watchers
from app.web import WebGate

log = logging.getLogger(__name__)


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


def build_effects(device: Device, paths: config.Paths, feed: Feed, screens: Screens) -> list[Effect]:
    if is_fake():
        return [FakeEffect()]
    # the buttons first: the wheel grab takes InputPlumber's mouse, which a new profile does not replace
    panel = PanelEffect(screens, frames=paths.runtime / "panel-frames")
    # the touch regions are drawn only where the game is on the built-in panel: with a monitor the window would land on that
    overlay = OverlayEffect(feed, lit=lambda: screens.state.lit)
    inputs = InputEffect(device, on_touch=overlay.touch)
    inputs.on_values = overlay.values
    inputs.on_page = panel.touch
    inputs.panel_possible = lambda: panel.candidate() is not None

    def show_extension(url: str | None) -> None:
        feed.change(extension=url)      # the page of the panel puts it underneath
        inputs.page_open = url is not None      # and the fingers outside the touch regions are its

    panel.extensions = ExtensionHost(paths.data / "extensions", show_extension)
    panel.on_lit = panel.extensions.panel
    return [RemapEffect(InputPlumber(device, paths.runtime)), inputs, overlay, panel, KeyboardWatch(device), StickMouse(device)]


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
    feed, states = Feed(), Feed()     # for the overlay, and for the clients that show the state
    screens = Screens(device.touchscreen.display if device.touchscreen else None)
    effects = build_effects(device, paths, feed, screens) if effects is None else effects
    watching = game_mode is None and not is_fake()
    game = {"on": True if is_fake() else False}
    controller = Controller(store, effects, game_mode or (lambda: game["on"]))
    hosts = [effect.extensions for effect in effects if isinstance(effect, PanelEffect) and effect.extensions]

    def publish(state: dict) -> None:
        app_id = state["game"]["app_id"] if state["game"] else None
        states.change(state=state)
        feed.change(game=app_id)
        for host in hosts:
            host.game(app_id)

    controller.listener = publish
    if is_fake():      # a computer without Decky: as if the plugin were there
        controller.plugin_streams, controller.plugin_ui = 1, True
    overlays = [effect for effect in effects if isinstance(effect, OverlayEffect)]
    for effect in effects:
        if isinstance(effect, KeyboardWatch):
            effect.told = controller.typing
    for effect in effects:
        if isinstance(effect, InputEffect):
            effect.on_profile = controller.cycle
            effect.on_capture = controller.captured
            effect.on_control = controller.controlled
            effect.on_view = lambda off, hidden: [overlay.set_view(off, hidden) for overlay in overlays]

    def look_for_game_mode(watchers: Watchers) -> None:
        state = screens.look()
        game["on"] = state.game is not None
        watchers.session.watch(state.game)

    @contextlib.asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.token = write_token(paths)
        unwatch = logsetup.watch(lambda line: states.change(log=line))      # for the footer of the screens
        runner = Runner(controller)
        app.state.runner = runner
        watchers = recorder = end_record = None
        if watching and os.environ.get("HIX_DEV") == "1":      # a development install (scripts/dev.conf)
            end_record = logsetup.setup_record(paths.logs)
            logsetup.record.info("daemon %s started", __version__)
            recorder = Recorder(device)
        try:
            if watching:
                watchers = await Watchers.start(runner, effects, screens, look_for_game_mode)
                loop = asyncio.get_running_loop()
                app.state.look_again = lambda: loop.call_soon_threadsafe(watchers.look_again)
            for effect in effects:
                if isinstance(effect, InputEffect):
                    effect.on_layer = lambda layer, pressed: controller.hold(layer, pressed) and runner.trigger()
            runner.trigger()      # only now is it known whether game mode runs
            controller.publish()
            log.info("daemon %s started for %s", __version__, device.name)
            yield
        finally:
            if watchers:
                watchers.close()
            if recorder:
                recorder.stop()
                end_record()
            runner.close()
            unwatch()
            feed.close()
            states.close()
            await asyncio.to_thread(controller.stop)
            for host in hosts:
                await asyncio.to_thread(host.close)
            log.info("daemon stopped")

    app = FastAPI(title="Input Extender", version=__version__, lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.controller = controller
    app.state.logs = paths.logs
    app.state.backdrop = paths.data / "backdrop.png"
    app.state.mapping = paths.runtime / "inputplumber-profile.yaml"
    app.state.device = device
    app.state.feed = feed
    app.state.home = session.desktop_home
    app.state.states = states
    app.state.look_again = lambda: None      # "is it game mode now?", asked when the plugin reports from Steam
    app.include_router(router)
    if config.web_port():
        app.add_middleware(WebGate, port=config.web_port(), folder=config.web_folder())

    @app.exception_handler(StoreError)
    async def store_error(request: Request, error: StoreError) -> JSONResponse:
        log.warning("refused %s %s: %s", request.method, request.url.path, error)
        return JSONResponse({"detail": str(error)}, status_code=error.status)

    @app.exception_handler(ValidationError)
    async def validation_error(request: Request, error: ValidationError) -> JSONResponse:
        detail = error.errors(include_url=False, include_context=False, include_input=False)
        log.warning("refused %s %s: %s", request.method, request.url.path, detail)
        return JSONResponse({"detail": detail}, status_code=422)

    return app
