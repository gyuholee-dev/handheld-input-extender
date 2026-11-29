# SPDX-License-Identifier: GPL-3.0-only
import pytest
from pydantic import ValidationError

from app import outputs
from app.schemas import Output, Profile, Region, passthrough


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
