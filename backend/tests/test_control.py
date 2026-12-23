# SPDX-License-Identifier: GPL-3.0-only
from types import SimpleNamespace

from conftest import add_plugin
from app import config, outputs
from app.devicedef import find_device
from app.schemas import CONTROL_ID, Settings, controlling, passthrough
from app.services.controller import Controller
from app.services.inputplumber import control_profile
from app.services.sticks import StickMouse
from app.services.inputs import InputEffect
from app.services.store import Store
from app.services.virtualdev import REL_HWHEEL, REL_HWHEEL_HI_RES, REL_WHEEL_HI_RES

DEVICE = find_device(config.REPOSITORY_ROOT / "devices", "83N0")


def test_the_steam_buttons_stay_steams():
    built = control_profile(DEVICE, {"mapping": []})
    mapped = {entry["source_event"]["gamepad"].get("button"): entry["target_events"] for entry in built["mapping"]}
    assert mapped["South"] == [{"dbus": "hix_control_South"}]
    assert not {"Guide", "QuickAccess", "VolumeUp", "RightStick", "LeftTrigger", "RightTrigger"} & mapped.keys()      # RightStick: its click
    analog = {name for entry in built["mapping"] for kind, value in entry["source_event"]["gamepad"].items()
              if kind in ("axis", "trigger") for name in [value["name"]]}
    assert analog == {"LeftStick", "RightStick"}      # the daemon moves a mouse with them


def test_the_app_is_controlled_only_while_it_is_the_one_used(tmp_path):
    game = {"on": False}
    controller = Controller(Store(config.Paths(data=tmp_path, runtime=tmp_path, devices=tmp_path)), [], lambda: game["on"])
    add_plugin(controller)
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


def test_the_buttons_are_the_apps_from_the_moment_the_plugin_opens_it(tmp_path):
    controller = add_plugin(Controller(Store(config.Paths(data=tmp_path, runtime=tmp_path, devices=tmp_path)), [], lambda: True))
    controller.report_game("1", "Game", ["1"])
    assert controller.effective().id != CONTROL_ID      # a game is on screen
    controller.report_app_opening(True)
    assert controller.effective().id == CONTROL_ID      # the button that opened the app is not the game's
    controller.report_app_opening(False)                # it did not come up
    assert controller.effective().id != CONTROL_ID
    controller.report_app_opening(True)
    controller.start_control(lambda event: None, on_screen=True)
    assert controller.opening is False and controller.effective().id == CONTROL_ID      # it is there: it asks for them itself
    controller.report_steam_ui(True)
    assert controller.effective().id == CONTROL_ID      # over Steam's menu, as before


