# SPDX-License-Identifier: GPL-3.0-only
"""The profile data: what older files look like, outputs in lists, analog mappings, layers, kinds of region."""
import json

import pytest
from pydantic import ValidationError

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


def test_inputplumber_gets_every_output_of_a_body_button():
    profile = Profile.model_validate({"id": "p-1", "name": "p", "buttons": {"Keyboard": [{"type": "keyboard", "key": "KeyEsc"}, A]}})
    built = build_profile(profile, DEVICE, ORIGINAL)
    entry = next(entry for entry in built["mapping"] if entry["name"] == "Keyboard (hix)")
    assert entry["target_events"] == [{"keyboard": "KeyEsc"}, {"gamepad": {"button": "South"}}]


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
