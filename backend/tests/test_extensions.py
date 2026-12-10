# SPDX-License-Identifier: GPL-3.0-only
"""Extensions, with real programs: the example of the repository and small ones made here."""
from __future__ import annotations

import json
import time
import urllib.request

import pytest

from app import config
from app.services.extensions import ExtensionHost, find
from app.services.touch import TouchEngine

EXAMPLES = config.REPOSITORY_ROOT / "extensions"
SIZE = (1920, 1200)


def until(condition, seconds=5.0):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if condition():
            return True
        time.sleep(0.02)
    return False


def extension(folder, name, script, **manifest):
    (folder / name).mkdir(parents=True)
    (folder / name / "extension.json").write_text(json.dumps(
        {"api": 1, "id": name, "name": name, "version": "1", "apps": ["7"], "command": ["sh", "run.sh"], **manifest}))
    (folder / name / "run.sh").write_text(script)


@pytest.fixture
def hosts():
    made = []

    def make(folder, **options):
        shown = []
        host = ExtensionHost(folder, shown.append, **options)
        made.append(host)
        return host, shown

    yield make
    for host in made:
        host.close()


def test_an_extension_is_found_by_the_app_id_and_a_broken_one_left_out(tmp_path):
    extension(tmp_path, "a-broken", "", api=2)
    extension(tmp_path, "b", "", more="is left alone")
    extension(tmp_path, "c", "")
    assert find(tmp_path, "7")[1].id == "b"
    assert find(tmp_path, "8") is None
    assert find(tmp_path / "nothing", "7") is None


def test_the_example_serves_its_page_while_the_panel_and_the_game_are_there(hosts):
    host, shown = hosts(EXAMPLES)
    host.game("480")
    time.sleep(0.1)
    assert shown == [] and host.process is None      # no panel
    host.panel(SIZE)
    assert until(lambda: shown)
    process, url = host.process, shown[0]
    assert "화면을 두드려" in urllib.request.urlopen(url, timeout=2).read().decode()
    tapped = urllib.request.urlopen(urllib.request.Request(url + "tap", method="POST"), timeout=2)
    assert json.load(tapped) == {"taps": 1, "app": "480"}
    host.game(None)
    assert until(lambda: shown[-1] is None and process.poll() is not None)


def test_a_program_that_ends_by_itself_is_not_started_again(tmp_path, hosts):
    extension(tmp_path, "gone", "echo x >> runs\necho ready http://127.0.0.1:9/\nsleep 0.3\n")
    host, shown = hosts(tmp_path)
    host.panel(SIZE)
    host.game("7")
    assert until(lambda: shown == ["http://127.0.0.1:9/", None])
    host.game("7")
    time.sleep(0.3)
    assert (tmp_path / "gone" / "runs").read_text() == "x\n"


def test_a_program_that_never_says_ready_or_names_another_machine_is_ended(tmp_path, hosts):
    extension(tmp_path, "mute", "echo ready http://example.com/\nexec sleep 30\n")
    host, shown = hosts(tmp_path, ready_seconds=0.3)
    host.panel(SIZE)
    host.game("7")
    assert until(lambda: host.process is not None)
    process = host.process
    assert until(lambda: process.poll() is not None)
    assert [url for url in shown if url] == []


def test_a_program_that_does_not_end_when_asked_is_killed(tmp_path, hosts):
    extension(tmp_path, "stubborn", "trap '' TERM\necho ready http://127.0.0.1:9/\nsleep 30\n")
    host, shown = hosts(tmp_path, stop_seconds=0.3)
    host.panel(SIZE)
    host.game("7")
    assert until(lambda: shown)
    process = host.process
    host.panel(None)
    assert until(lambda: process.poll() is not None)


def test_fingers_outside_the_regions_go_to_a_page_that_is_there():
    seen, there = [], [False]
    engine = TouchEngine([], lambda r: None, lambda r: None, page=seen.append, elsewhere=lambda: there[0])
    engine.down(0, 0.5, 0.5)
    engine.up(0)
    assert seen == []
    there[0] = True
    engine.down(1, 0.25, 0.75)
    assert seen[-1] == [(1, 0.25, 0.75)] and engine.pressed == [] and engine.touching
    engine.move(1, 0.3, 0.75)
    there[0] = False      # the page went while the finger was down: it is let go of all the same
    engine.up(1)
    assert seen[-2:] == [[(1, 0.3, 0.75)], []]
