# SPDX-License-Identifier: GPL-3.0-only
"""The profile data: what older files look like, outputs in lists, analog mappings, layers, kinds of region."""
import json

import pytest
from pydantic import ValidationError

from conftest import add_plugin
from app.schemas import Analog, Layer, Output, Profile, ProfileBody, Region, SliderRegion, StickRegion
from app.services.emitter import Emitter
from app.services.inputplumber import build_profile
from app.services.store import Store
from test_inputplumber import DEVICE, ORIGINAL
from test_touch_wheel import SOUTH, EAST, Sink

A = {"type": "gamepad", "key": "A"}
B = {"type": "gamepad", "key": "B"}

# a profile file as the first version wrote it
LEGACY = {
    "id": "p-old", "name": "옛 프로필",
    "buttons": {"LeftPaddle1": A, "South": {"type": "none", "key": None}},
    "wheel": {"up": B},
    "regions": [{"id": "r1", "x": 0, "y": 0, "w": 0.5, "h": 0.5, "output": A, "label": None}],
    "overlay": {"color": "#5c8df6", "opacity": 0.35, "labels": True},
}


def test_a_profile_file_of_the_first_version_is_read_as_it_was(paths):
    paths.profiles.mkdir(parents=True)
    (paths.profiles / "p-old.json").write_text(json.dumps(LEGACY), encoding="utf-8")
    profile = Store(paths).profile("p-old")
    assert [o.key for o in profile.buttons["LeftPaddle1"]] == ["A"] and profile.buttons["South"][0].type == "none"
    assert profile.wheel["up"][0].key == "B"
    region = profile.regions[0]
    assert region.type == "button" and region.outputs[0].key == "A" and not profile.layers and not profile.analogs
    assert [p.id for p in Store(paths).profiles()] == ["passthrough", "p-old"]


def test_what_is_saved_is_read_back_the_same(paths):
    store = Store(paths)
    body = ProfileBody.model_validate({**{k: v for k, v in LEGACY.items() if k != "id"}, "analogs": {"LeftStick": {"output": "RightStick", "sensitivity": 1.5}},
                                       "layers": [{"id": "l1", "name": "L", "hold": "LeftPaddle2", "buttons": {"South": [A, B]}}],
                                       "regions": [*LEGACY["regions"], {"type": "stick", "id": "s", "x": 0.5, "y": 0.5, "w": 0.2,
                                                                         "h": 0.4, "stick": "LeftStick"}]})
    saved = store.create(body)
    assert store.profile(saved.id).model_dump() == saved.model_dump()


def test_an_input_may_have_several_outputs_but_not_the_same_twice():
    body = ProfileBody.model_validate({"name": "p", "buttons": {"South": [A, B, {"type": "keyboard", "key": "KeyA"}]}})
    assert len(body.buttons["South"]) == 3
    with pytest.raises(ValidationError, match="twice"):
        ProfileBody.model_validate({"name": "p", "buttons": {"South": [A, A]}})
    with pytest.raises(ValidationError):
        ProfileBody.model_validate({"name": "p", "buttons": {"South": []}})
    with pytest.raises(ValidationError, match="none"):
        ProfileBody.model_validate({"name": "p", "wheel": {"up": [A, {"type": "none", "key": None}]}})


def test_all_the_outputs_of_an_input_are_pressed_and_released_together():
    sink = Sink()
    emitter = Emitter(sink, sleep=lambda s: None)
    chosen = [Output(**A), Output(**B)]
    emitter.send(chosen, True)
    emitter.send(chosen[:1], True)           # another input holds A as well
    emitter.send(chosen, False)
    pressed = [(entry[2], entry[3]) for entry in sink.log]
    assert pressed == [(SOUTH, True), (EAST, True), (EAST, False)]      # A stays down until the last holder lets go
    emitter.send(chosen[:1], False)
    assert pressed + [(SOUTH, False)] == [(entry[2], entry[3]) for entry in sink.log]


def test_inputplumber_gets_one_signal_for_an_input_with_several_outputs():
    profile = Profile.model_validate({"id": "p-1", "name": "p", "buttons": {"Keyboard": [{"type": "keyboard", "key": "KeyEsc"}, A],
                                                                          "QuickAccess2": A}})
    built = build_profile(profile, DEVICE, ORIGINAL)
    entry = next(entry for entry in built["mapping"] if entry["name"] == "Keyboard (hix)")
    assert entry["target_events"] == [{"dbus": "hix_many_keyboard"}]      # InputPlumber would send them 80 ms apart
    entry = next(entry for entry in built["mapping"] if entry["name"] == "QuickAccess2 (hix)")
    assert entry["target_events"] == [{"gamepad": {"button": "South"}}]


