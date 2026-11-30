# SPDX-License-Identifier: GPL-3.0-only
import yaml

from app import config
from app.devicedef import find_device
from app.schemas import Output, Profile, passthrough
from app.services.inputplumber import BackendError, InputPlumber, build_profile, device_id

DEVICE = find_device(config.REPOSITORY_ROOT / "devices", "83N0")
ORIGINAL = {"version": 1, "kind": "DeviceProfile", "name": "Default", "mapping": [
    {"name": "Keyboard", "source_event": {"gamepad": {"button": "Keyboard"}}, "target_events": [{"gamepad": {"button": "Guide"}}]},
    {"name": "Dial", "source_event": {"gamepad": {"dial": {"name": "LeftStickDial", "direction": "clockwise"}}}, "target_events": []},
]}
LISTING = """│ Id │ Name               │
├────┼────────────────────┤
│ 0  │ Lenovo Legion Go 2 │"""


def profile(**buttons):
    return Profile(id="p-1", name="p", buttons={source: Output(type=kind, key=key) for source, (kind, key) in buttons.items()})


def test_changed_buttons_replace_the_default_mapping():
    built = build_profile(profile(Keyboard=("keyboard", "KeyEsc"), South=("none", None), Unknown=("gamepad", "A")), DEVICE, ORIGINAL)
    by_name = {entry["name"]: entry for entry in built["mapping"]}
    assert "Keyboard" not in by_name and "Dial" in by_name
    assert by_name["Keyboard (hix)"]["target_events"] == [{"keyboard": "KeyEsc"}]
    assert by_name["South (hix)"]["target_events"] == []
    assert not any("Unknown" in name for name in by_name)


def test_device_is_found_in_the_listing():
    assert device_id(LISTING, "Lenovo Legion Go 2") == "0"
    assert device_id(LISTING, "Other") is None


def test_load_reload_and_reset(tmp_path):
    original = tmp_path / "default.yaml"
    original.write_text(yaml.safe_dump(ORIGINAL))
    calls, loaded = [], {"name": "Default"}

    def run(command):
        if command[1] == "devices":
            return LISTING
        calls.append(command[3:])
        if command[3:5] == ["profile", "load"]:
            loaded["name"] = yaml.safe_load(open(command[5]))["name"]
        if command[3:5] == ["profile", "name"]:
            return f"Current profile name: '{loaded['name']}'"
        return ""

    backend = InputPlumber(DEVICE, tmp_path / "run", original, run)
    backend.apply(profile(South=("gamepad", "B")))
    assert loaded["name"] == "HIX p-1" and backend.healthy()
    backend.heard("restarted", None)      # InputPlumber was restarted
    assert not backend.healthy()
    backend.apply(passthrough())
    assert calls[-1] == ["profile", "load", str(original)] and backend.healthy()


def test_missing_device_is_an_error(tmp_path):
    backend = InputPlumber(DEVICE, tmp_path, run=lambda command: "")
    try:
        backend.reset()
    except BackendError:
        return
    raise AssertionError("expected BackendError")


def test_a_remapped_trigger_loses_its_analog_value():
    built = build_profile(profile(LeftTrigger=("gamepad", "LB"), RightTrigger=("none", None)), DEVICE, ORIGINAL)
    muted = [entry["source_event"]["gamepad"]["trigger"]["name"] for entry in built["mapping"]
             if "trigger" in entry["source_event"].get("gamepad", {})]
    assert muted == ["LeftTrigger", "RightTrigger"]
    assert all(entry["target_events"] == [] for entry in built["mapping"] if entry["name"].endswith("analog (hix)"))


def test_a_trigger_mapped_to_itself_is_left_as_it_is():
    built = build_profile(profile(LeftTrigger=("gamepad", "LT"), RightTrigger=("gamepad", "LT")), DEVICE, ORIGINAL)
    names = [entry["name"] for entry in built["mapping"]]
    assert "LeftTrigger (hix)" not in names and "LeftTrigger analog (hix)" not in names
    assert "RightTrigger (hix)" in names and "RightTrigger analog (hix)" in names


def test_buttons_the_daemon_reads_stay_out_of_the_inputplumber_profile():
    profile = Profile(id="v", name="v", buttons={"VolumeUp": Output(type="gamepad", key="A")})
    assert build_profile(profile, DEVICE, {"mapping": []})["mapping"] == []
