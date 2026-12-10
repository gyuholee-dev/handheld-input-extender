# SPDX-License-Identifier: GPL-3.0-only
import time
from types import SimpleNamespace

import pytest

from app import config, outputs
from app.devicedef import find_device
from app.schemas import Output, Profile, Region, Settings, SliderRegion, StickRegion, passthrough
from app.services.emitter import Emitter
from app.services.haptics import motors
from app.services.inputplumber import PadEvents
from app.services.inputs import InputEffect
from app.services.touch import SlotTracker, TouchEngine, side_of, to_screen
from app.services.virtualdev import VirtualDevices
from app.services.wheel import Wheel

DEVICE = find_device(config.REPOSITORY_ROOT / "devices", "83N0")
A, B = Output(type="gamepad", key="A"), Output(type="gamepad", key="B")
SOUTH, EAST, GUIDE, QUICK = (f"Gamepad:Button:{name}" for name in ("South", "East", "Guide", "QuickAccess"))
LEFT_X = ("Gamepad:Axis:LeftStick", 0)


def region(name, x, w=0.25, output=A):
    return Region(id=name, x=x, y=0, w=w, h=1, output=output)


class Sink:
    def __init__(self):
        self.log = []
        self.devices = {}

    def ensure(self, needed):
        self.devices = {name: None for name in needed}

    def key(self, device, code, down):
        self.log.append((device, "key", code, down))

    def axis(self, device, code, value):
        self.log.append((device, "axis", code, value))

    def wheel(self, steps):
        self.log.append(("mouse", "wheel", steps))

    def relay(self, code, value):
        self.log.append(("keyboard", "relay", code, value))

    def relative(self, code, value):
        self.log.append(("mouse", "rel", code, value))

    def analog(self, capability, value):
        self.log.append(("gamepad", "analog", capability, value))

    def sync(self, device):
        pass


def test_first_region_is_held_until_the_finger_lifts():
    events = []
    engine = TouchEngine([region("a", 0), region("b", 0.5)], lambda r: events.append(("+", r.id)), lambda r: events.append(("-", r.id)))
    engine.down(0, 0.1, 0.5)
    engine.down(1, 0.15, 0.5)    # a second finger on the same region
    engine.down(2, 0.6, 0.5)
    engine.up(0)
    assert events == [("+", "a"), ("+", "b")] and engine.pressed == ["a", "b"]
    engine.up(1)
    engine.up(2)
    assert events[-2:] == [("-", "a"), ("-", "b")] and not engine.touching
    engine.down(0, 0.4, 0.5)     # outside every region
    assert engine.touching and not engine.pressed


def test_slots_rotation_and_sides():
    pressed = []
    engine = TouchEngine([region("a", 0)], lambda r: pressed.append(r.id), lambda r: pressed.append("up"))
    tracker = SlotTracker(engine, 19200, 12000)
    tracker.set_slot(0)
    tracker.tracking(7)
    tracker.x(1000)
    tracker.y(6000)
    tracker.sync()
    tracker.x(19000)             # sliding away keeps the region
    tracker.sync()
    tracker.tracking(-1)
    tracker.sync()
    assert pressed == ["a", "up"]
    assert to_screen(0.25, 0.0, 90) == (1.0, 0.25) and to_screen(0.25, 0.1, 180) == (0.75, 0.9)
    assert [side_of(region("l", 0)), side_of(region("r", 0.5)), side_of(region("m", 0.4))] == ["left", "right", "both"]
    assert motors("high", "left") == (0xFFFF, 0, 60) and motors("low", "both")[2] == 30


def test_shared_keys_stay_down_until_everyone_lets_go():
    sink = Sink()
    emitter = Emitter(sink, sleep=lambda s: None)
    emitter.press("gamepad", "GUIDE")
    emitter.press("gamepad", "GUIDE")
    emitter.release("gamepad", "GUIDE")
    assert sink.log == [("gamepad", "key", GUIDE, True)]
    emitter.release("gamepad", "GUIDE")
    assert sink.log[-1] == ("gamepad", "key", GUIDE, False)
    emitter.press("gamepad", "LS_LEFT")
    emitter.press("gamepad", "LS_RIGHT")
    emitter.release("gamepad", "LS_RIGHT")
    assert sink.log[-1] == ("gamepad", "axis", LEFT_X, -1.0)
    emitter.release_all()
    assert sink.log[-1] == ("gamepad", "axis", LEFT_X, 0)


