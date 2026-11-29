# SPDX-License-Identifier: GPL-3.0-only
"""Runs the touch and wheel handling on Linux against made-up input devices and reads what comes out of the virtual ones.
The real touchscreen, wheel and motors are not touched, and the outputs are grabbed so that nothing else receives them.

    sudo /opt/handheld-input-extender-dev/venv/bin/python scripts/device-check-inputs.py
"""
from __future__ import annotations

import select
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from evdev import AbsInfo, InputDevice, UInput, ecodes as e, list_devices  # noqa: E402

from app.devicedef import find_device, read_product_name  # noqa: E402
from app.schemas import Output, Profile, Region, Settings, passthrough  # noqa: E402
from app.services import virtualdev  # noqa: E402
from app.services.inputs import InputEffect  # noqa: E402

failures: list[str] = []


def check(name: str, got, expected) -> None:
    ok = got == expected
    print(f"{'ok  ' if ok else 'FAIL'} {name}" + ("" if ok else f": got {got}, expected {expected}"))
    if not ok:
        failures.append(name)


def open_by_name(name: str) -> InputDevice:
    for _ in range(50):
        for path in list_devices():
            device = InputDevice(path)
            if device.name == name:
                return device
        time.sleep(0.1)
    raise SystemExit(f"device did not appear: {name}")


def drain(device: InputDevice, seconds: float = 0.4) -> list[tuple[int, int, int]]:
    found, end = [], time.time() + seconds
    while time.time() < end:
        if select.select([device.fd], [], [], 0.05)[0]:
            found += [(ev.type, ev.code, ev.value) for ev in device.read() if ev.type != e.EV_SYN]
    return found


def main() -> None:
    real = find_device(ROOT / "devices", read_product_name())
    fake = real.model_copy(deep=True)
    fake.touchscreen.name, fake.wheel.source_device, fake.haptics = "HIX Fake Touch", "HIX Fake Wheel", None

    def axis(maximum):
        return AbsInfo(value=0, min=0, max=maximum, fuzz=0, flat=0, resolution=101)

    touch = UInput({e.EV_KEY: [e.BTN_TOUCH], e.EV_ABS: [(e.ABS_MT_SLOT, AbsInfo(0, 0, 9, 0, 0, 0)),
                    (e.ABS_MT_TRACKING_ID, AbsInfo(0, 0, 65535, 0, 0, 0)), (e.ABS_MT_POSITION_X, axis(19200)),
                    (e.ABS_MT_POSITION_Y, axis(12000))]}, name="HIX Fake Touch")
    mouse = UInput({e.EV_KEY: [e.BTN_LEFT, e.BTN_MIDDLE], e.EV_REL: [e.REL_X, e.REL_Y, e.REL_WHEEL]}, name="HIX Fake Wheel")
    time.sleep(0.5)

    def finger(slot, x, y):
        touch.write(e.EV_ABS, e.ABS_MT_SLOT, slot)
        touch.write(e.EV_ABS, e.ABS_MT_TRACKING_ID, 100 + slot)
        touch.write(e.EV_ABS, e.ABS_MT_POSITION_X, int(x * 19200))
        touch.write(e.EV_ABS, e.ABS_MT_POSITION_Y, int(y * 12000))
        touch.syn()

    def lift(slot):
        touch.write(e.EV_ABS, e.ABS_MT_SLOT, slot)
        touch.write(e.EV_ABS, e.ABS_MT_TRACKING_ID, -1)
        touch.syn()

    def region(name, x, kind, key):
        return Region(id=name, x=x, y=0, w=0.25, h=1, output=Output(type=kind, key=key))

    effect = InputEffect(fake)
    profile = Profile(id="check", name="check",
                      regions=[region("a", 0, "gamepad", "A"), region("k", 0.25, "keyboard", "KeyA"),
                               region("p", 0.5, "gamepad", "L4"), region("q", 0.75, "gamepad", "QUICK")],
                      wheel={"up": Output(type="gamepad", key="DPAD_UP"), "click": Output(type="keyboard", key="KeyEsc")})
    try:
        effect.apply(profile, Settings())
        pad, keyboard, out_mouse = (open_by_name(n) for n in (virtualdev.PAD_NAME, virtualdev.KEYBOARD_NAME, virtualdev.MOUSE_NAME))
        for device in (pad, keyboard, out_mouse):
            device.grab()
        check("virtual pad identity", (pad.info.vendor, pad.info.product), (0x045E, 0x0B00))
        check("virtual pad has the back buttons", {548, 549, 550, 551} <= set(pad.capabilities()[e.EV_KEY]), True)

        finger(0, 0.1, 0.5)
        finger(1, 0.35, 0.5)
        check("touch -> pad A", drain(pad), [(e.EV_KEY, e.BTN_A, 1)])
        check("second finger -> keyboard A", drain(keyboard, 0.1), [(e.EV_KEY, e.KEY_A, 1)])
        lift(0)
        lift(1)
        check("lift releases pad A", drain(pad), [(e.EV_KEY, e.BTN_A, 0)])
        check("lift releases keyboard A", drain(keyboard, 0.1), [(e.EV_KEY, e.KEY_A, 0)])
        finger(0, 0.6, 0.5)
        check("L4 region -> BTN_GRIPL", drain(pad), [(e.EV_KEY, 548, 1)])
        lift(0)
        drain(pad)
        finger(0, 0.9, 0.5)
        check("quick menu: Guide then A", drain(pad), [(e.EV_KEY, e.BTN_MODE, 1), (e.EV_KEY, e.BTN_A, 1)])
        lift(0)
        check("quick menu released", drain(pad), [(e.EV_KEY, e.BTN_A, 0), (e.EV_KEY, e.BTN_MODE, 0)])

        up = real.wheel.up_value
        mouse.write(e.EV_REL, e.REL_WHEEL, up)
        mouse.syn()
        mouse.write(e.EV_REL, e.REL_WHEEL, up)
        mouse.syn()
        check("two notches up -> two presses", drain(pad, 0.6),
              [(e.EV_ABS, e.ABS_HAT0Y, -1), (e.EV_ABS, e.ABS_HAT0Y, 0)] * 2)
        mouse.write(e.EV_REL, e.REL_WHEEL, -up)
        mouse.write(e.EV_KEY, e.BTN_LEFT, 1)
        mouse.write(e.EV_REL, e.REL_X, 5)
        mouse.syn()
        check("unmapped events pass through", drain(out_mouse), [(e.EV_REL, e.REL_WHEEL, -up), (e.EV_KEY, e.BTN_LEFT, 1), (e.EV_REL, e.REL_X, 5)])
        mouse.write(e.EV_KEY, e.BTN_MIDDLE, 1)
        mouse.syn()
        check("wheel click -> Esc held", drain(keyboard), [(e.EV_KEY, e.KEY_ESC, 1)])

        finger(0, 0.1, 0.5)
        drain(pad)
        effect.apply(passthrough(), Settings())
        names = [InputDevice(path).name for path in list_devices()]
        check("passthrough removes the virtual devices", [n for n in names if n in (virtualdev.PAD_NAME, virtualdev.KEYBOARD_NAME, virtualdev.MOUSE_NAME)], [])
        probe = open_by_name("HIX Fake Touch")
        probe.grab()          # works only when the daemon let go of it
        probe.ungrab()
        check("passthrough lets go of the touchscreen", True, True)
    finally:
        effect.close()
        touch.close()
        mouse.close()
    print("all passed" if not failures else f"{len(failures)} failed")
    raise SystemExit(1 if failures else 0)


if __name__ == "__main__":
    main()
