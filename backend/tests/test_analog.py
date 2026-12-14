# SPDX-License-Identifier: GPL-3.0-only
"""Sticks and triggers done by the daemon: reading the report, sensitivity, buttons, and what InputPlumber is told to drop."""
import pytest

from app import config
from app.devicedef import AnalogReport, find_device
from app.schemas import Output, Profile, Settings
from app.services import analog
from app.services.grabbers import DeviceMissing
from app.services.inputplumber import build_profile, taken_over, uses_profile
from app.services.inputs import InputEffect
from test_inputplumber import ORIGINAL
from test_touch_wheel import FakeGrabber, FakeSource, Sink as BaseSink

DEVICE = find_device(config.REPOSITORY_ROOT / "devices", "83N0")
SPEC = DEVICE.analog
A = {"type": "gamepad", "key": "A"}
B = {"type": "gamepad", "key": "B"}


def report(lx=128, ly=128, rx=128, ry=128, lt=0, rt=0):
    data = bytearray(64)
    for offset, value in zip((14, 15, 16, 17, 22, 23), (lx, ly, rx, ry, lt, rt)):
        data[offset] = value
    return bytes(data)


def profile(**fields):
    return Profile.model_validate({"id": "p-1", "name": "p", **fields})


class Sink(BaseSink):
    def analog(self, capability, value):
        self.log.append(("gamepad", "analog", capability, value))


def test_the_report_is_read_as_the_device_describes_it():
    values = analog.decode(report(lx=255, ly=0, rx=128, ry=64, lt=255, rt=51), SPEC)
    assert values["LeftStick"] == (1.0, -1.0) and values["RightStick"][0] == 0 and values["RightStick"][1] == pytest.approx(-0.5039, abs=1e-3)
    assert values["LeftTrigger"] == 1.0 and values["RightTrigger"] == pytest.approx(0.2)
    assert analog.decode(report(lx=0), SPEC)["LeftStick"][0] == -1.0           # the near end is held at -1
    assert analog.decode(report(), SPEC)["LeftStick"] == (0.0, 0.0)


def test_sensitivity_scales_a_stick_by_its_direction_and_a_trigger_up_to_full():
    assert analog.scale((0.2, -0.1), 2) == (0.4, -0.2)
    x, y = analog.scale((0.9, 0.9), 2)
    assert (x, y) == pytest.approx((0.7071, 0.7071), abs=1e-3)                  # stays on the rim, keeps its direction
    assert analog.scale(0.3, 2) == pytest.approx(0.6) and analog.scale(0.8, 2) == 1.0 and analog.scale(0.5, 0.5) == 0.25


def test_a_button_of_an_analog_input_lets_go_only_when_it_is_clearly_back():
    held = set()
    steps = [((0, -0.4), set()), ((0, -0.6), {"up"}), ((0, -0.45), {"up"}), ((0, -0.35), set()), ((0.6, 0.7), {"right", "down"})]
    for value, expected in steps:
        held = analog.pushed("LeftStick", value, 0.5, held)
        assert held == expected
    assert analog.pushed("RightTrigger", 0.55, 0.5, set()) == {"pull"} and analog.pushed("RightTrigger", 0.45, 0.5, {"pull"}) == {"pull"}
    assert analog.pushed("RightTrigger", 0.35, 0.5, {"pull"}) == set()


def test_the_mapper_sends_changes_only_and_lets_go_when_stopped():
    sent, pressed = [], []
    mapper = analog.AnalogMapper(
        profile(analogs={"LeftStick": {"output": "RightStick", "sensitivity": 2}, "RightTrigger": {"output": "LeftTrigger"}},
                analog_buttons={"LeftTrigger": {"outputs": {"pull": [B]}}}).analogs,
        profile(analog_buttons={"LeftTrigger": {"outputs": {"pull": [B]}}}).analog_buttons,
        lambda capability, value: sent.append((capability, value)), lambda chosen, down: pressed.append((chosen[0].key, down)))
    mapper.feed({"LeftStick": (0.0, 0.0), "RightTrigger": 0.0, "LeftTrigger": 0.0})
    assert sent == [] and pressed == []                                          # nothing moved
    mapper.feed({"LeftStick": (0.1, 0.0), "RightTrigger": 0.5, "LeftTrigger": 0.9})
    mapper.feed({"LeftStick": (0.1, 0.0), "RightTrigger": 0.5, "LeftTrigger": 0.9})
    assert sent == [("Gamepad:Axis:RightStick", (0.2, 0.0)), ("Gamepad:Trigger:LeftTrigger", 0.5)] and pressed == [("B", True)]
    mapper.stop()
    assert sent[2:] == [("Gamepad:Axis:RightStick", (0.0, 0.0)), ("Gamepad:Trigger:LeftTrigger", 0.0)] and pressed[-1] == ("B", False)


