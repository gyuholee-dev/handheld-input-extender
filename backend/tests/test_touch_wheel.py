# SPDX-License-Identifier: GPL-3.0-only
import time
from types import SimpleNamespace

from app import config, outputs
from app.devicedef import find_device
from app.schemas import Output, Profile, Region, Settings, passthrough
from app.services.emitter import Emitter
from app.services.haptics import motors
from app.services.inputs import InputEffect
from app.services.touch import SlotTracker, TouchEngine, side_of, to_screen
from app.services.wheel import Wheel

DEVICE = find_device(config.REPOSITORY_ROOT / "devices", "83N0")
A, B = Output(type="gamepad", key="A"), Output(type="gamepad", key="B")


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

    def relative(self, code, value):
        self.log.append(("mouse", "rel", code, value))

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
    emitter.press("gamepad", "QUICK")      # Guide + A: Guide is already down
    emitter.release("gamepad", "QUICK")
    assert ("gamepad", "key", outputs.BTN_MODE, False) not in sink.log
    emitter.release("gamepad", "GUIDE")
    assert sink.log[-1] == ("gamepad", "key", outputs.BTN_MODE, False)
    emitter.press("gamepad", "LS_LEFT")
    emitter.press("gamepad", "LS_RIGHT")
    emitter.release("gamepad", "LS_RIGHT")
    assert sink.log[-1] == ("gamepad", "axis", outputs.ABS_X, outputs.STICK_MIN)
    emitter.release_all()
    assert sink.log[-1] == ("gamepad", "axis", outputs.ABS_X, 0)


def test_every_notch_is_sent_and_unmapped_directions_pass():
    sink = Sink()
    wheel = Wheel({"up": A, "click": B}, Emitter(sink, sleep=lambda s: None), up_value=-1, sleep=lambda s: None)
    assert wheel.rotate(-1) and wheel.rotate(-2) and not wheel.rotate(1)
    deadline = time.time() + 2
    while len(sink.log) < 6 and time.time() < deadline:
        time.sleep(0.01)
    assert [entry[3] for entry in sink.log] == [True, False] * 3
    assert wheel.click(True)
    wheel.close()                          # a held click is let go
    assert sink.log[-1] == ("gamepad", "key", outputs.BTN_B, False)


class FakeSource:
    def __init__(self, name):
        self.name = name

    def absinfo(self, code):
        return SimpleNamespace(max=19200 if code == 53 else 12000)


class FakeGrabber:
    made: list = []

    def __init__(self, source, handle, lost=lambda: None):
        self.source, self.handle, self.alive, self.closed = source, handle, True, False
        FakeGrabber.made.append(self)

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
    assert sink.log[-1] == ("gamepad", "key", outputs.BTN_A, True) and seen[-1] == ["a"] and haptics.clicks == [("mid", "left")]

    wheel_profile = Profile(id="w", name="w", wheel={"up": A})
    effect.apply(wheel_profile, Settings())
    assert ("gamepad", "key", outputs.BTN_A, False) in sink.log and FakeGrabber.made[0].closed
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
