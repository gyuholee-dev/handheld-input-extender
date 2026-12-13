# SPDX-License-Identifier: GPL-3.0-only
from types import SimpleNamespace

from app import config
from app.devicedef import find_device
from app.schemas import CONTROL_ID, controlling, passthrough
from app.services.controller import Controller
from app.services.inputplumber import control_profile
from app.services.sticks import StickArrows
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


def test_the_left_stick_is_one_direction_at_a_time():
    told = []
    sticks = StickArrows(DEVICE, hidraw=lambda spec: "pad", grabber=lambda device, handle, grab: SimpleNamespace(alive=True, close=lambda: None, handle=handle))
    sticks.told = lambda source, pressed: told.append((source, pressed))
    sticks.apply(controlling(), None)
    report = bytearray(64)
    for x, y in ((128, 128), (210, 150), (185, 128), (128, 128), (128, 20)):
        report[14], report[15] = x, y
        sticks.reader.handle(bytes(report))
    sticks.apply(passthrough(), None)
    assert told == [("DPadRight", True), ("DPadRight", False), ("DPadUp", True), ("DPadUp", False)]


def test_x_let_go_asks_for_steams_keyboard_and_is_not_told_to_the_app():
    told, asked = [], []
    inputs = InputEffect(DEVICE, virtual=SimpleNamespace())
    inputs.on_control = lambda source, pressed: told.append(source)
    inputs.on_keyboard = lambda: asked.append(True)
    inputs.special("hix_control_North", True)
    assert asked == []      # not while the button is down
    inputs.special("hix_control_North", False)
    assert asked == [True] and told == []