def test_analog_inputs_go_to_outputs_of_the_same_kind_only():
    body = ProfileBody.model_validate({"name": "p", "analogs": {"LeftStick": {"output": "RightStick"},
                                                                "RightTrigger": {"output": "LeftTrigger", "sensitivity": 2}}})
    assert body.analogs["LeftStick"] == Analog(output="RightStick") and body.analogs["RightTrigger"].sensitivity == 2
    with pytest.raises(ValidationError, match="stick goes to a stick"):
        ProfileBody.model_validate({"name": "p", "analogs": {"LeftStick": {"output": "LeftTrigger"}}})
    with pytest.raises(ValidationError, match="same output"):
        ProfileBody.model_validate({"name": "p", "analogs": {"LeftStick": {"output": "RightStick"}, "RightStick": {"output": "RightStick"}}})
    for sensitivity in (0, 0.05, 5):
        with pytest.raises(ValidationError):
            Analog(output="LeftStick", sensitivity=sensitivity)
    with pytest.raises(ValidationError):
        ProfileBody.model_validate({"name": "p", "analogs": {"Unknown": {"output": "RightStick"}}})


def test_a_layer_changes_mappings_while_its_button_is_held():
    body = ProfileBody.model_validate({"name": "p", "buttons": {"South": [A]}, "layers": [
        {"id": "shift", "name": "쉬프트", "hold": "LeftPaddle1", "buttons": {"South": [B]}, "wheel": {"up": [A]},
         "analogs": {"LeftStick": {"output": "RightStick"}}}]})
    layer = body.layers[0]
    assert isinstance(layer, Layer) and layer.buttons["South"][0].key == "B" and layer.analogs["LeftStick"].output == "RightStick"
    base = {"name": "p", "layers": [{"id": "l1", "name": "a", "hold": "LeftPaddle1"}]}
    with pytest.raises(ValidationError, match="two layers have the same id"):
        ProfileBody.model_validate({**base, "layers": base["layers"] * 2})
    with pytest.raises(ValidationError, match="held by the same button"):
        ProfileBody.model_validate({**base, "layers": [*base["layers"], {"id": "l2", "name": "b", "hold": "LeftPaddle1"}]})
    with pytest.raises(ValidationError, match="holds a layer and is mapped"):
        ProfileBody.model_validate({**base, "buttons": {"LeftPaddle1": [A]}})
    with pytest.raises(ValidationError, match="holds a layer and is mapped"):
        ProfileBody.model_validate({"name": "p", "layers": [
            {"id": "l1", "name": "a", "hold": "LeftPaddle1"}, {"id": "l2", "name": "b", "hold": "LeftPaddle2", "buttons": {"LeftPaddle1": [A]}}]})
    with pytest.raises(ValidationError, match="its own button"):
        Layer(id="l", name="l", hold="South", buttons={"South": [Output(**A)]})
    with pytest.raises(ValidationError):
        ProfileBody.model_validate({"name": "p", "layers": [{"id": f"l{i}", "name": "x", "hold": f"B{i}"} for i in range(9)]})


def test_regions_are_buttons_sticks_or_sliders_and_never_overlap():
    body = ProfileBody.model_validate({"name": "p", "regions": [
        {"id": "b", "x": 0, "y": 0, "w": 0.2, "h": 0.2, "outputs": [A, B]},
        {"id": "s", "type": "stick", "x": 0.2, "y": 0, "w": 0.2, "h": 0.4, "stick": "RightStick", "sensitivity": 2},
        {"id": "t", "type": "slider", "x": 0.4, "y": 0, "w": 0.1, "h": 0.5, "trigger": "LeftTrigger", "orientation": "horizontal"}]})
    assert [type(r) for r in body.regions] == [Region, StickRegion, SliderRegion]
    assert body.regions[0].type == "button" and body.regions[2].orientation == "horizontal"
    with pytest.raises(ValidationError, match="overlap"):
        ProfileBody.model_validate({"name": "p", "regions": [
            {"id": "b", "x": 0, "y": 0, "w": 0.3, "h": 0.2, "outputs": [A]},
            {"id": "s", "type": "stick", "x": 0.2, "y": 0, "w": 0.2, "h": 0.4, "stick": "LeftStick"}]})
    for wrong in ({"type": "stick", "stick": "LeftTrigger"}, {"type": "slider", "trigger": "LeftStick"}, {"type": "trackpad"},
                  {"type": "stick"}, {"type": "stick", "stick": "LeftStick", "outputs": [A]}):
        with pytest.raises(ValidationError):
            ProfileBody.model_validate({"name": "p", "regions": [{"id": "r", "x": 0, "y": 0, "w": 0.2, "h": 0.2, **wrong}]})


