# SPDX-License-Identifier: GPL-3.0-only
import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.web import own_host
from conftest import Recorder

WEB = "http://192.168.1.5:9476"
LOCAL = "http://127.0.0.1:9475"


@pytest.fixture
def web(paths, monkeypatch, tmp_path):
    monkeypatch.setenv("HIX_DEVICE_PRODUCT", "83N0")
    folder = tmp_path / "web"
    folder.mkdir()
    (folder / "index.html").write_text("<!doctype html><title>app</title>")
    monkeypatch.setenv("HIX_WEB_DIR", str(folder))
    app = create_app(paths, effects=[Recorder()], game_mode=lambda: True)
    with TestClient(app, base_url=WEB) as client:
        yield client, app


def test_screens_and_profiles_without_a_token(web):
    client, _ = web
    page = client.get("/")
    assert "<title>app</title>" in page.text and "frame-ancestors 'self'" in page.headers["content-security-policy"]
    assert client.get("/api/info").json()["web_address"].endswith(":9476")
    created = client.post("/api/profiles", json={"name": "w"})
    assert created.status_code == 201
    profile = created.json()["id"]
    assert client.put(f"/api/profiles/{profile}", json={"name": "w2"}).status_code == 200
    assert client.patch("/api/settings", json={"default_profile": profile}).status_code == 200
    assert client.delete(f"/api/profiles/{profile}").status_code == 204
    assert client.get("/nothing.js").status_code == 404


def test_the_screens_are_asked_for_anew_each_time(web):
    client, _ = web
    assert client.get("/").headers["cache-control"] == "no-cache"


def test_the_screens_do_what_the_app_does(web):
    client, _ = web
    assert client.get("/api/state").status_code == 200
    assert client.post("/api/state/activate", json={"profile_id": "passthrough"}).status_code == 200


def test_what_is_not_the_screens_stays_on_the_device(web):
    client, _ = web
    assert client.put("/api/state/game", json={}).status_code == 403
    assert client.put("/api/state/steam-ui", json={}).status_code == 403
    assert client.put("/api/state/app-opening", json={}).status_code == 403
    assert client.put("/api/state/plugin-ui", json={"loaded": False}).status_code == 403
    assert client.get("/api/events?screen=plugin").status_code == 403
    assert client.get("/api/events?screen=desktop").status_code == 403
    assert client.get("/api/control").status_code == 403
    assert client.get("/api/capture").status_code == 403
    assert client.get("/api/capture", headers={"Referer": "http://other.example/"}).status_code == 403


def test_the_page_of_the_panel_gets_the_picture_of_the_game(web, tmp_path, monkeypatch):
    client, app = web
    monkeypatch.setattr(app.state, "home", lambda: tmp_path)
    assert client.get("/api/panel/picture").status_code == 404           # no game on the screen
    folder = tmp_path / ".local/share/Steam/appcache/librarycache/123"
    folder.mkdir(parents=True)
    (folder / "library_hero.jpg").write_bytes(b"jpeg")
    app.state.feed.change(game="123")
    picture = client.get("/api/panel/picture")
    assert picture.status_code == 200 and picture.content == b"jpeg"
    app.state.feed.change(game="../etc")                                  # an id that is no number names no file
    assert client.get("/api/panel/picture").status_code == 404


def test_other_sites_cannot_use_it(web):
    client, _ = web
    assert client.post("/api/profiles", json={"name": "x"}, headers={"origin": "http://evil.example"}).status_code == 403
    assert client.post("/api/profiles", content='{"name":"x"}', headers={"content-type": "text/plain"}).status_code == 400
    assert client.get("/api/profiles", headers={"host": "evil.example:9476"}).status_code == 403
    assert client.post("/api/profiles", json={"name": "x"}, headers={"origin": WEB}).status_code == 201


def test_the_local_port_still_wants_the_token(web):
    _, app = web
    local = TestClient(app, base_url=LOCAL)
    assert local.get("/api/profiles").status_code == 401
    assert local.get("/").status_code == 404


def test_own_names():
    assert own_host("192.168.50.210:9476") and own_host("localhost:9476") and own_host("[::1]:9476")
    assert not own_host("attacker.example") and not own_host("")


def test_the_picture_the_app_took_lies_under_the_web_screens(web):
    client, app = web
    assert client.get("/api/backdrop").status_code == 404
    body = {"image": "data:image/png;base64,iVBORw0KGgo="}
    assert client.put("/api/backdrop", json=body).status_code == 403      # only the device's app takes it
    local = {"Authorization": f"Bearer {app.state.token}"}
    device = TestClient(app, base_url=LOCAL)
    assert device.put("/api/backdrop", json=body, headers=local).status_code == 204
    assert client.get("/api/backdrop").content == b"\x89PNG\r\n\x1a\n"
    assert device.put("/api/backdrop", json={"image": "data:text/html;base64,aGk="}, headers=local).status_code == 422
