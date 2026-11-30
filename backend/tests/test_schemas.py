# SPDX-License-Identifier: GPL-3.0-only
import pytest
from pydantic import ValidationError

from app import outputs
from app.schemas import Output, Profile, ProfileBody, Region, passthrough
from app.services.emitter import devices_needed


def region(name, x, y=0.0, w=0.5, h=0.5):
    return Region(id=name, x=x, y=y, w=w, h=h, output=Output(type="gamepad", key="A"))


def test_regions_may_touch_but_not_overlap():
    Profile(id="p", name="p", regions=[region("a", 0), region("b", 0.5)])
    with pytest.raises(ValidationError, match="overlap"):
        Profile(id="p", name="p", regions=[region("a", 0), region("b", 0.4)])


def test_region_stays_on_the_screen():
    with pytest.raises(ValidationError):
        region("a", 0.8)


def test_unknown_outputs_are_refused():
    with pytest.raises(ValidationError):
        Output(type="keyboard", key="KeyVolumeUp")
    with pytest.raises(ValidationError):
        Output(type="none", key="A")


def test_every_listed_output_can_be_sent_both_ways():
    for kind, entries in outputs.catalog().items():
        for entry in entries:
            Output(type=kind, key=entry["key"])
            assert outputs.press_for(kind, entry["key"]) is not None
            assert outputs.inputplumber_targets(kind, entry["key"])
    assert outputs.press_for("none", None) is None
    assert outputs.inputplumber_targets("none", None) == []


def test_passthrough_changes_nothing():
    profile = passthrough()
    assert profile.builtin and not (profile.buttons or profile.wheel or profile.regions)


def test_volume_and_brightness_go_out_as_keyboard_keys():
    assert outputs.inputplumber_targets("system", "VolumeUp") == [{"keyboard": "KeyVolumeUp"}]
    assert outputs.press_for("system", "BrightnessDown").keys == (224,)
    chosen = [Output(type="system", key="VolumeDown"), Output(type="gamepad", key="A")]
    assert devices_needed(chosen) == {"keyboard", "gamepad"}


def test_side_buttons_are_the_same_for_body_buttons_and_touch():
    # what InputPlumber sends for its names, as read on the device
    assert outputs.press_for("mouse", "Extra1").keys == (outputs.BTN_EXTRA,)
    assert outputs.press_for("mouse", "Extra2").keys == (outputs.BTN_SIDE,)


def test_what_body_buttons_cannot_send():
    wheel_up = {"type": "mouse", "key": "WheelUp"}
    with pytest.raises(ValidationError):
        ProfileBody.model_validate({"name": "p", "buttons": {"South": wheel_up}})
    assert ProfileBody.model_validate({"name": "p", "wheel": {"up": wheel_up}}).wheel["up"].key == "WheelUp"
    assert [e["key"] for e in outputs.catalog()["mouse"] if e["touch_only"]] == ["WheelUp", "WheelDown"]
    assert outputs.inputplumber_targets("keyboard", "KeyKpDot") == [{"keyboard": "KeyKpdot"}]

