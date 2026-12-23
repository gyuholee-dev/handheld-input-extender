# SPDX-License-Identifier: GPL-3.0-only
import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from conftest import Recorder, add_plugin


@pytest.fixture
def world(paths, monkeypatch):
    monkeypatch.setenv("HIX_DEVICE_PRODUCT", "83N0")
    effect, mode = Recorder(), {"game": True}
    app = create_app(paths, effects=[effect], game_mode=lambda: mode["game"])
    with TestClient(app) as client:
        add_plugin(app.state.controller)
        client.headers["Authorization"] = f"Bearer {paths.token_file.read_text()}"
        yield client, effect, mode, paths


def new(client, name="p", **body):
    return client.post("/api/profiles", json={"name": name, **body}).json()["id"]


def test_token_is_required_and_private(world):
    client, _, _, paths = world
    assert client.get("/api/state", headers={"Authorization": "Bearer nope"}).status_code == 401
    assert paths.token_file.stat().st_mode & 0o077 == 0


def test_info_names_the_device(world):
    client = world[0]
    info = client.get("/api/info").json()
    assert info["device"]["id"] == "legion-go-2" and info["outputs"]["gamepad"]


def test_profiles_are_stored_and_the_builtin_one_is_fixed(world):
    client = world[0]
    first = new(client, "액션", buttons={"LeftPaddle1": {"type": "gamepad", "key": "A"}})
    assert [p["id"] for p in client.get("/api/profiles").json()] == ["passthrough", first]
    assert client.put("/api/profiles/passthrough", json={"name": "x"}).status_code == 409
    assert client.delete("/api/profiles/passthrough").status_code == 409
    assert client.put("/api/profiles/p-nothing", json={"name": "x"}).status_code == 404
    assert client.post("/api/profiles", json={"name": "x", "buttons": {"A": {"type": "gamepad", "key": "??"}}}).status_code == 422


def test_activation_applies_and_desktop_mode_maps_nothing(world):
    client, effect, mode, _ = world
    profile = new(client)
    client.post("/api/state/activate", json={"profile_id": profile})
    assert effect.applied[-1] == profile
    mode["game"] = False
    client.app.state.controller.refresh()
    assert effect.applied[-1] == "passthrough"
    assert client.get("/api/state").json()["active_profile"] == profile  # remembered
    mode["game"] = True
    client.app.state.controller.refresh()
    assert effect.applied[-1] == "passthrough"      # Steam's screens are new: the plugin has to say it is there
    client.put("/api/state/plugin-ui", json={"loaded": True})
    client.app.state.controller.plugin_connected()
    assert effect.applied[-1] == profile


def test_clients_are_told_about_changes(world):
    client = world[0]
    states = client.app.state.states
    version = states.version
    profile = new(client)
    assert states.wait(version, 1)[1]["state"]["profiles"][-1]["id"] == profile
    version = states.version
    client.put("/api/state/game", json={"app_id": "10", "name": "Game", "running": ["10"]})
    assert states.wait(version, 1)[1]["state"]["game"]["name"] == "Game"
    version = states.version
    client.put("/api/state/game-switch", json={"enabled": True})
    assert states.wait(version, 1)[1]["state"]["locked"]


def test_lost_effect_is_applied_again(world):
    client, effect, _, _ = world
    client.app.state.controller.refresh()
    count = len(effect.applied)
    client.app.state.controller.refresh()
    assert len(effect.applied) == count
    effect.well = False
    client.app.state.controller.refresh()
    assert len(effect.applied) == count + 1


