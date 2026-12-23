# SPDX-License-Identifier: GPL-3.0-only
"""How each source is read (InputEffect, inputs.py): the touchscreen, the sticks and triggers, a keyboard, the wheel. Each
starts its reading and returns (the grabber, what lets go of what it holds, what gives it another mapping)."""
from __future__ import annotations

import logging
import threading

from app import outputs
from app.schemas import Output, Region
from app.services import analog
from app.services.touch import SlotTracker, TouchEngine, side_of
from app.services.virtualdev import REL_HWHEEL
from app.services.wheel import Wheel

log = logging.getLogger("app.services.inputs")

EV_SYN, SYN_REPORT, SYN_DROPPED = 0, 0, 3
ABS_MT_SLOT, ABS_MT_POSITION_X, ABS_MT_POSITION_Y, ABS_MT_TRACKING_ID = 47, 53, 54, 57


class Readers:
    """The part of InputEffect that reads; what it uses (the emitter, the virtual devices, who is told) is InputEffect's."""

    def _grab_touch(self, source, regions: list, grab: bool):
        limits_x, limits_y = source.absinfo(ABS_MT_POSITION_X), source.absinfo(ABS_MT_POSITION_Y)

        def press(region: Region) -> None:
            self.emitter.send(region.outputs, True)
            if self.haptics and self.settings.haptics.enabled:
                self.haptics.click(self.settings.haptics.strength, side_of(region))

        def release(region: Region) -> None:
            self.emitter.send(region.outputs, False)

        def analog_out(region, value) -> None:
            try:
                self.virtual.analog(analog.output_capability(region.stick if region.type == "stick" else region.trigger), value)
            except OSError as error:      # the devices are being made anew
                log.warning("touch %s failed: %s", region.id, error)

        engine = TouchEngine(regions, press, release, analog_out, lambda fingers: self.on_page(fingers),
                             elsewhere=lambda: self.exclusive and self.page_open and not self.touch_off)
        tracker = SlotTracker(engine, limits_x.max, limits_y.max, self.device.touchscreen.rotation)
        dropped = [False]

        lock = threading.RLock()      # between the reading and a change of the regions

        def handle(event) -> None:
            with lock:
                read(event)

        def read(event) -> None:
            if event.type == EV_SYN:
                if event.code == SYN_DROPPED:
                    dropped[0] = True
                    tracker.reset()
                elif event.code == SYN_REPORT:
                    if dropped[0]:
                        dropped[0] = False
                    else:
                        tracker.sync()
                    self.on_touch(engine.pressed, engine.touching)
                    self.on_values(dict(engine.values))
            elif event.type == outputs.EV_ABS and not dropped[0]:
                action = {ABS_MT_SLOT: tracker.set_slot, ABS_MT_TRACKING_ID: tracker.tracking,
                          ABS_MT_POSITION_X: tracker.x, ABS_MT_POSITION_Y: tracker.y}.get(event.code)
                if action:
                    action(event.value)

        def lost() -> None:
            engine.up_all()
            self.on_lost()

        def let_go() -> None:
            engine.up_all()
            self.on_touch([], False)
            self.on_values({})

        def change(regions: list, grab: bool) -> None:
            with lock:      # a finger that is down now does nothing more until it comes down again
                let_go()
                engine.regions = regions
            grabber.set_grab(grab)
            log.info("touchscreen %s (%d regions)", "grabbed" if grab else "read along", len(regions))

        grabber = self.grabber(source, handle, lost, grab=grab)
        log.info("touchscreen %s (%d regions)", "grabbed" if grab else "read along", len(regions))
        return grabber, let_go, change

    def _grab_analog(self, source, analogs, converted):
        mapper = analog.AnalogMapper(analogs, converted, self.virtual.analog, self.emitter.send)
        spec = self.device.analog

        def handle(report: bytes) -> None:
            mapper.feed(analog.decode(report, spec))

        def let_go() -> None:
            mapper.stop()
            self.mapper = None

        self.mapper = mapper
        grabber = self.grabber(source, handle, lambda: self.on_lost(), grab=False)
        log.info("analog inputs read (%d mapped, %d as buttons)", len(analogs), len(converted))
        return grabber, let_go, mapper.change

    def _grab_keys(self, source, name: str, mapping: dict[int, list[Output]]):
        virtual, emitter = self.virtual, self.emitter
        held: set[int] = set()
        passed: set[int] = set()      # other keys passed on that are down
        current = dict(mapping)
        lock = threading.RLock()

        def handle(event) -> None:
            with lock:
                read(event)

        def read(event) -> None:
            if event.type == outputs.EV_KEY:
                chosen = current.get(event.code)
                if chosen is None:
                    (passed.add if event.value else passed.discard)(event.code)
                    virtual.relay(event.code, event.value)
                elif event.value == 1:
                    held.add(event.code)
                    emitter.send(chosen, True)
                elif event.value == 0 and event.code in held:     # 2 is the key repeating: the output stays held
                    held.discard(event.code)
                    emitter.send(chosen, False)
            elif event.type == EV_SYN and event.code == SYN_REPORT:
                virtual.sync("keyboard")

        def let_go() -> None:
            for code in held:
                emitter.send(current[code], False)
            for code in passed:
                virtual.relay(code, 0)
            held.clear()
            passed.clear()
            virtual.sync("keyboard")

        def change(name: str, mapping: dict[int, list[Output]]) -> None:
            with lock:
                for code in [code for code in held if mapping.get(code) != current[code]]:
                    emitter.send(current[code], False)
                    held.discard(code)
                for code in [code for code in passed if code in mapping]:
                    virtual.relay(code, 0)
                    passed.discard(code)
                current.clear()
                current.update(mapping)
                virtual.sync("keyboard")

        grabber = self.grabber(source, handle, lambda: self.on_lost())
        log.info("%s grabbed (%d buttons)", name, len(mapping))
        return grabber, let_go, change

    def _grab_wheel(self, source, mapping):
        wheel = Wheel(mapping, self.emitter, self.device.wheel.up_value)
        virtual = self.virtual
        passed: set[int] = set()      # other buttons of the mouse passed on that are down
        lock = threading.RLock()

        def handle(event) -> None:
            with lock:
                read(event)

        def read(event) -> None:
            if event.type == outputs.EV_REL:
                if event.code == outputs.REL_WHEEL:
                    if not wheel.rotate(event.value):
                        virtual.relative(event.code, event.value)
                elif event.code in (outputs.REL_X, outputs.REL_Y, REL_HWHEEL):
                    virtual.relative(event.code, event.value)
            elif event.type == outputs.EV_KEY:
                if event.code == outputs.BTN_MIDDLE and wheel.click(bool(event.value)):
                    return
                if event.value in (0, 1):
                    (passed.add if event.value else passed.discard)(event.code)
                    virtual.key("mouse", event.code, bool(event.value))
            elif event.type == EV_SYN and event.code == SYN_REPORT:
                virtual.sync("mouse")

        def let_go() -> None:
            wheel.close()
            for code in passed:
                virtual.key("mouse", code, False)
            passed.clear()
            virtual.sync("mouse")

        def change(mapping) -> None:
            with lock:
                wheel.change(mapping)
                if "click" in mapping and outputs.BTN_MIDDLE in passed:
                    virtual.key("mouse", outputs.BTN_MIDDLE, False)
                    passed.discard(outputs.BTN_MIDDLE)
                virtual.sync("mouse")

        grabber = self.grabber(source, handle, lambda: self.on_lost())
        log.info("wheel grabbed")
        return grabber, let_go, change
