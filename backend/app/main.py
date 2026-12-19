# SPDX-License-Identifier: GPL-3.0-only
"""Builds the daemon: device definition, effects, controller and API."""
from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import secrets
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from app import __version__, config, logsetup
from app.api.routes import router
from app.devicedef import Device, find_device, read_product_name
from app.services import session
from app.services.controller import Controller, Effect
from app.services.extensions import ExtensionHost
from app.services.inputplumber import InputPlumber, handled_buttons, holders, taken_over, uses_profile
from app.services.inputs import InputEffect
from app.services.keyboard import KeyboardWatch
from app.services.panel import PanelEffect
from app.services.recorder import Recorder
from app.services.overlay_feed import RETRY_SECONDS, Feed, OverlayEffect
from app.services.runner import Runner
from app.services.screens import NOTICE, Screens
from app.services.sticks import StickMouse
from app.services.store import Store, StoreError
from app.services.watch import DisplayWatcher, ExitWatcher, FileWatcher, MountWatcher, watch_inputplumber
from app.web import WebGate

log = logging.getLogger(__name__)


class RemapEffect:
    """Body buttons: an InputPlumber profile, loaded only when the mapping changes or was lost."""

    def __init__(self, backend: InputPlumber):
        self.backend = backend
        self.loaded: tuple | None = None

    def apply(self, profile, settings) -> None:
        buttons = handled_buttons(profile, self.backend.device)      # a change of the others is nothing to InputPlumber
        wanted = (profile.id, tuple(sorted((s, tuple((o.type, o.key, o.value) for o in chosen)) for s, chosen in buttons.items())),
                  tuple(sorted(taken_over(profile, self.backend.device))),
                  tuple(sorted(holders(profile, self.backend.device).items()))) if uses_profile(profile, self.backend.device) else ()
        if wanted == self.loaded and self.backend.healthy():
            return
        self.loaded = None
        self.backend.apply(profile)
        self.loaded = wanted

    def heard(self, kind: str, name: str | None) -> bool:
        return self.backend.heard(kind, name)

    def healthy(self) -> bool:
        return self.backend.healthy()


class Watchers:
    """Turns the events of the device into "look again" for the runner."""

    RUNTIME = Path("/run/user")

    @classmethod
    async def start(cls, runner: Runner, effects: list[Effect], screens: Screens, look_for_game_mode) -> "Watchers":
        self = cls()

        def mode_changed() -> None:
            look_for_game_mode(self)
            runner.trigger()

        def files_changed(folder: Path, name: str) -> None:
            if folder == self.RUNTIME:
                self.files.watch(folder / name)
                mode_changed()
            elif folder.parent == self.RUNTIME:
                if name.startswith("gamescope") or name == NOTICE:      # NOTICE: gamescope has set a mode
                    mode_changed()
            else:
                log.info("input devices changed: %s", name)
                runner.trigger()      # an input device appeared or went

        def heard(kind: str, name) -> None:
            if kind == "input":       # a button, not a change: nothing to look at again
                for effect in effects:
                    if isinstance(effect, InputEffect):
                        effect.special(*name)
                return
            if kind != "profile":
                log.info("InputPlumber: %s %s", kind, name or "")
            if any([effect.heard(kind, name) for effect in effects if hasattr(effect, "heard")]) or kind != "profile":
                runner.trigger()

        def mounts_changed() -> None:
            if any([self.files.watch(folder) for folder in self.RUNTIME.glob("*")]):
                mode_changed()

        self.look_again = mode_changed
        self.session = ExitWatcher(mode_changed)
        self.files = FileWatcher(files_changed)
        self.mounts = MountWatcher(mounts_changed)      # before the folders are looked at, so that no mount is missed
        self.files.watch(self.RUNTIME)
        for folder in self.RUNTIME.glob("*"):
            self.files.watch(folder)
        self.files.watch(Path("/dev/input"))
        self.bus = await watch_inputplumber(heard)

        def process_ended() -> None:
            mode_changed()
            runner.later(RETRY_SECONDS + 0.1)      # nothing tells when starting it again would work

        def display_changed() -> None:
            """The kernel tells about the monitor before the game moves to it, or away from it. The move itself is told by the
            guard library; only without that is it looked at again after a while."""
            mode_changed()
            if not screens.state.notices:
                loop.call_later(1.0, mode_changed)
                loop.call_later(3.0, mode_changed)

        loop = asyncio.get_running_loop()
        panels = [effect for effect in effects if isinstance(effect, PanelEffect)]
        self.displays = DisplayWatcher(display_changed, lambda: [panel.backlight_changed() for panel in panels])
        self.overlay = ExitWatcher(process_ended)
        self.panel = ExitWatcher(process_ended)      # the panel process ends: look again, and try again later
        for effect in effects:
            if isinstance(effect, OverlayEffect):
                effect.on_start = lambda pid: loop.call_soon_threadsafe(self.overlay.watch, pid)
            if isinstance(effect, PanelEffect):
                effect.on_start = lambda pid: loop.call_soon_threadsafe(self.panel.watch, pid)
                effect.on_change = runner.trigger
            if isinstance(effect, InputEffect):
                effect.on_lost = runner.trigger
        mode_changed()
        return self

    def close(self) -> None:
        self.mounts.close()
        self.session.close()
        self.overlay.close()
        self.panel.close()
        self.displays.close()
        self.files.close()
        self.bus.disconnect()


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