def test_an_analog_input_can_be_used_as_buttons_with_or_without_its_analog_value():
    body = ProfileBody.model_validate({"name": "p", "analog_buttons": {
        "LeftStick": {"threshold": 0.3, "outputs": {"up": [A], "left": [A, B]}}, "RightTrigger": {"outputs": {"pull": [B]}}},
        "analogs": {"LeftStick": {"output": "RightStick"}}})
    assert body.analog_buttons["LeftStick"].outputs["left"][1].key == "B" and body.analog_buttons["RightTrigger"].threshold == 0.5
    for wrong in ({"LeftStick": {"outputs": {"pull": [A]}}}, {"LeftTrigger": {"outputs": {"up": [A]}}}, {"LeftStick": {"outputs": {}}},
                  {"LeftStick": {"threshold": 0, "outputs": {"up": [A]}}}, {"LeftStick": {"threshold": 1, "outputs": {"up": [A]}}}):
        with pytest.raises(ValidationError):
            ProfileBody.model_validate({"name": "p", "analog_buttons": wrong})
    layered = ProfileBody.model_validate({"name": "p", "layers": [
        {"id": "l", "name": "l", "hold": "LeftPaddle1", "analog_buttons": {"LeftTrigger": {"outputs": {"pull": [A]}}}}]})
    assert layered.layers[0].analog_buttons["LeftTrigger"].outputs["pull"][0].key == "A"


def test_a_stick_or_trigger_output_can_be_pushed_part_of_the_way():
    from app import outputs
    half = Output(type="gamepad", key="LS_UP", value=0.5)
    assert outputs.press_for("gamepad", "LS_UP", 0.5).axes == ((("Gamepad:Axis:LeftStick", 1), -0.5),)
    assert outputs.press_for("gamepad", "RT", 0.25).axes == ((("Gamepad:Trigger:RightTrigger", None), 0.25),)
    assert outputs.press_for("gamepad", "LS_UP").axes[0][1] == -1.0 and Output(type="gamepad", key="LT", value=1).value is None
    assert half.value == 0.5 and outputs.catalog()      # an output list may hold the same key with another value
    for wrong in ({"type": "gamepad", "key": "A", "value": 0.5}, {"type": "keyboard", "key": "KeyA", "value": 0.5},
                  {"type": "system", "key": "BrightnessUp", "value": 0.5}, {"type": "gamepad", "key": "LT", "value": 0},
                  {"type": "gamepad", "key": "LT", "value": 1.5}):
        with pytest.raises(ValidationError):
            Output(**wrong)


def test_a_part_of_the_way_output_is_released_to_what_the_others_hold():
    sink = Sink()
    emitter = Emitter(sink, sleep=lambda s: None)
    full, half = [Output(type="gamepad", key="LS_RIGHT")], [Output(type="gamepad", key="LS_RIGHT", value=0.5)]
    emitter.send(full, True)
    emitter.send(half, True)
    emitter.send(half, False)
    emitter.send(full, False)
    axis = [entry[3] for entry in sink.log if entry[1] == "axis"]
    assert axis == [1.0, 0.5, 1.0, 0]


def test_inputplumber_leaves_a_part_of_the_way_output_to_the_daemon_with_its_value_in_the_signal():
    from app import outputs
    assert outputs.inputplumber_targets("gamepad", "LS_UP", 0.5) == [{"dbus": "hix_value_ls_up_50"}]
    assert outputs.inputplumber_targets("gamepad", "LS_UP") == [{"gamepad": {"axis": {"name": "LeftStick", "direction": "up"}}}]


def test_the_daemon_pushes_a_body_buttons_stick_part_of_the_way():
    from app.schemas import Settings
    from app.services.inputs import InputEffect
    from test_touch_wheel import FakeGrabber, FakeSource
    sink = Sink()
    effect = InputEffect(DEVICE, lambda pressed, touching: None, sink, FakeGrabber, lambda name, needs=None: FakeSource(name))
    effect.apply(Profile.model_validate({"id": "p-1", "name": "p", "buttons": {"LeftPaddle1": [{"type": "gamepad", "key": "LS_UP", "value": 0.5}]}}),
                 Settings())
    effect.special("hix_value_ls_up_50", True)
    effect.special("hix_value_ls_up_50", False)
    assert [(e[2], e[3]) for e in sink.log if e[1] == "axis"] == [(("Gamepad:Axis:LeftStick", 1), -0.5), (("Gamepad:Axis:LeftStick", 1), 0)]