def test_a_light_tap_still_presses_the_quick_menu_long_enough():
    sink, waits = Sink(), []
    emitter = Emitter(sink, sleep=waits.append)
    emitter.press("gamepad", "QUICK")
    emitter.release("gamepad", "QUICK")    # lifted at once
    emitter.settle()
    assert [(entry[2], entry[3]) for entry in sink.log] == [(QUICK, True), (QUICK, False)]
    assert waits[0] == 0.1


def wait_for(sink, count):
    deadline = time.time() + 2
    while len(sink.log) < count and time.time() < deadline:
        time.sleep(0.01)


def test_timed_outputs_are_held_with_their_input_and_do_not_wait_for_each_other():
    sink = Sink()
    emitter = Emitter(sink, sleep=lambda seconds: None)
    emitter.press("gamepad", "QUICK")
    wait_for(sink, 1)
    emitter.press("gamepad", "SCREENSHOT")          # while the quick menu is still held
    wait_for(sink, 2)
    time.sleep(0.05)
    shot = "Gamepad:Button:Screenshot"
    assert [(entry[2], entry[3]) for entry in sink.log] == [(QUICK, True), (shot, True)]
    emitter.release("gamepad", "SCREENSHOT")
    wait_for(sink, 3)
    assert sink.log[-1][2:] == (shot, False)        # the quick menu stays down
    emitter.release("gamepad", "QUICK")
    emitter.settle()
    assert sink.log[-1][2:] == (QUICK, False)


def test_game_pad_outputs_become_events_of_the_controller():
    sent = []
    devices = VirtualDevices(PadEvents("pad", lambda capability, value: sent.append((capability, value))))
    emitter = Emitter(devices, sleep=lambda s: None)
    devices.ensure({"gamepad"})
    assert not devices.devices             # no virtual game pad is made
    for key in ("L4", "LT", "LS_UP", "LS_LEFT"):
        emitter.press("gamepad", key)
    assert sent == [("Gamepad:Button:LeftPaddle1", True), ("Gamepad:Trigger:LeftTrigger", 1.0),
                    ("Gamepad:Axis:LeftStick", [0.0, -1.0]), ("Gamepad:Axis:LeftStick", [-1.0, -1.0])]
    sent.clear()
    emitter.release_all()
    assert ("Gamepad:Button:LeftPaddle1", False) in sent and ("Gamepad:Trigger:LeftTrigger", 0.0) in sent
    assert sent[-1] == ("Gamepad:Axis:LeftStick", [0.0, 0.0]) and type(sent[-1][1][0]) is float


def test_every_notch_is_sent_and_unmapped_directions_pass():
    sink = Sink()
    wheel = Wheel({"up": [A], "click": [B]}, Emitter(sink, sleep=lambda s: None), up_value=-1, sleep=lambda s: None)
    assert wheel.rotate(-1) and wheel.rotate(-2) and not wheel.rotate(1)
    deadline = time.time() + 2
    while len(sink.log) < 6 and time.time() < deadline:
        time.sleep(0.01)
    assert [entry[3] for entry in sink.log] == [True, False] * 3
    assert wheel.click(True)
    wheel.close()                          # a held click is let go
    assert sink.log[-1] == ("gamepad", "key", EAST, False)


class FakeSource:
    def __init__(self, name):
        self.name = name

    def absinfo(self, code):
        return SimpleNamespace(max=19200 if code == 53 else 12000)


class FakeGrabber:
    made: list = []

    def __init__(self, source, handle, lost=lambda: None, grab=True):
        self.source, self.handle, self.alive, self.closed, self.grabbed = source, handle, True, False, grab
        FakeGrabber.made.append(self)

    def set_grab(self, grab):
        self.grabbed = grab

    def close(self):
        self.closed = True