def test_the_sticks_are_a_mouse_while_the_app_is_controlled():
    written, now = [], [0.0]
    mouse = SimpleNamespace(ensure=lambda needed: None, relative=lambda code, value, device: written.append((code, value)), sync=lambda device: None)
    sticks = StickMouse(DEVICE, hidraw=lambda spec: "pad", mouse=mouse, clock=lambda: now[0],
                        grabber=lambda device, handle, grab: SimpleNamespace(alive=True, close=lambda: None, handle=handle))
    sticks.apply(controlling(), Settings())

    def reports(x, y, count=125, other=(128, 128), codes=(0, 1), swapped=False):
        report = bytearray(64)      # (x, y): the stick that moves the pointer, the right one unless swapped
        at, rest = (14, 16) if swapped else (16, 14)
        report[at], report[at + 1] = x, y
        report[rest], report[rest + 1] = other
        written.clear()
        for _ in range(count):
            now[0] += 0.008
            sticks.reader.handle(bytes(report))
        return [sum(value for code, value in written if code == wanted) for wanted in codes]

    assert reports(128, 128) == [0, 0]
    rim = reports(255, 128)                             # a second at the rim
    assert 1990 <= rim[0] <= 2000 and rim[1] == 0
    up = reports(128, 1)
    assert up[0] == 0 and -2000 <= up[1] <= -1990
    half = reports(192, 128)
    assert 0 < half[0] < rim[0] / 5                     # much slower than the stick near the middle
    assert 0 < reports(160, 128)[0] < 125               # under a count a report: still moves

    wheel = (REL_HWHEEL_HI_RES, REL_WHEEL_HI_RES, REL_HWHEEL, outputs.REL_WHEEL)
    turned = reports(128, 128, other=(128, 1), codes=wheel)
    assert turned[0] == 0 and 1790 <= turned[1] <= 1800 and turned[2:] == [0, turned[1] // 120]      # up: positive
    assert reports(128, 128, other=(128, 255), codes=wheel)[1] <= -1790
    sideways = reports(128, 128, other=(255, 100), codes=wheel)
    assert sideways[0] > 1700 and sideways[1] == 0      # one way at a time

    faster = Settings()
    faster.app_control.pointer_speed, faster.app_control.scroll_speed = 150, 50
    sticks.apply(controlling(), faster)
    assert 2980 <= reports(255, 128)[0] <= 3000
    assert 890 <= reports(128, 128, other=(128, 1), codes=wheel)[1] <= 900
    faster.app_control.swap_sticks = True
    sticks.apply(controlling(), faster)
    assert 2980 <= reports(255, 128, swapped=True)[0] <= 3000
    assert 890 <= reports(128, 128, other=(128, 1), codes=wheel, swapped=True)[1] <= 900
    sticks.apply(passthrough(), faster)
    assert sticks.reader is None


def test_x_let_go_asks_for_steams_keyboard_and_is_not_told_to_the_app():
    told, asked = [], []
    inputs = InputEffect(DEVICE, virtual=SimpleNamespace())
    inputs.on_control = lambda source, pressed: told.append(source)
    inputs.on_keyboard = lambda: asked.append(True)
    inputs.special("hix_control_North", True)
    assert asked == []      # not while the button is down
    inputs.special("hix_control_North", False)
    assert asked == [True] and told == []


def test_without_the_plugin_game_mode_does_nothing(tmp_path):
    game = {"on": True}
    controller = Controller(Store(config.Paths(data=tmp_path, runtime=tmp_path, devices=tmp_path)), [], lambda: game["on"])
    controller.refresh()
    controller.start_control(lambda event: None, on_screen=True)
    assert controller.state()["plugin_missing"] and controller.effective().id == passthrough().id
    controller.plugin_connected()
    assert controller.effective().id == passthrough().id      # its process alone: not yet in Steam
    controller.report_plugin_ui(True)
    assert not controller.state()["plugin_missing"] and controller.effective().id == CONTROL_ID
    controller.plugin_disconnected()
    assert controller.effective().id == passthrough().id
    controller.plugin_connected()
    assert controller.effective().id == passthrough().id      # it has to say again that it is loaded
    controller.report_plugin_ui(True)
    game["on"] = False
    controller.refresh()
    assert not controller.state()["plugin_missing"]      # outside game mode there is no plugin to miss
    game["on"] = True
    controller.refresh()
    assert controller.state()["plugin_missing"]      # Steam's screens are new ones


def test_the_game_is_stopped_from_the_moment_the_app_is_opened(tmp_path):
    controller = add_plugin(Controller(Store(config.Paths(data=tmp_path, runtime=tmp_path, devices=tmp_path)), [], lambda: True))
    held = []

    class Held:
        app_id = None
        def freeze(self, app_id): held.append(app_id)
        def thaw(self): held.append(None)

    controller.freezer = Held()
    controller.update_settings({"freeze_game": True})
    controller.report_game("1", "Game", ["1"])
    held.clear()
    controller.report_app_opening(True)
    assert held[-1] == "1"
    controller.start_control(lambda event: None, on_screen=True)
    assert held[-1] == "1"      # it is there: the game stays stopped
    controller.end_control()
    controller.report_app_opening(True)
    controller.report_app_opening(False)      # it did not come up
    assert held[-1] is None