LAYERED = {"id": "p-1", "name": "p", "buttons": {"South": A, "East": B},
           "layers": [{"id": "shift", "name": "쉬프트", "hold": "LeftPaddle2", "buttons": {"South": B, "North": A}}]}


def test_a_held_layer_is_put_over_the_mappings_of_the_profile_input_by_input():
    profile = Profile.model_validate(LAYERED)
    assert profile.in_effect() is profile and profile.in_effect("other") is profile
    held = profile.in_effect("shift")
    assert {source: chosen[0].key for source, chosen in held.buttons.items()} == {"South": "B", "East": "B", "North": "A"}
    assert profile.buttons["South"][0].key == "A"            # the profile itself is not changed


def test_the_button_that_holds_a_layer_sends_a_signal_and_nothing_else():
    profile = Profile.model_validate({**LAYERED, "buttons": {"South": A}})
    for held in (profile, profile.in_effect("shift")):
        entry = next(e for e in build_profile(held, DEVICE, ORIGINAL)["mapping"] if e["name"] == "LeftPaddle2 holds layer (hix)")
        assert entry["source_event"] == {"gamepad": {"button": "LeftPaddle2"}}
        assert entry["target_events"] == [{"dbus": "hix_layer_shift"}]
    original = [e for e in ORIGINAL["mapping"] if e["source_event"].get("gamepad", {}).get("button") == "LeftPaddle2"]
    built = [e for e in build_profile(profile, DEVICE, ORIGINAL)["mapping"] if e["source_event"].get("gamepad", {}).get("button") == "LeftPaddle2"]
    assert len(built) == 1 and len(original) <= 1


def test_the_layer_in_use_follows_its_button(paths):
    from app.services.controller import Controller
    store = Store(paths)
    profile = store.create(ProfileBody.model_validate({k: v for k, v in LAYERED.items() if k != "id"}))
    seen = []
    class Effect:
        def apply(self, profile, settings): seen.append({s: c[0].key for s, c in profile.buttons.items()})
        def healthy(self): return True
    controller = add_plugin(Controller(store, [Effect()], lambda: True))
    controller.activate(profile.id)
    assert seen[-1] == {"South": "A", "East": "B"}
    assert controller.hold("shift", True) and not controller.hold("shift", True)      # nothing new the second time
    controller.refresh()
    assert seen[-1] == {"South": "B", "East": "B", "North": "A"}
    assert not controller.hold("other", False)                                       # not the layer in use: ignored
    assert controller.hold("shift", False)
    controller.refresh()
    assert seen[-1] == {"South": "A", "East": "B"}


def test_catalog_marks_the_outputs_that_can_have_a_value():
    from app import outputs

    gamepad = {entry["key"]: entry["analog"] for entry in outputs.catalog()["gamepad"]}
    assert gamepad["LS_RIGHT"] and gamepad["RT"] and not gamepad["A"]


def test_a_layer_button_does_not_wait_for_effects_being_applied(tmp_path):
    import threading
    from app.services.controller import Controller
    controller = Controller.__new__(Controller)
    controller.lock, controller.held_lock, controller.held = threading.RLock(), threading.Lock(), None
    with controller.lock:                                   # an apply is under way
        done = []
        press = threading.Thread(target=lambda: done.append(controller.hold("shift", True)))
        press.start()
        press.join(timeout=2)
        assert done == [True]


def test_stopping_closes_an_effect_that_can_close_and_does_not_apply_to_it(paths):
    from app.services.controller import Controller

    done = []

    class Closing:
        def apply(self, profile, settings): done.append("apply")
        def healthy(self): return True
        def close(self): done.append("close")

    Controller(Store(paths), [Closing()], lambda: True).stop()
    assert done == ["close"]


def test_a_stick_that_one_layer_takes_goes_on_as_it_is_everywhere_else():
    profile = Profile.model_validate({"id": "p-1", "name": "p", "layers": [
        {"id": "l", "name": "l", "hold": "LeftPaddle2", "analogs": {"LeftStick": {"output": "RightStick", "sensitivity": 2}}}]})
    plain, held = profile.in_effect(), profile.in_effect("l")
    assert {s: (a.output, a.sensitivity) for s, a in plain.analogs.items()} == {"LeftStick": ("LeftStick", 1), "RightStick": ("RightStick", 1)}
    assert {s: a.output for s, a in held.analogs.items()} == {"LeftStick": "RightStick"}      # the right stick gives way
    assert plain.takes() == held.takes() and not profile.analogs                              # InputPlumber's profile stays
    assert held.states() == plain.states() == (profile, *profile.layers)