def event(kind, code, value=0):
    return SimpleNamespace(type=kind, code=code, value=value)


def test_devices_are_grabbed_only_when_needed_and_released_on_change():
    FakeGrabber.made = []
    sink, seen = Sink(), []
    haptics = SimpleNamespace(clicks=[], click=lambda s, side: haptics.clicks.append((s, side)))
    effect = InputEffect(DEVICE, lambda pressed, touching: seen.append(pressed), sink, FakeGrabber,
                         lambda name, needs=None: FakeSource(name), haptics)
    effect.apply(passthrough(), Settings())
    assert not FakeGrabber.made and not sink.devices

    effect.apply(Profile(id="p", name="p", regions=[region("a", 0)]), Settings())
    assert [g.source.name for g in FakeGrabber.made] == [DEVICE.touchscreen.name] and set(sink.devices) == {"gamepad"}
    handle = FakeGrabber.made[0].handle
    for item in (event(3, 47, 0), event(3, 57, 1), event(3, 53, 100), event(3, 54, 100), event(0, 0)):
        handle(item)
    assert sink.log[-1] == ("gamepad", "key", SOUTH, True) and seen[-1] == ["a"] and haptics.clicks == [("mid", "left")]

    wheel_profile = Profile(id="w", name="w", wheel={"up": A})
    effect.apply(wheel_profile, Settings())
    assert ("gamepad", "key", SOUTH, False) in sink.log and FakeGrabber.made[0].closed
    assert set(sink.devices) == {"gamepad", "mouse"}
    handle = FakeGrabber.made[1].handle
    handle(event(1, outputs.BTN_LEFT, 1))      # a button remapped to the mouse arrives here and goes on
    handle(event(2, outputs.REL_WHEEL, 1))     # down is not mapped
    assert sink.log[-2:] == [("mouse", "key", outputs.BTN_LEFT, True), ("mouse", "rel", outputs.REL_WHEEL, 1)]
    count = len(FakeGrabber.made)
    effect.apply(wheel_profile, Settings())
    assert len(FakeGrabber.made) == count      # nothing changed
    effect.close()
    assert not sink.devices


def test_a_body_button_signal_scrolls_one_notch_per_press():
    sink = Sink()
    effect = InputEffect(DEVICE, lambda pressed, touching: None, sink, FakeGrabber, lambda name, needs=None: FakeSource(name))
    effect.special("hix_wheel_up", True)           # nothing asks for it: ignored
    assert not sink.log
    effect.apply(Profile(id="b", name="b", buttons={"LeftPaddle1": Output(type="mouse", key="WheelUp")}), Settings())
    assert set(sink.devices) == {"mouse"}
    for pressed in (True, False, True, False):
        effect.special("hix_wheel_up", pressed)
    assert sink.log == [("mouse", "wheel", 1)] * 2
    effect.apply(passthrough(), Settings())
    effect.special("hix_wheel_up", True)
    assert len(sink.log) == 2 and not sink.devices


def test_an_input_with_several_outputs_sends_them_all_at_once_and_lets_go_in_reverse():
    sink = Sink()
    effect = InputEffect(DEVICE, lambda pressed, touching: None, sink, FakeGrabber, lambda name, needs=None: FakeSource(name))
    chosen = [Output(type="keyboard", key="KeyEsc"), Output(type="mouse", key="Extra1"), A]
    effect.apply(Profile(id="m", name="m", buttons={"LeftPaddle1": chosen}), Settings())
    assert set(sink.devices) == {"keyboard", "mouse", "gamepad"}
    for pressed in (True, False, True, False):         # taps close together: every press has its release
        effect.special("hix_many_leftpaddle1", pressed)
    down = [entry[-1] for entry in sink.log if entry[1] == "key"]
    assert down == [True] * 3 + [False] * 3 + [True] * 3 + [False] * 3
    assert [entry[0] for entry in sink.log if entry[1] == "key"][:6] == ["keyboard", "mouse", "gamepad", "gamepad", "mouse", "keyboard"]


