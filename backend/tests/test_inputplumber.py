# SPDX-License-Identifier: GPL-3.0-only
import yaml

from app import config
from app.devicedef import find_device
from app.schemas import Output, Profile, capturing, passthrough
from app.services.inputplumber import BackendError, InputPlumber, build_profile, capture_profile, uses_profile

DEVICE = find_device(config.REPOSITORY_ROOT / "devices", "83N0")
ORIGINAL = {"version": 1, "kind": "DeviceProfile", "name": "Default", "mapping": [
    {"name": "Keyboard", "source_event": {"gamepad": {"button": "Keyboard"}}, "target_events": [{"gamepad": {"button": "Guide"}}]},
    {"name": "Dial", "source_event": {"gamepad": {"dial": {"name": "LeftStickDial", "direction": "clockwise"}}}, "target_events": []},
]}


def profile(**buttons):
    return Profile(id="p-1", name="p", buttons={source: Output(type=kind, key=key) for source, (kind, key) in buttons.items()})


def test_changed_buttons_replace_the_default_mapping():
    built = build_profile(profile(Keyboard=("keyboard", "KeyEsc"), South=("none", None), Unknown=("gamepad", "A")), DEVICE, ORIGINAL)
    by_name = {entry["name"]: entry for entry in built["mapping"]}
    assert "Keyboard" not in by_name and "Dial" in by_name
    assert by_name["Keyboard (hix)"]["target_events"] == [{"keyboard": "KeyEsc"}]
    assert by_name["South (hix)"]["target_events"] == []
    assert not any("Unknown" in name for name in by_name)


def test_load_reload_and_reset(tmp_path):
    original = tmp_path / "default.yaml"
    original.write_text(yaml.safe_dump(ORIGINAL))
    loaded = []
    backend = InputPlumber(DEVICE, tmp_path / "run", original, lambda path: loaded.append((path, yaml.safe_load(open(path))["name"])))
    backend.apply(profile(South=("gamepad", "B")))
    assert loaded[-1][1] == "HIX p-1" and backend.healthy()
    backend.heard("restarted", None)      # InputPlumber was restarted
    assert not backend.healthy()
    backend.apply(passthrough())
    assert loaded[-1][0] == str(original) and backend.healthy()


def test_a_failed_load_is_an_error(tmp_path):
    def load(path):
        raise BackendError("no device")

    try:
        InputPlumber(DEVICE, tmp_path, load=load).reset()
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
    assert "RightTrigger (hix)" not in names and "RightTrigger analog (hix)" in names     # now the daemon pulls it


def test_buttons_the_daemon_reads_stay_out_of_the_inputplumber_profile():
    profile = Profile(id="v", name="v", buttons={"VolumeUp": Output(type="gamepad", key="A")})
    assert build_profile(profile, DEVICE, {"mapping": []})["mapping"] == []


def test_a_button_the_daemon_reads_itself_does_not_load_anything_into_inputplumber():
    from app.services.remap import RemapEffect
    from app.schemas import Profile, Settings

    loaded = []

    class Backend:
        device = DEVICE
        def apply(self, profile): loaded.append(profile.id)
        def healthy(self): return True

    mapped = lambda volume, paddle: Profile(id="p", name="p", buttons={
        "VolumeUp": [{"type": "gamepad", "key": volume}], "LeftPaddle1": [{"type": "gamepad", "key": paddle}]})
    effect = RemapEffect(Backend())
    effect.apply(mapped("X", "A"), Settings())
    effect.apply(mapped("Y", "A"), Settings())
    assert loaded == ["p"]
    effect.apply(mapped("Y", "B"), Settings())
    assert loaded == ["p", "p"]


def test_waiting_for_a_button_lets_each_only_tell_that_it_is_pressed():
    built = capture_profile(DEVICE, ORIGINAL)
    by_name = {entry["name"]: entry for entry in built["mapping"]}
    assert "Keyboard" not in by_name and "Dial" in by_name
    assert by_name["LeftPaddle1 capture (hix)"]["target_events"] == [{"dbus": "hix_capture_LeftPaddle1"}]
    signals = [target["dbus"] for entry in built["mapping"] for target in entry["target_events"]]
    assert len(signals) == len(set(signals)) and not any("StickTouch" in signal or "Volume" in signal for signal in signals)
    assert uses_profile(capturing(), DEVICE) and built["name"] == "HIX capture"
