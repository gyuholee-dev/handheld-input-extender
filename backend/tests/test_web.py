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
    assert "<title>app</title>" in page.text and "frame-ancestors 'none'" in page.headers["content-security-policy"]
    assert client.get("/api/info").json()["web_address"].endswith(":9476")
    created = client.post("/api/profiles", json={"name": "w"})
    assert created.status_code == 201
    profile = created.json()["id"]
    assert client.put(f"/api/profiles/{profile}", json={"name": "w2"}).status_code == 200
    assert client.patch("/api/settings", json={"default_profile": profile}).status_code == 200
    assert client.delete(f"/api/profiles/{profile}").status_code == 204
    assert client.get("/nothing.js").status_code == 404


def test_only_what_the_screens_need(web):
    client, _ = web
    assert client.get("/api/state").status_code == 403
    assert client.post("/api/state/activate", json={"profile_id": "passthrough"}).status_code == 403
    assert client.get("/api/overlay/stream").status_code == 403
    assert client.get("/api/profiles/../state").status_code in (403, 404)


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