def test_the_signal_of_a_layer_button_is_passed_on_with_the_layer_and_whether_it_is_held():
    effect = InputEffect(DEVICE, lambda pressed, touching: None, Sink(), FakeGrabber, lambda name, needs=None: FakeSource(name))
    heard = []
    effect.on_layer = lambda layer, pressed: heard.append((layer, pressed))
    effect.special("hix_layer_shift", True)
    effect.special("hix_layer_shift", False)
    assert heard == [("shift", True), ("shift", False)]


def test_buttons_inputplumber_does_not_handle_are_read_by_the_daemon():
    FakeGrabber.made = []
    sink = Sink()
    effect = InputEffect(DEVICE, lambda pressed, touching: None, sink, FakeGrabber, lambda name, needs=None: FakeSource(name))
    effect.apply(Profile(id="v", name="v", buttons={"South": B}), Settings())
    assert not FakeGrabber.made                         # a body button of InputPlumber: nothing to grab
    effect.apply(Profile(id="v", name="v", buttons={"VolumeUp": A}), Settings())
    assert [g.source.name for g in FakeGrabber.made] == ["AT Translated Set 2 keyboard"]
    assert set(sink.devices) == {"gamepad", "keyboard"}
    handle = FakeGrabber.made[0].handle
    for value in (1, 2, 2, 0):
        handle(event(1, 115, value))
    handle(event(1, 114, 1))                            # not mapped: passed on as it came
    handle(event(1, 114, 2))
    assert sink.log == [("gamepad", "key", SOUTH, True), ("gamepad", "key", SOUTH, False),
                        ("keyboard", "relay", 114, 1), ("keyboard", "relay", 114, 2)]
    effect.apply(passthrough(), Settings())
    assert FakeGrabber.made[0].closed


def test_brightness_is_guide_and_then_the_stick_held_with_the_input():
    sink, waits = Sink(), []
    emitter = Emitter(sink, sleep=waits.append)
    emitter.press("system", "BrightnessDown")
    emitter.release("system", "BrightnessDown")          # lifted at once: still pushed long enough
    emitter.settle()
    stick = ("Gamepad:Axis:LeftStick", 1)
    assert sink.log == [("gamepad", "key", GUIDE, True), ("gamepad", "axis", stick, 1.0),
                        ("gamepad", "axis", stick, 0), ("gamepad", "key", GUIDE, False)]
    assert waits[:3] == [0.1, 0.1, 0.1]
    sink.log.clear()
    emitter.press("system", "BrightnessUp")
    deadline = time.time() + 2
    while len(sink.log) < 2 and time.time() < deadline:
        time.sleep(0.01)
    assert sink.log == [("gamepad", "key", GUIDE, True), ("gamepad", "axis", stick, -1.0)]   # held
    emitter.release_all()                                # a profile change lets go of it
    assert sink.log[-2:] == [("gamepad", "axis", stick, 0), ("gamepad", "key", GUIDE, False)]


def test_on_screen_keyboard_is_guide_and_then_x():
    sink, waits = Sink(), []
    emitter = Emitter(sink, sleep=waits.append)
    emitter.press("gamepad", "KEYBOARD")
    emitter.release("gamepad", "KEYBOARD")
    emitter.settle()
    north = "Gamepad:Button:North"
    assert [(entry[2], entry[3]) for entry in sink.log] == [(GUIDE, True), (north, True), (north, False), (GUIDE, False)]
    assert waits[:2] == [0.1, 0.1]
    assert outputs.inputplumber_targets("gamepad", "KEYBOARD") == [{"dbus": "hix_keyboard"}]


def test_steam_shortcuts_are_done_by_the_daemon_from_body_buttons_too():
    expected = {"KEYBOARD": "North", "SCREEN_READER": "Select", "MAGNIFIER": "LeftBumper", "TIMELINE_MARKER": "West",
                "RECORD": "South", "CLIP": "DPadUp", "FORCE_QUIT": "East"}
    for key, name in expected.items():
        press = outputs.press_for("gamepad", key)
        assert press.keys == (GUIDE, f"Gamepad:Button:{name}")
        assert press.timed
        signal = outputs.inputplumber_targets("gamepad", key)[0]["dbus"]
        assert outputs.SPECIAL_SIGNALS[signal] == ("gamepad", key)


