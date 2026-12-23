# SPDX-License-Identifier: GPL-3.0-only
"""The REST API. Every call needs the token of this run (Authorization: Bearer ...)."""
from __future__ import annotations

import base64
import hmac
import json
import logging
import queue
import threading
import time
from typing import Any, Callable, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from app import __version__, config, logsetup, outputs
from app.info import device_info
from app.schemas import Profile, ProfileBody, Settings
from app.services import logexport, session
from app.services.controller import Controller
from app.services.picture import game_picture
from app.web import lan_address


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Backdrop(Strict):
    image: str = Field(max_length=200_000, pattern=r"^data:image/png;base64,[A-Za-z0-9+/]+=*$")


class Activate(Strict):
    profile_id: str
    reassign: bool = False      # in a game with an assigned profile, the choice becomes it (not refused)


class GameSwitch(Strict):
    enabled: bool


class GameReport(Strict):
    app_id: str | None
    name: str = ""
    running: list[str] = []
    own: bool = False                  # what is on screen is this app itself (Steam's shortcut of it): no game, and no mapping


class SteamUiReport(Strict):
    open: bool


class AppOpeningReport(Strict):
    opening: bool


class PluginUiReport(Strict):
    loaded: bool


class Record(Strict):
    level: Literal["debug", "info", "warn", "error"]
    message: str = Field(max_length=4000)
    time: float | None = None          # when it happened (seconds), for one that was held back while the daemon was away


class Records(Strict):
    source: Literal["desktop", "web", "panel", "decky"]
    records: list[Record] = Field(max_length=50)


def authorised(request: Request) -> None:
    if request.scope.get("hix_web"):     # came in through the web port, which has its own rules (web.py)
        return
    given = request.headers.get("authorization", "")
    if not hmac.compare_digest(given.encode(), f"Bearer {request.app.state.token}".encode()):
        raise HTTPException(401, "missing or wrong token")


def controller(request: Request) -> Controller:
    return request.app.state.controller


router = APIRouter(prefix="/api", dependencies=[Depends(authorised)])


@router.get("/info")
def info(request: Request) -> dict[str, Any]:
    port = config.web_port()
    return {"version": __version__, "device": device_info(request.app.state.device), "outputs": outputs.catalog(),
            "web_address": f"http://{lan_address()}:{port}" if port else None}


@router.get("/state")
def state(control: Controller = Depends(controller)) -> dict[str, Any]:
    return control.state()


@router.post("/state/activate")
def activate(body: Activate, control: Controller = Depends(controller)) -> dict[str, Any]:
    control.activate(body.profile_id, body.reassign)
    return control.state()


@router.put("/state/game-switch")
def game_switch(body: GameSwitch, control: Controller = Depends(controller)) -> dict[str, Any]:
    control.set_game_switch(body.enabled)
    return control.state()


@router.put("/state/game")
def game(body: GameReport, request: Request, control: Controller = Depends(controller)) -> dict[str, Any]:
    request.app.state.look_again()      # the report comes from Steam's game mode screens: they are up now
    control.report_game(body.app_id, body.name, body.running, body.own)
    return control.state()


@router.put("/state/steam-ui")
def steam_ui(body: SteamUiReport, control: Controller = Depends(controller)) -> dict[str, Any]:
    control.report_steam_ui(body.open)
    return control.state()


@router.put("/state/app-opening")
def app_opening(body: AppOpeningReport, control: Controller = Depends(controller)) -> dict[str, Any]:
    control.report_app_opening(body.opening)
    return control.state()


@router.put("/state/plugin-ui")
def plugin_ui(body: PluginUiReport, request: Request, control: Controller = Depends(controller)) -> dict[str, Any]:
    request.app.state.look_again()      # it speaks from Steam's screens: whether game mode runs matters now
    control.report_plugin_ui(body.loaded)
    return control.state()


@router.get("/profiles")
def profiles(control: Controller = Depends(controller)) -> list[Profile]:
    return control.store.profiles()


@router.post("/profiles", status_code=201)
def create_profile(body: ProfileBody, control: Controller = Depends(controller)) -> Profile:
    return control.create_profile(body)


@router.put("/profiles/{profile_id}")
def save_profile(profile_id: str, body: ProfileBody, control: Controller = Depends(controller)) -> Profile:
    return control.save_profile(profile_id, body)


@router.delete("/profiles/{profile_id}", status_code=204)
def delete_profile(profile_id: str, control: Controller = Depends(controller)) -> None:
    control.delete_profile(profile_id)


@router.get("/settings")
def settings(control: Controller = Depends(controller)) -> Settings:
    return control.store.settings()


@router.patch("/settings")
def update_settings(patch: dict[str, Any], control: Controller = Depends(controller)) -> Settings:
    return control.update_settings(patch)


KEEPALIVE_SECONDS = 15.0     # a line now and then, so that a reader that is gone is noticed


def server_sent(feed, parts=lambda state: {"": state}) -> StreamingResponse:
    """`parts` splits the state into kinds of events ("" is the unnamed one); each is sent when it differs from the last."""
    def events():
        seen, sent = -1, {}
        while not feed.closed:
            seen, state = feed.wait(seen, KEEPALIVE_SECONDS)
            news = "" if state is None else "".join(
                f"{f'event: {kind}{chr(10)}' if kind else ''}data: {json.dumps(value, ensure_ascii=False)}\n\n"
                for kind, value in parts(state).items() if value is not None and sent.get(kind) != value)
            if state is not None:
                sent.update(parts(state))
            yield news or ": alive\n\n"

    return StreamingResponse(events(), media_type="text/event-stream")


