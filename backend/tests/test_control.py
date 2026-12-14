# SPDX-License-Identifier: GPL-3.0-only
from types import SimpleNamespace

from app import config
from app.devicedef import find_device
from app.schemas import CONTROL_ID, controlling, passthrough
from app.services.controller import Controller
from app.services.inputplumber import control_profile
from app.services.sticks import StickPointer
from app.services.inputs import InputEffect
from app.services.store import Store

DEVICE = find_device(config.REPOSITORY_ROOT / "devices", "83N0")


def test_the_steam_buttons_stay_steams():
    built = control_profile(DEVICE, {"mapping": []})
    mapped = {entry["source_event"]["gamepad"].get("button"): entry["target_events"] for entry in built["mapping"]}
    assert mapped["South"] == [{"dbus": "hix_control_South"}]
    assert not {"Guide", "QuickAccess", "VolumeUp", "RightStick", "LeftTrigger", "RightTrigger"} & mapped.keys()
    analog = {name for entry in built["mapping"] for kind, value in entry["source_event"]["gamepad"].items()
              if kind in ("axis", "trigger") for name in [value["name"]]}
    assert analog == {"LeftStick"}


def test_the_app_is_controlled_only_while_it_is_the_one_used(tmp_path):
    game = {"on": False}
    controller = Controller(Store(config.Paths(data=tmp_path, runtime=tmp_path, devices=tmp_path)), [], lambda: game["on"])
    told = []
    controller.start_control(told.append)
    assert controller.effective().id == CONTROL_ID      # outside game mode: as long as it asks
    controller.report_steam_ui(True)                    # Steam's keyboard is up there
    assert controller.effective().id == passthrough().id
    controller.report_steam_ui(False)
    assert controller.effective().id == CONTROL_ID
    game["on"] = True
    controller.refresh()
    assert controller.effective().id != CONTROL_ID      # a game is on screen
    controller.report_game(None, "", [], own=True)
    assert controller.effective().id == CONTROL_ID
    controller.report_steam_ui(True)
    assert controller.effective().id == passthrough().id
    controller.report_steam_ui(False)
    controller.controlled("South", True)
    controller.end_control(told.append)
    assert told == [{"source": "South", "pressed": True}, None] and controller.effective().id == passthrough().id


def test_the_left_stick_moves_the_pointer_while_the_app_is_controlled():
    written, now = [], [0.0]
    mouse = SimpleNamespace(ensure=lambda needed: None, relative=lambda code, value: written.append((code, value)), sync=lambda device: None)
    stick = StickPointer(DEVICE, hidraw=lambda spec: "pad", mouse=mouse, clock=lambda: now[0],
                         grabber=lambda device, handle, grab: SimpleNamespace(alive=True, close=lambda: None, handle=handle))
    stick.apply(controlling(), None)

    def reports(x, y, count):
        report = bytearray(64)
        report[14], report[15] = x, y
        written.clear()
        for _ in range(count):
            now[0] += 0.008
            stick.reader.handle(bytes(report))
        return [sum(value for code, value in written if code == axis) for axis in (0, 1)]

    assert reports(128, 128, 125) == [0, 0]
    right = reports(255, 128, 125)                      # a second at the rim
    assert 1990 <= right[0] <= 2000 and right[1] == 0
    up = reports(128, 1, 125)
    assert up[0] == 0 and -2000 <= up[1] <= -1990
    half = reports(192, 128, 125)
    assert 0 < half[0] < right[0] / 5                   # much slower than the stick near the middle
    assert 0 < reports(160, 128, 125)[0] < 125           # under a count a report: still moves
    stick.apply(passthrough(), None)
    assert stick.reader is None


def test_x_let_go_asks_for_steams_keyboard_and_is_not_told_to_the_app():
    told, asked = [], []
    inputs = InputEffect(DEVICE, virtual=SimpleNamespace())
    inputs.on_control = lambda source, pressed: told.append(source)
    inputs.on_keyboard = lambda: asked.append(True)
    inputs.special("hix_control_North", True)
    assert asked == []      # not while the button is down
    inputs.special("hix_control_North", False)
    assert asked == [True] and told == []