def test_force_quit_stays_held_with_the_input():
    sink = Sink()
    emitter = Emitter(sink, sleep=lambda seconds: None)
    emitter.press("gamepad", "FORCE_QUIT")
    deadline = time.time() + 2
    while len(sink.log) < 2 and time.time() < deadline:
        time.sleep(0.01)
    time.sleep(0.05)
    assert [(entry[2], entry[3]) for entry in sink.log] == [(GUIDE, True), (EAST, True)]
    emitter.release("gamepad", "FORCE_QUIT")
    emitter.settle()
    assert [(entry[2], entry[3]) for entry in sink.log[2:]] == [(EAST, False), (GUIDE, False)]


def touch(handle, x, y, down=True):
    items = [event(3, 47, 0), event(3, 57, 1 if down else -1)]
    if down:
        items += [event(3, 53, int(x * 19200)), event(3, 54, int(y * 12000))]
    for item in (*items, event(0, 0)):
        handle(item)


def test_touch_switched_off_is_read_along_until_its_button_switches_it_on():
    FakeGrabber.made = []
    sink, views = Sink(), []
    effect = InputEffect(DEVICE, lambda pressed, touching: None, sink, FakeGrabber, lambda name, needs=None: FakeSource(name),
                         SimpleNamespace(click=lambda strength, side: None))
    effect.on_view = lambda off, hidden: views.append((off, hidden))
    effect._ask = effect.run_app                    # no thread in the test
    effect.emitter.on_app = effect._ask
    toggle = region("t", 0, output=Output(type="app", key="TOUCH_TOGGLE"))
    profile = Profile(id="p", name="p", regions=[toggle, region("a", 0.5)])
    effect.apply(profile, Settings())
    first = FakeGrabber.made[-1]
    assert first.grabbed
    touch(first.handle, 0.1, 0.5)
    assert len(FakeGrabber.made) == 1               # nothing happens while the finger is down
    touch(first.handle, 0.1, 0.5, down=False)
    second = FakeGrabber.made[-1]
    assert second is first and not first.grabbed and not first.closed and views[-1] == (True, False)      # read on, not opened again
    sink.log.clear()
    touch(second.handle, 0.6, 0.5)                  # the other region is gone: the screen has the touch to itself
    touch(second.handle, 0.6, 0.5, down=False)
    assert not sink.log
    touch(second.handle, 0.1, 0.5)
    touch(second.handle, 0.1, 0.5, down=False)
    assert FakeGrabber.made[-1].grabbed and views[-1] == (False, False)
    effect.run_app("TOUCH_TOGGLE")
    effect.apply(Profile(id="q", name="q", regions=[region("a", 0)]), Settings())     # another profile: on again
    assert FakeGrabber.made[-1].grabbed and not effect.touch_off


def test_letting_go_of_everything_asks_for_nothing():
    FakeGrabber.made = []
    asked = []
    effect = InputEffect(DEVICE, lambda pressed, touching: None, Sink(), FakeGrabber, lambda name, needs=None: FakeSource(name),
                         SimpleNamespace(click=lambda strength, side: None))
    effect.on_profile = asked.append
    effect.apply(Profile(id="p", name="p", regions=[region("n", 0, output=Output(type="app", key="NEXT_PROFILE"))]), Settings())
    touch(FakeGrabber.made[-1].handle, 0.1, 0.5)
    effect.apply(passthrough(), Settings())          # the profile changes under the finger
    time.sleep(0.05)
    assert not asked


def test_only_the_wanted_device_is_opened(tmp_path):
    from app.services.grabbers import DeviceMissing, find

    def node(number, name, abs_words="0"):
        entry = tmp_path / f"event{number}" / "device"
        (entry / "capabilities").mkdir(parents=True)
        (entry / "name").write_text(name + "\n")
        (entry / "capabilities" / "abs").write_text(abs_words + "\n")

    node(3, "other")
    node(5, "screen")                          # the same name without positions (bit 53)
    node(14, "screen", "260800000000003")
    node(17, "screen", "260800000000003")
    opened = []

    def open_device(path):
        opened.append(path)
        if path.endswith("event14"):
            raise OSError(6, "No such device or address")      # a node without a device behind it
        return path

    assert find("screen", 53, tmp_path, open_device) == "/dev/input/event17"
    assert opened == ["/dev/input/event14", "/dev/input/event17"]
    with pytest.raises(DeviceMissing):
        find("nothing", None, tmp_path, open_device)