@router.get("/overlay/stream")
def overlay_stream(request: Request) -> StreamingResponse:
    """What the overlay process draws, as server-sent events."""
    return server_sent(request.app.state.feed)


class HeldStream(StreamingResponse):
    """A stream whose reader being there means something: `gone()` is called once, as soon as it is not."""

    def __init__(self, content, gone: Callable[[], None], media_type: str = "text/event-stream"):
        super().__init__(content, media_type=media_type)
        self.gone = gone

    async def __call__(self, scope, receive, send):
        there = True

        def left() -> None:
            nonlocal there
            if there:
                there = False
                self.gone()

        async def watched():
            message = await receive()
            if message["type"] == "http.disconnect":
                left()      # at once: the stream itself only ends at its next line
            return message

        try:
            await super().__call__(scope, watched, send)
        finally:
            left()


@router.get("/capture")
def capture_stream(control: Controller = Depends(controller)) -> StreamingResponse:
    """While this is read the buttons of the device do nothing but be told here, one server-sent event each."""
    told: queue.Queue = queue.Queue()
    listener = told.put
    if not control.start_capture(listener):
        raise HTTPException(409, "another screen is waiting for a button")
    return told_stream(told, lambda: control.end_capture(listener))


@router.get("/control")
def control_stream(on_screen: bool = False, control: Controller = Depends(controller)) -> StreamingResponse:
    """While this is read the buttons work the reader: the device's own app (not offered to web access)."""
    told: queue.Queue = queue.Queue()
    listener = told.put
    control.start_control(listener, on_screen)
    return told_stream(told, lambda: control.end_control(listener))


def told_stream(told: queue.Queue, end: Callable[[], None]) -> StreamingResponse:
    """What is put into `told` as server-sent events, until None. `end` is called when the reader is gone."""
    def events():
        while True:
            try:
                item = told.get(timeout=KEEPALIVE_SECONDS)
            except queue.Empty:
                yield ": alive\n\n"
                continue
            if item is None:
                return
            yield f"data: {json.dumps(item)}\n\n"

    def gone() -> None:      # applying a profile takes a moment: not on the event loop
        threading.Thread(target=end, name="end of a stream", daemon=True).start()

    return HeldStream(events(), gone)


@router.get("/events")
def state_stream(request: Request, screen: Literal["desktop", "plugin"] | None = None, control: Controller = Depends(controller)) -> StreamingResponse:
    """The state (as /state answers it) now and after every change; as events named "log", the last info line of the log."""
    stream = server_sent(request.app.state.states, lambda state: {"": state.get("state"), "log": state.get("log")})
    if not screen:
        return stream
    if screen == "plugin":
        control.plugin_connected()

        def gone() -> None:      # applying takes a moment: not on the event loop
            threading.Thread(target=control.plugin_disconnected, name="plugin gone", daemon=True).start()

        return HeldStream(stream.body_iterator, gone)
    control.app_opened()
    return HeldStream(stream.body_iterator, control.app_closed)


@router.get("/backdrop")
def backdrop(request: Request) -> FileResponse:
    """The picture of the screen taken when the app was last opened on the device (blurred), for the web screens."""
    if not request.app.state.backdrop.is_file():
        raise HTTPException(404, "no picture yet")
    return FileResponse(request.app.state.backdrop, media_type="image/png", headers={"Cache-Control": "no-cache"})


@router.put("/backdrop", status_code=204)
def keep_backdrop(body: Backdrop, request: Request) -> None:
    file = request.app.state.backdrop
    try:
        data = base64.b64decode(body.image.partition(",")[2], validate=True)
    except ValueError as error:
        raise HTTPException(422, "not base64") from error
    file.parent.mkdir(parents=True, exist_ok=True)
    new = file.with_suffix(".new")
    new.write_bytes(data)
    new.replace(file)      # a reader never gets half of it


@router.get("/panel/picture")
def panel_picture(request: Request) -> FileResponse:
    """The picture of the game that is on the screen, for the page of the built-in panel."""
    picture = game_picture(request.app.state.home(), request.app.state.feed.state.get("game"))
    if picture is None:
        raise HTTPException(404, "no picture of this game")
    return FileResponse(picture, headers={"Cache-Control": "no-cache"})


@router.post("/log", status_code=204)
def add_log(body: Records) -> None:
    """What the screens and the plugin have to say goes into the one log."""
    log = logging.getLogger("app.client")
    now = time.time()
    for record in body.records:
        made = log.makeRecord(log.name, logsetup.LEVELS[record.level], "", 0, "%s", (record.message,), None, extra={"source": body.source})
        if record.time and now - 86400 < record.time < now:
            made.created = record.time
        if log.isEnabledFor(made.levelno):
            log.handle(made)


@router.post("/log/export")
def export_log(request: Request) -> dict[str, str]:
    home, uid = request.app.state.home(), session.desktop_uid()
    try:
        path = logexport.save(logexport.collect(request.app.state.logs, home, uid, mapping=request.app.state.mapping), home, uid)
    except logexport.ExportError as error:
        logging.getLogger("app.export").error("log export failed: %s", error)
        raise HTTPException(500, str(error)) from error
    return {"path": str(path)}
