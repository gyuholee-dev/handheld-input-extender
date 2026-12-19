# SPDX-License-Identifier: GPL-3.0-only
import io
import json
import logging
import os
import zipfile

import pytest
from fastapi.testclient import TestClient

from app import logsetup
from app.main import create_app
from app.services import logexport
from conftest import Recorder

LOCAL = "http://127.0.0.1:9475"


@pytest.fixture
def logged(tmp_path):
    """The log as the daemon sets it up; read() writes out what is waiting and gives the file's text."""
    root = logging.getLogger()
    before, level = root.handlers[:], root.level
    logsetup.inputs.last.clear()
    logsetup.last_info.line = None
    stop = logsetup.setup_logging(tmp_path / "logs")

    def read() -> str:
        stop()
        return (tmp_path / "logs" / "app.log").read_text(encoding="utf-8")

    yield read
    stop()
    root.handlers[:], root.level = before, level


def test_one_line_per_record_and_no_secrets(logged):
    logging.getLogger("app.services.runner").info("a\nb Bearer abc-DEF_1 \x1b[2J")
    text = logged()
    assert "INFO    daemon.runner: a\n    b Bearer *** ?[2J\n" in text and "abc-DEF_1" not in text


def test_outputs_are_written_only_with_an_error(logged):
    logsetup.inputs.note(True, "keyboard", "KeyQ")
    logsetup.inputs.note(False, "keyboard", "KeyQ")
    logging.getLogger("app").info("fine")
    logging.getLogger("app").error("broken")
    logging.getLogger("app").error("broken again")
    text = logged()
    assert text.count("outputs before the error") == 1 and "press   keyboard KeyQ" in text
    assert text.index("fine") < text.index("broken") < text.index("press ") < text.index("broken again")


def test_what_a_process_says(logged):
    logsetup.relay(io.StringIO("INFO ready\nERROR it broke\nTraceback line\n"), "overlay").join(timeout=5)
    text = logged()
    assert "INFO    overlay: ready" in text and "ERROR   overlay: it broke" in text and "ERROR   overlay: Traceback line" in text


def test_the_screens_send_records_and_get_the_last_info_line(paths, logged, monkeypatch):
    monkeypatch.setenv("HIX_DEVICE_PRODUCT", "83N0")
    app = create_app(paths, effects=[Recorder()], game_mode=lambda: True)
    with TestClient(app, base_url=LOCAL) as client:
        headers = {"Authorization": f"Bearer {app.state.token}"}
        records = [{"level": "warn", "message": "slow"}, {"level": "info", "message": "web screen opened"}]
        assert client.post("/api/log", json={"source": "web", "records": records}, headers=headers).status_code == 204
        assert client.post("/api/log", json={"source": "daemon", "records": []}, headers=headers).status_code == 422
        for _ in range(100):      # the writing thread passes the line on
            line = app.state.states.state.get("log")
            if line and line["message"] == "web screen opened":
                break
            app.state.states.wait(app.state.states.version, 0.05)
        assert line["source"] == "web" and line["message"] == "web screen opened"
    text = logged()
    assert "WARNING web: slow" in text and "INFO    web: web screen opened" in text


def test_the_events_name_the_line_of_the_log():
    from app.api.routes import server_sent
    from app.services.overlay_feed import Feed

    feed = Feed()
    feed.state = {}
    feed.change(state={"a": 1})
    events = server_sent(feed, lambda s: {"": s.get("state"), "log": s.get("log")}).body_iterator
    import asyncio

    async def read() -> list[str]:
        got = [await anext(events)]
        feed.change(log={"message": "x"})
        got.append(await anext(events))
        feed.close()
        return got

    first, second = asyncio.run(read())
    assert first == f"data: {json.dumps({'a': 1})}\n\n"
    assert second == f"event: log\ndata: {json.dumps({'message': 'x'})}\n\n"      # the state is not sent again


def test_export_takes_only_the_users_own_files(tmp_path):
    logs, home = tmp_path / "logs", tmp_path / "home"
    logs.mkdir()
    (logs / "app.log").write_text("line\n")
    steam = home / ".local/share/Steam/logs"
    steam.mkdir(parents=True)
    (steam / "console_log.txt").write_text("steam\n")
    (steam / "console-linux.txt").symlink_to(logs / "app.log")      # a link is not followed
    uid = os.getuid()
    data = logexport.collect(logs, home, uid, run=lambda arguments, since: arguments[-1], state=lambda: "{}")
    archive = zipfile.ZipFile(io.BytesIO(data))
    assert sorted(archive.namelist()) == ["app/app.log", "state/inputplumber.json", "steam/console_log.txt",
                                          "system/daemon-journal.txt", "system/gamescope.txt", "system/inputplumber.txt"]
    target = home / "Downloads"
    target.mkdir()
    (target / logexport.NAME).symlink_to(logs / "app.log")
    saved = logexport.save(data, home, uid)
    assert not saved.is_symlink() and saved.read_bytes() == data and (logs / "app.log").read_text() == "line\n"
    with pytest.raises(logexport.ExportError):
        logexport.save(data, home, uid + 1) if uid + 1 in _users() else logexport.save(data, home, 0)


def _users() -> set[int]:
    import pwd

    return {user.pw_uid for user in pwd.getpwall()}