def test_a_missing_source_makes_no_virtual_device():
    made = []

    class Recording(Sink):
        def ensure(self, needed):
            made.extend(needed)
            super().ensure(needed)

    def missing(name, needs=None):
        raise OSError("not found")

    effect = InputEffect(DEVICE, lambda pressed, touching: None, Recording(), FakeGrabber, missing,
                         SimpleNamespace(click=lambda strength, side: None))
    with pytest.raises(OSError):
        effect.apply(Profile(id="p", name="p", regions=[region("a", 0, output=Output(type="keyboard", key="KeyA"))]), Settings())
    assert not made


def circle(name="s", sensitivity=1.0, **kw):
    return StickRegion(id=name, type="stick", x=0.1, y=0.1, w=0.2, h=0.4, stick="LeftStick", sensitivity=sensitivity, **kw)


def near(*values):
    return [pytest.approx(value) for value in values]


def test_a_stick_follows_the_finger_that_came_down_on_it_and_goes_back_to_the_middle():
    sent = []
    engine = TouchEngine([circle()], lambda r: None, lambda r: None, lambda r, value: sent.append(value))
    engine.down(0, 0.1, 0.1)                 # the corner of its rectangle is outside the circle
    assert not sent and engine.fingers == {0: None}
    engine.up(0)
    engine.down(1, 0.2, 0.3)                 # the middle
    engine.down(2, 0.25, 0.3)                # a second finger on it: nothing
    assert sent == near((0.0, 0.0)) and engine.pressed == ["s"]
    engine.move(1, 0.9, 0.3)                 # far outside: stops at the rim, in the same direction
    engine.move(2, 0.1, 0.3)                 # the other finger moves: nothing
    assert len(sent) == 2 and sent[-1] == pytest.approx((1.0, 0.0))
    engine.move(1, 0.2, -0.5)                # up is negative
    assert sent[-1] == pytest.approx((0.0, -1.0))
    engine.up(2)
    assert engine.pressed == ["s"]
    engine.up(1)
    assert sent[-1] == (0.0, 0.0) and not engine.pressed and not engine.values
    engine.down(2, 0.11, 0.3)                # now the other finger may take it
    assert sent[-1] == pytest.approx((-0.9, 0.0))


def test_sensitivity_scales_a_stick_and_stops_at_the_rim():
    sent = []
    engine = TouchEngine([circle(sensitivity=2.0)], lambda r: None, lambda r: None, lambda r, value: sent.append(value))
    engine.down(0, 0.225, 0.3)               # a quarter of the radius to the right
    assert sent[-1] == pytest.approx((0.5, 0.0))
    engine.move(0, 0.28, 0.3)                # more than half: the rim
    assert sent[-1] == pytest.approx((1.0, 0.0))


def test_a_slider_is_where_the_finger_is_along_its_length():
    sent = []
    vertical = SliderRegion(id="v", type="slider", x=0.5, y=0.2, w=0.1, h=0.5, trigger="RightTrigger")
    flat = SliderRegion(id="f", type="slider", x=0.1, y=0.8, w=0.4, h=0.1, trigger="LeftTrigger", orientation="horizontal")
    engine = TouchEngine([vertical, flat], lambda r: None, lambda r: None, lambda r, value: sent.append((r.id, value)))
    engine.down(0, 0.55, 0.699)              # the bottom
    engine.move(0, 0.55, 0.45)               # the middle
    engine.move(0, 0.9, 0.0)                 # past the top, to the side: full
    engine.down(1, 0.3, 0.85)
    engine.up(0)
    engine.up(1)
    assert [i for i, _ in sent] == ["v", "v", "v", "f", "v", "f"]
    assert [v for _, v in sent] == pytest.approx([0.0, 0.5, 1.0, 0.5, 0.0, 0.0], abs=0.01)


