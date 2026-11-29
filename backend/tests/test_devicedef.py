# SPDX-License-Identifier: GPL-3.0-only
from pathlib import Path

import pytest

from app import config, outputs
from app.devicedef import DeviceError, find_device, load_device

DEVICES = config.REPOSITORY_ROOT / "devices"
FIXTURES = Path(__file__).parent / "fixtures"


def test_legion_go_2_is_found_by_its_dmi_name():
    device = find_device(DEVICES, "83N0")
    assert device.id == "legion-go-2" and device.verified
    assert device.button("QuickAccess").label == "Legion R"
    assert device.wheel and device.haptics and device.touchscreen


def test_template_is_a_valid_shape_but_not_a_definition():
    assert load_device(DEVICES / "template.yaml").id == "my-handheld"
    with pytest.raises(DeviceError):
        find_device(DEVICES, "XXXX")


def test_another_device_needs_only_its_file():
    device = find_device(FIXTURES, "FAKE1")
    assert [button.label for button in device.buttons] == ["Cross", "Back"]
    assert device.wheel is None and device.haptics is None
    assert device.touchscreen.rotation == 90


def test_unknown_machine_and_broken_file_are_refused(tmp_path):
    with pytest.raises(DeviceError):
        find_device(DEVICES, "SOMETHING-ELSE")
    (tmp_path / "broken.yaml").write_text("id: broken\nsurprise: 1\n", encoding="utf-8")
    with pytest.raises(DeviceError, match="broken.yaml"):
        find_device(tmp_path, "83N0")


def test_x_is_inputplumbers_north_and_y_its_west():
    """Seen in Steam's input test on the Legion Go 2; the names suggest the opposite."""
    device = find_device(DEVICES, "83N0")
    assert (device.button("North").label, device.button("West").label) == ("X", "Y")
    assert outputs.inputplumber_targets("gamepad", "X") == [{"gamepad": {"button": "North"}}]
    assert outputs.inputplumber_targets("gamepad", "Y") == [{"gamepad": {"button": "West"}}]