def test_each_direction_of_a_stick_can_go_elsewhere_as_far_as_it_is_pushed():
    mapped = profile(analogs={"LeftStick": {"output": "LeftStick",
                                            "directions": {"up": "LeftTrigger", "down": "RightStick:right", "left": "none"}}})
    assert mapped.takes() == {"LeftStick", "LeftTrigger", "RightStick"} and taken_over(mapped, DEVICE) == mapped.takes()
    sources = mapped.analog_sources()                                  # the outputs' own inputs go on beside it
    assert set(sources) == {"LeftStick", "LeftTrigger", "RightStick"}
    rest = {"LeftStick": (0.0, 0.0), "RightStick": (0.0, 0.0), "LeftTrigger": 0.0}
    out = lambda **moved: analog.combine(sources, {**rest, **moved})
    assert out(LeftStick=(0.0, -1.0))["LeftTrigger"] == 1.0 and out(LeftStick=(0.0, -1.0))["LeftStick"] == (0.0, 0.0)
    assert out(LeftStick=(0.0, -0.55))["LeftTrigger"] == pytest.approx(0.5) and out(LeftStick=(0.0, -0.08))["LeftTrigger"] == 0.0
    assert out(LeftStick=(0.0, 0.4))["RightStick"] == (0.4, 0.0)
    assert out(LeftStick=(-0.9, 0.0))["LeftStick"] == (0.0, 0.0)        # nowhere
    assert out(LeftStick=(0.3, 0.0))["LeftStick"] == (0.3, 0.0)         # not set: as it is
    assert out(LeftTrigger=0.7)["LeftTrigger"] == 0.7                   # the trigger itself
    assert out(LeftTrigger=0.7, LeftStick=(0.0, -1.0))["LeftTrigger"] == 1.0
    assert out(RightStick=(0.8, 0.0), LeftStick=(0.0, 0.8))["RightStick"] == (1.0, 0.0)
    sent = []
    mapper = analog.AnalogMapper(sources, {}, lambda capability, value: sent.append((capability, value)), lambda *a: None)
    mapper.feed({**rest, "LeftStick": (0.0, -1.0)})
    mapper.change(profile().analog_sources(), {})
    assert sent == [("Gamepad:Trigger:LeftTrigger", 1.0), ("Gamepad:Trigger:LeftTrigger", 0.0)]
    with pytest.raises(ValueError):
        profile(analogs={"LeftTrigger": {"output": "LeftTrigger", "directions": {"up": "none"}}})


def test_inputplumber_drops_what_the_daemon_sends():
    mapped = profile(analogs={"LeftStick": {"output": "RightStick"}}, analog_buttons={"RightTrigger": {"outputs": {"pull": [A]}}})
    assert taken_over(mapped, DEVICE) == {"LeftStick", "RightStick", "RightTrigger"} and uses_profile(mapped, DEVICE)
    built = build_profile(mapped, DEVICE, ORIGINAL)
    dropped = {entry["name"]: entry for entry in built["mapping"] if entry["name"].endswith("(hix)")}
    assert set(dropped) == {"LeftStick analog (hix)", "RightStick analog (hix)", "RightTrigger analog (hix)", "RightTrigger click (hix)"}
    assert dropped["RightTrigger click (hix)"]["source_event"] == {"gamepad": {"button": "RightTrigger"}}     # the click too
    assert dropped["LeftStick analog (hix)"]["source_event"] == {"gamepad": {"axis": {"name": "LeftStick"}}}
    assert dropped["RightTrigger analog (hix)"]["source_event"] == {"gamepad": {"trigger": {"name": "RightTrigger"}}}
    assert all(entry["target_events"] == [] for entry in dropped.values())
    assert not uses_profile(profile(), DEVICE)


def test_a_device_without_analog_reports_leaves_these_to_inputplumber():
    plain = DEVICE.model_copy(update={"analog": None})
    mapped = profile(analogs={"LeftStick": {"output": "RightStick"}})
    assert taken_over(mapped, plain) == set() and not uses_profile(mapped, plain)


def test_a_trigger_as_a_button_of_the_first_version_is_the_trigger_pulled():
    assert profile(buttons={"LeftTrigger": {"type": "gamepad", "key": "LT"}}).analog_buttons == {}     # as it is: no mapping
    moved = profile(buttons={"LeftTrigger": A, "South": B})
    assert "LeftTrigger" not in moved.buttons and moved.buttons["South"][0].key == "B"
    assert moved.analog_buttons["LeftTrigger"].outputs["pull"][0].key == "A" and moved.analog_buttons["LeftTrigger"].threshold == 0.5
    none = profile(buttons={"RightTrigger": {"type": "none", "key": None}})
    assert none.analog_buttons["RightTrigger"].outputs["pull"][0].type == "none"