def test_the_screen_sends_sticks_and_sliders_to_the_game_pad_and_lets_go_when_the_profile_changes():
    FakeGrabber.made = []
    sink = Sink()
    effect = InputEffect(DEVICE, lambda pressed, touching: None, sink, FakeGrabber, lambda name, needs=None: FakeSource(name),
                         SimpleNamespace(click=lambda strength, side: None))
    values = []
    effect.on_values = values.append
    effect.apply(Profile(id="p", name="p", regions=[circle()]), Settings())
    assert "gamepad" in sink.devices
    handle = FakeGrabber.made[-1].handle
    touch(handle, 0.2, 0.3)
    assert values[-1] == {"s": (0.0, 0.0)}
    effect.apply(passthrough(), Settings())
    assert values[-1] == {} and not sink.devices


def test_the_touchscreen_is_grabbed_without_regions_while_the_built_in_panel_is_the_app_s():
    possible = [False]
    sink = Sink()
    FakeGrabber.made = []
    effect = InputEffect(DEVICE, lambda pressed, touching: None, sink, FakeGrabber, lambda name, needs=None: FakeSource(name))
    effect.panel_possible = lambda: possible[0]
    on, off = Settings(touch_panel={"enabled": True}), Settings()
    effect.apply(passthrough(), on)
    assert FakeGrabber.made == [] and effect.healthy()                  # no monitor with the game: the touchscreen is Steam's
    possible[0] = True                                                  # a monitor shows the game
    assert not effect.healthy()
    effect.apply(passthrough(), on)
    assert len(FakeGrabber.made) == 1 and FakeGrabber.made[0].grabbed and effect.healthy()
    effect.apply(passthrough(), off)                                    # the switch is turned off
    assert FakeGrabber.made[0].closed and effect.healthy()
    possible[0] = False
    effect.apply(passthrough(), on)
    assert effect.healthy() and len(FakeGrabber.made) == 1 and FakeGrabber.made[0].closed


def test_a_change_of_one_source_leaves_the_others_and_what_they_hold():
    FakeGrabber.made = []
    sink = Sink()
    effect = InputEffect(DEVICE, lambda pressed, touching: None, sink, FakeGrabber, lambda name, needs=None: FakeSource(name))
    region = {"id": "a", "x": 0, "y": 0, "w": 1, "h": 1, "outputs": [{"type": "gamepad", "key": "A"}]}
    wheel = lambda key: {"up": [{"type": "gamepad", "key": key}]}
    held = {"VolumeUp": [{"type": "keyboard", "key": "KeyA"}]}
    effect.apply(Profile(id="p", name="p", regions=[region], buttons=held, wheel=wheel("A")), Settings())
    first = {g.source.name: g for g in FakeGrabber.made}
    effect.apply(Profile(id="p", name="p", regions=[region], buttons=held, wheel=wheel("B")), Settings())
    assert len(FakeGrabber.made) == len(first) and not any(g.closed for g in first.values())      # nothing is opened again
    handle = first[DEVICE.wheel.source_device].handle
    effect.apply(Profile(id="p", name="p", regions=[region], buttons=held), Settings())           # the wheel is not wanted now
    assert [name for name, g in first.items() if g.closed] == [DEVICE.wheel.source_device]
    effect.close()


def test_a_held_special_operation_is_let_go_as_it_was_pressed():
    sink = Sink()
    effect = InputEffect(DEVICE, lambda pressed, touching: None, sink, FakeGrabber, lambda name, needs=None: FakeSource(name))
    many = lambda *keys: {"LeftPaddle1": [{"type": "gamepad", "key": key} for key in keys]}
    effect.apply(Profile(id="p", name="p", buttons=many("A", "B")), Settings())
    effect.special("hix_many_leftpaddle1", True)
    pressed = [entry for entry in sink.log if entry[1] == "key" and entry[3]]
    effect.apply(Profile(id="p", name="p", buttons=many("X", "Y")), Settings())      # its mapping changed while held
    released = [entry for entry in sink.log if entry[1] == "key" and not entry[3]]
    assert sorted(e[2] for e in released) == sorted(e[2] for e in pressed) and len(pressed) == 2
    effect.special("hix_many_leftpaddle1", False)                                     # nothing of the new one was pressed
    assert len([e for e in sink.log if e[1] == "key"]) == 4
    effect.close()