def test_game_switch_locks_and_deleting_cleans_up(world):
    client = world[0]
    profile = new(client)
    assert client.put("/api/state/game-switch", json={"enabled": True}).status_code == 409
    client.put("/api/state/game", json={"app_id": "10", "name": "Game", "running": ["10"]})
    client.post("/api/state/activate", json={"profile_id": profile})
    state = client.put("/api/state/game-switch", json={"enabled": True}).json()
    assert state["locked"] and state["settings"]["game_profiles"] == {"10": profile}
    assert client.post("/api/state/activate", json={"profile_id": "passthrough"}).status_code == 409
    client.patch("/api/settings", json={"default_profile": profile, "overlay": {"mode": "touch"}})
    assert client.get("/api/settings").json()["overlay"] == {"enabled": True, "mode": "touch", "hide_delay_ms": 300}
    assert client.delete(f"/api/profiles/{profile}").status_code == 204
    state = client.get("/api/state").json()
    assert state["settings"]["default_profile"] == "passthrough" and state["settings"]["game_profiles"] == {}
    assert state["active_profile"] == "passthrough"


def test_daemon_restores_nothing_mapped_when_it_stops(paths, monkeypatch):
    monkeypatch.setenv("HIX_DEVICE_PRODUCT", "83N0")
    effect = Recorder()
    with TestClient(create_app(paths, effects=[effect], game_mode=lambda: True)):
        pass
    assert effect.applied[-1] == "passthrough"


def test_the_app_on_screen_maps_nothing_and_is_no_game(world):
    client, effect, _, _ = world
    profile = new(client)
    client.post("/api/state/activate", json={"profile_id": profile})
    client.put("/api/state/game", json={"app_id": "10", "name": "Game", "running": ["10"]})
    assert effect.applied[-1] == profile
    state = client.put("/api/state/game", json={"app_id": "20", "name": "Input Extender", "running": ["10", "20"], "own": True}).json()
    assert effect.applied[-1] == "passthrough"
    assert state["app_on_screen"] is True and state["game"] is None and state["game_switch"] is False
    state = client.put("/api/state/game", json={"app_id": "10", "name": "Game", "running": ["10"]}).json()
    assert effect.applied[-1] == profile and state["app_on_screen"] is False and state["game"]["app_id"] == "10"


def test_the_window_of_the_device_app_shows_in_the_state(world):
    client = world[0]
    control = client.app.state.controller
    assert client.get("/api/state").json()["app_open"] is False
    control.app_opened()
    assert client.get("/api/state").json()["app_open"] is True
    control.app_closed()
    assert client.get("/api/state").json()["app_open"] is False


def test_a_report_of_the_plugin_makes_the_daemon_look_at_the_mode_again(world):
    client = world[0]
    looked = []
    client.app.state.look_again = lambda: looked.append(1)
    assert client.put("/api/state/game", json={"app_id": None, "running": []}).status_code == 200
    assert looked == [1]


def test_a_change_of_a_profile_shows_in_the_state_even_when_its_name_stays(world):
    client = world[0]
    profile = new(client, "same")
    before = client.get("/api/state").json()
    assert client.put(f"/api/profiles/{profile}", json={"name": "same", "buttons": {"LeftPaddle1": {"type": "gamepad", "key": "A"}}}).status_code == 200
    after = client.get("/api/state").json()
    assert after["profiles"] == before["profiles"] and after["revision"] != before["revision"]


def test_while_a_screen_waits_for_a_button_it_alone_is_told(world):
    client, effect, _, _ = world
    control = client.app.state.controller
    profile = new(client)
    client.post("/api/state/activate", json={"profile_id": profile})
    told = []
    listener = told.append
    assert control.start_capture(listener)
    assert effect.applied[-1] == "capture" and told == [{"ready": True}]
    assert not control.start_capture(lambda item: None)      # one screen at a time
    assert client.get("/api/capture").status_code == 409
    control.captured("LeftPaddle1", True)
    control.end_capture(lambda item: None)                   # not the one that waits: nothing happens
    assert effect.applied[-1] == "capture" and told[-1] == {"source": "LeftPaddle1", "pressed": True}
    control.end_capture(listener)
    assert effect.applied[-1] == profile and told[-1] is None
    control.captured("LeftPaddle1", False)
    assert told[-1] is None