def test_the_hidraw_interface_is_found_by_its_ids(tmp_path):
    for name, ids, interface in (("hidraw1", "0003:000017EF:000061EB", 1), ("hidraw4", "0003:000017EF:000061EB", 2)):
        (tmp_path / "usb" / f"i{interface}").mkdir(parents=True)
        (tmp_path / "usb" / f"i{interface}" / "bInterfaceNumber").write_text(f"0{interface}\n")
        (tmp_path / "usb" / f"i{interface}" / "hid").mkdir()
        (tmp_path / "usb" / f"i{interface}" / "hid" / "uevent").write_text(f"DRIVER=hid-generic\nHID_ID={ids}\n")
        (tmp_path / name).mkdir()
        (tmp_path / name / "device").symlink_to(tmp_path / "usb" / f"i{interface}" / "hid")
    with pytest.raises(DeviceMissing):
        analog.find_hidraw(SPEC.model_copy(update={"interface": 3}), tmp_path)
    with pytest.raises(OSError):      # /dev/hidraw4 does not exist on this machine, but it is the one that was found
        analog.find_hidraw(SPEC, tmp_path)


def test_the_effect_reads_the_reports_and_sends_what_the_profile_says():
    FakeGrabber.made = []
    sink = Sink()
    sources = []
    effect = InputEffect(DEVICE, lambda pressed, touching: None, sink, FakeGrabber, lambda name, needs=None: FakeSource(name),
                         hidraw=lambda spec: sources.append(spec) or FakeSource("hidraw"))
    effect.apply(profile(analogs={"LeftStick": {"output": "LeftStick", "sensitivity": 2}},
                         analog_buttons={"RightTrigger": {"threshold": 0.5, "outputs": {"pull": [A]}}}), Settings())
    assert sources == [SPEC] and len(FakeGrabber.made) == 1 and FakeGrabber.made[0].grabbed is False and "gamepad" in sink.devices
    FakeGrabber.made[0].handle(report(lx=160, rt=200))
    assert ("gamepad", "analog", "Gamepad:Axis:LeftStick", pytest.approx((0.5039, 0.0), abs=1e-3)) in sink.log
    assert ("gamepad", "key", "Gamepad:Button:South", True) in sink.log
    FakeGrabber.made[0].handle(report(lx=160, rt=0))
    assert ("gamepad", "key", "Gamepad:Button:South", False) in sink.log
    count = len(FakeGrabber.made)
    effect.apply(profile(analogs={"LeftStick": {"output": "LeftStick", "sensitivity": 2}},
                         analog_buttons={"RightTrigger": {"threshold": 0.5, "outputs": {"pull": [A]}}}), Settings())
    assert len(FakeGrabber.made) == count                                       # nothing changed
    effect.close()
    assert ("gamepad", "analog", "Gamepad:Axis:LeftStick", (0.0, 0.0)) in sink.log        # the stick is let go
    effect.apply(profile(), Settings())
    assert len(sources) == 1                                                    # nothing mapped: the reports are not read


def test_a_report_read_while_the_profile_is_applied_waits_for_nothing_and_presses_nothing_after_the_end():
    import threading

    FakeGrabber.made = []
    sink = Sink()
    effect = InputEffect(DEVICE, lambda pressed, touching: None, sink, FakeGrabber, lambda name, needs=None: FakeSource(name),
                         hidraw=lambda spec: FakeSource("hidraw"))
    effect.apply(profile(analog_buttons={"RightTrigger": {"threshold": 0.5, "outputs": {"pull": [A]}}}), Settings())
    handle = FakeGrabber.made[0].handle
    with effect.lock:                                   # an apply is under way: ending the reader must not wait for it
        reader = threading.Thread(target=handle, args=(report(rt=200),))
        reader.start()
        reader.join(timeout=2)
        assert not reader.is_alive()
    effect.close()
    after = len(sink.log)
    handle(report(rt=0))
    handle(report(rt=200))
    assert len(sink.log) == after


def test_another_mapping_keeps_the_reader_and_goes_straight_to_the_new_values():
    FakeGrabber.made = []
    sink = Sink()
    effect = InputEffect(DEVICE, lambda pressed, touching: None, sink, FakeGrabber, lambda name, needs=None: FakeSource(name),
                         hidraw=lambda spec: FakeSource("hidraw"))

    def mapped(sensitivity, key):
        return profile(analogs={"LeftStick": {"output": "LeftStick", "sensitivity": sensitivity}},
                       analog_buttons={"RightTrigger": {"outputs": {"pull": [key]}},
                                       "LeftTrigger": {"outputs": {"pull": [{"type": "gamepad", "key": "X"}]}}})

    effect.apply(mapped(2, A), Settings())
    FakeGrabber.made[0].handle(report(lx=160, lt=200, rt=200))
    before = len(sink.log)
    effect.apply(mapped(1, B), Settings())                       # a layer: no new report comes in between
    after = sink.log[before:]
    assert len(FakeGrabber.made) == 1 and not FakeGrabber.made[0].closed
    sticks = [entry[3] for entry in after if entry[1] == "analog"]
    assert sticks == [pytest.approx((0.252, 0.0), abs=1e-3)]     # straight to the new value, never the middle
    keys = [(entry[2], entry[3]) for entry in after if entry[1] == "key"]
    assert [down for _, down in keys] == [False, True] and keys[0][0] != keys[1][0]      # only the trigger that changed
    effect.close()