def test_a_replaced_key_mapping_lets_go_of_the_old_output_and_sends_the_new_one():
    FakeGrabber.made = []
    sink = Sink()
    effect = InputEffect(DEVICE, lambda pressed, touching: None, sink, FakeGrabber, lambda name, needs=None: FakeSource(name))
    mapped = lambda key: Profile(id="p", name="p", buttons={"VolumeUp": [{"type": "keyboard", "key": key}]})
    effect.apply(mapped("KeyA"), Settings())
    handle = FakeGrabber.made[0].handle
    handle(event(outputs.EV_KEY, 115, 1))
    effect.apply(mapped("KeyB"), Settings())                       # while the button is held
    assert [entry[3] for entry in sink.log if entry[1] == "key"] == [True, False]
    handle(event(outputs.EV_KEY, 115, 0))                          # its release belongs to nothing now
    handle(event(outputs.EV_KEY, 115, 1))
    handle(event(outputs.EV_KEY, 115, 0))
    keys = [(entry[2], entry[3]) for entry in sink.log if entry[1] == "key"]
    assert len(FakeGrabber.made) == 1 and [down for _, down in keys] == [True, False, True, False] and keys[0][0] != keys[2][0]
    effect.close()


def test_what_any_layer_reads_is_read_all_the_time_and_passed_on_where_nothing_is_mapped():
    FakeGrabber.made = []
    sink = Sink()
    effect = InputEffect(DEVICE, lambda pressed, touching: None, sink, FakeGrabber, lambda name, needs=None: FakeSource(name))
    key = [{"type": "keyboard", "key": "KeyA"}]
    profile = Profile.model_validate({"id": "p", "name": "p", "layers": [
        {"id": "l", "name": "l", "hold": "LeftPaddle2", "wheel": {"up": key}, "buttons": {"VolumeUp": key}}]})
    effect.apply(profile.in_effect(), Settings())
    handles = {g.source.name: g.handle for g in FakeGrabber.made}
    volume = next(handle for name, handle in handles.items() if name != DEVICE.wheel.source_device)

    def press():
        sink.log.clear()
        volume(event(outputs.EV_KEY, 115, 1))
        volume(event(outputs.EV_KEY, 115, 0))
        return [(entry[1], entry[2]) for entry in sink.log if entry[1] in ("key", "relay")]

    assert len(handles) == 2 and set(press()) == {("relay", 115)}          # passed on as it is
    effect.apply(profile.in_effect("l"), Settings())
    assert press() and {kind for kind, _ in press()} == {"key"}
    effect.apply(profile.in_effect(), Settings())
    assert set(press()) == {("relay", 115)}
    assert len(FakeGrabber.made) == 2 and not any(g.closed for g in FakeGrabber.made)
    effect.close()


def test_a_page_region_passes_its_fingers_on_and_sends_nothing_to_the_game():
    from app.schemas import Profile
    from app.services.touch import TouchEngine

    page = Profile.model_validate({"id": "p", "name": "p", "regions": [{"id": "a", "type": "page", "x": 0, "y": 0, "w": 0.5, "h": 1}]}).regions[0]
    told, pressed = [], []
    engine = TouchEngine([page], pressed.append, pressed.append, lambda r, v: pressed.append(v), told.append)
    engine.down(0, 0.1, 0.2)
    engine.down(1, 0.3, 0.4)
    engine.move(0, 0.9, 0.2)      # it stays the page's, also outside the region
    assert engine.pressed == ["a"]
    engine.up(0)
    engine.up_all()
    assert told == [[(0, 0.1, 0.2)], [(0, 0.1, 0.2), (1, 0.3, 0.4)], [(0, 0.9, 0.2), (1, 0.3, 0.4)], [(1, 0.3, 0.4)], []]
    assert not pressed and not engine.pressed and not engine.values
