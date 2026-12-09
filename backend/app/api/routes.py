# SPDX-License-Identifier: GPL-3.0-only
"""The REST API. Every call needs the token of this run (Authorization: Bearer ...)."""
from __future__ import annotations

import hmac
import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, ConfigDict

from app import __version__, config, outputs
from app.info import device_info
from app.schemas import Profile, ProfileBody, Settings
from app.services.controller import Controller
from app.services.picture import game_picture
from app.web import lan_address


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Activate(Strict):
    profile_id: str


class GameSwitch(Strict):
    enabled: bool


class GameReport(Strict):
    app_id: str | None
    name: str = ""
    running: list[str] = []


def authorised(request: Request) -> None:
    if request.scope.get("hix_web"):     # came in through the web port, which allows only a few things (web.py)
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
    control.activate(body.profile_id)
    return control.state()


@router.put("/state/game-switch")
def game_switch(body: GameSwitch, control: Controller = Depends(controller)) -> dict[str, Any]:
    control.set_game_switch(body.enabled)
    return control.state()


@router.put("/state/game")
def game(body: GameReport, request: Request, control: Controller = Depends(controller)) -> dict[str, Any]:
    request.app.state.look_again()      # the report comes from Steam's game mode screens: they are up now
    control.report_game(body.app_id, body.name, body.running)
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


def server_sent(feed, pick=lambda state: state) -> StreamingResponse:
    def events():
        seen = -1
        while not feed.closed:
            seen, state = feed.wait(seen, KEEPALIVE_SECONDS)
            yield f"data: {json.dumps(pick(state), ensure_ascii=False)}\n\n" if state is not None else ": alive\n\n"

    return StreamingResponse(events(), media_type="text/event-stream")


@router.get("/overlay/stream")
def overlay_stream(request: Request) -> StreamingResponse:
    """What the overlay process draws, as server-sent events."""
    return server_sent(request.app.state.feed)


@router.get("/events")
def state_stream(request: Request) -> StreamingResponse:
    """The state (as /state answers it) now and after every change."""
    return server_sent(request.app.state.states, lambda state: state.get("state"))


@router.get("/panel/picture")
def panel_picture(request: Request) -> FileResponse:
    """The picture of the game that is on the screen, for the page of the built-in panel."""
    picture = game_picture(request.app.state.home(), request.app.state.feed.state.get("game"))
    if picture is None:
        raise HTTPException(404, "no picture of this game")
    return FileResponse(picture, headers={"Cache-Control": "no-cache"})
