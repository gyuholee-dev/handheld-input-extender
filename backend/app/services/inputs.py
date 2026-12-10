# SPDX-License-Identifier: GPL-3.0-only
"""What the daemon reads itself: touch regions, the wheel and the buttons InputPlumber does not handle. The real devices
are grabbed only when the profile needs them, and what the mappings say goes to the virtual devices and to InputPlumber's
controller. Also does the special operations that body buttons ask for by signal, and the app's own functions.

While touch is switched off the touchscreen is not grabbed, only read along for the regions that switch it on again."""
from __future__ import annotations

import json
import logging
import threading
from typing import Callable

from app import outputs
from app.devicedef import Device
from app.schemas import Output, Profile, Region, Settings
from app.services.emitter import Emitter, devices_needed
from app.services import analog
from app.services.grabbers import Grabber, find
from app.services.haptics import Haptics
from app.services.inputplumber import PadEvents
from app.services.touch import SlotTracker, TouchEngine, side_of
from app.services.virtualdev import REL_HWHEEL, VirtualDevices
from app.services.wheel import Wheel

log = logging.getLogger(__name__)

EV_SYN, SYN_REPORT, SYN_DROPPED = 0, 0, 3
ABS_MT_SLOT, ABS_MT_POSITION_X, ABS_MT_POSITION_Y, ABS_MT_TRACKING_ID = 47, 53, 54, 57
REL_WHEEL_HI_RES = 11


class InputEffect:
    def __init__(self, device: Device, on_touch: Callable[[list[str], bool], None] = lambda pressed, touching: None,
                 virtual: VirtualDevices | None = None, grabber=Grabber, finder=find, haptics: Haptics | None = None,
                 hidraw=analog.find_hidraw):
        self.device = device
        self.on_touch = on_touch
        self.virtual = virtual or VirtualDevices(PadEvents(device.composite))
        self.emitter = Emitter(self.virtual, on_app=self._ask)
        self.grabber, self.finder, self.hidraw = grabber, finder, hidraw
        self.mapper: analog.AnalogMapper | None = None
        self.haptics = haptics or (Haptics(device.haptics.device, device.haptics.left_right) if device.haptics else None)
        self.settings = Settings()
        self.grabbers: list = []
        self.wheel: Wheel | None = None
        self.engine: TouchEngine | None = None
        self.current: str | None = None
        self.specials: dict[str, list[Output]] = {}     # signals of body buttons the profile in use may send -> what they do
        self.on_lost = lambda: None     # a grabbed device went away
        self.on_profile = lambda step: None                 # "next / previous profile"
        self.on_layer = lambda layer, pressed: None         # the button of a layer
        self.on_view = lambda touch_off, hidden: None       # what the overlay may show
        self.on_values = lambda values: None                # what the sticks and sliders of the screen send
        self.panel_possible = lambda: False                 # the built-in screen could be lit beside a monitor that has the game
        self.exclusive = False                              # the touchscreen is the app's alone, with or without regions
        self.lock = threading.RLock()
        self.profile: Profile | None = None
        self.touch_off = False
        self.overlay_hidden = False
        self.closing = False

    # ---- Effect

    def apply(self, profile: Profile, settings: Settings) -> None:
        with self.lock:
            self._apply(profile, settings)

    def _apply(self, profile: Profile, settings: Settings) -> None:
        self.settings = settings
        if self.profile is None or profile.id != self.profile.id:     # another profile starts with everything on
            self.touch_off = self.overlay_hidden = False
            self.on_view(False, False)
        self.profile = profile
        regions = list(profile.regions) if self.device.touchscreen else []
        self.exclusive = bool(self.device.touchscreen) and settings.touch_panel.enabled and self.panel_possible()
        if self.touch_off:
            regions = [r for r in regions if r.type == "button" and any((o.type, o.key) == ("app", "TOUCH_TOGGLE") for o in r.outputs)]
        wheel = profile.wheel if self.device.wheel else {}
        # signal -> the outputs InputPlumber leaves to the daemon: all of an input with several, else those it cannot do
        specials: dict[str, list[Output]] = {}
        keys: dict[str, dict[int, list[Output]]] = {}     # device name -> key code -> outputs
        for source, chosen in profile.buttons.items():
            button = self.device.button(source)
            if button and button.key:
                keys.setdefault(button.key.device, {})[button.key.code] = chosen
            elif len(chosen) > 1:
                specials[outputs.many_signal(source)] = chosen
            elif (signal := outputs.signal_of(chosen[0].type, chosen[0].key, chosen[0].value)):
                specials[signal] = chosen
        analogs = profile.analogs if self.device.analog else {}
        converted = profile.analog_buttons if self.device.analog else {}
        dump = lambda chosen: [o.model_dump() for o in chosen]
        wanted = json.dumps([[r.model_dump() for r in regions], {k: dump(v) for k, v in wheel.items()}, {k: dump(v) for k, v in specials.items()},
                             {name: {code: dump(o) for code, o in mapping.items()} for name, mapping in keys.items()},
                             self.touch_off, self.exclusive, {k: v.model_dump() for k, v in analogs.items()},
                             {k: v.model_dump() for k, v in converted.items()}], sort_keys=True)
        if wanted == self.current and self.healthy():
            return
        self.close()
        chosen = [o for region in regions if region.type == "button" for o in region.outputs] + [o for v in wheel.values() for o in v] \
            + [o for m in keys.values() for v in m.values() for o in v] + [o for c in converted.values() for v in c.outputs.values() for o in v]
        needed = devices_needed(chosen + [o for many in specials.values() for o in many])
        if wheel:
            needed.add("mouse")   # whatever else the grabbed mouse sends goes out here
        if keys:
            needed.add("keyboard")   # likewise the other keys of a grabbed keyboard
        if analogs or any(region.type != "button" for region in regions):
            needed.add("gamepad")
        # every source is looked up before a virtual device is made: a failure then changes nothing in /dev/input, whose
        # changes would make the daemon try again at once, over and over
        wheel_source = self.finder(self.device.wheel.source_device) if wheel else None
        touch_source = self.finder(self.device.touchscreen.name, ABS_MT_POSITION_X) if regions or self.exclusive else None
        key_sources = {name: self.finder(name) for name in keys}
        analog_source = self.hidraw(self.device.analog) if analogs or converted else None
        try:
            self.virtual.ensure(needed)
            if wheel:
                self._grab_wheel(wheel_source, wheel)
            if regions or self.exclusive:
                self._grab_touch(touch_source, regions, grab=self.exclusive or not self.touch_off)
            for name, mapping in keys.items():
                self._grab_keys(key_sources[name], name, mapping)
            if analog_source:
                self._grab_analog(analog_source, analogs, converted)
        except OSError:
            if analog_source and self.mapper is None:      # no reader took it over
                analog_source.close()
            self.close()
            raise
        self.specials = specials
        self.current = wanted

    def special(self, name: str, pressed: bool) -> None:
        """A body button was pressed or let go whose output the daemon does."""
        if name.startswith(outputs.layer_signal("")):
            self.on_layer(name.removeprefix(outputs.layer_signal("")), pressed)
            return
        chosen = self.specials.get(name)
        if chosen is None:
            return
        try:
            self.emitter.send(chosen, pressed)
        except OSError as error:      # the devices are being made anew
            log.warning("special operation %s failed: %s", name, error)

    # ---- the app's own functions

    def _ask(self, key: str) -> None:
        """Runs in a thread of its own: the caller may be a reading thread that the function ends."""
        if not self.closing:
            threading.Thread(target=self.run_app, args=(key,), name="app function", daemon=True).start()

    def run_app(self, key: str) -> None:
        try:
            if key in ("NEXT_PROFILE", "PREV_PROFILE"):
                self.on_profile(1 if key == "NEXT_PROFILE" else -1)
                return
            with self.lock:
                if self.profile is None:
                    return
                if key == "TOUCH_TOGGLE":
                    self.touch_off = not self.touch_off
                    self._apply(self.profile, self.settings)
                    log.info("touch %s", "off" if self.touch_off else "on")
                elif key == "OVERLAY_TOGGLE":
                    self.overlay_hidden = not self.overlay_hidden
                self.on_view(self.touch_off, self.overlay_hidden)
        except Exception:      # the daemon keeps running
            log.exception("app function %s failed", key)

    def healthy(self) -> bool:
        if self.device.touchscreen and self.exclusive != (self.settings.touch_panel.enabled and self.panel_possible()):
            return False      # a monitor came or went: the touchscreen is to be grabbed, or let go
        return all(grabber.alive for grabber in self.grabbers)

    # ----

    def close(self) -> None:
        self.closing = True      # letting go of everything is not the user asking for anything
        try:
            self._close()
        finally:
            self.closing = False

    def _close(self) -> None:
        self.specials = {}
        for grabber in self.grabbers:
            grabber.close()
        self.grabbers = []
        if self.wheel:
            self.wheel.close()
            self.wheel = None
        if self.engine:
            self.engine.up_all()
            self.engine = None
        if self.mapper:
            self.mapper.stop()
            self.mapper = None
        self.emitter.release_all()
        self.virtual.ensure(set())
        self.current = None
        self.on_touch([], False)
        self.on_values({})

    def _grab_touch(self, source, regions: list, grab: bool = True) -> None:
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

        engine = TouchEngine(regions, press, release, analog_out)
        tracker = SlotTracker(engine, limits_x.max, limits_y.max, self.device.touchscreen.rotation)
        dropped = [False]

        def handle(event) -> None:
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

        self.engine = engine
        self.grabbers.append(self.grabber(source, handle, lost, grab=grab))
        log.info("touchscreen %s (%d regions)", "grabbed" if grab else "read along", len(regions))

    def _grab_analog(self, source, analogs, converted) -> None:
        mapper = analog.AnalogMapper(analogs, converted, self.virtual.analog, self.emitter.send)
        spec = self.device.analog

        def handle(report: bytes) -> None:
            mapper.feed(analog.decode(report, spec))

        self.mapper = mapper
        self.grabbers.append(self.grabber(source, handle, lambda: self.on_lost(), grab=False))
        log.info("analog inputs read (%d mapped, %d as buttons)", len(analogs), len(converted))

    def _grab_keys(self, source, name: str, mapping: dict[int, list[Output]]) -> None:
        virtual, emitter = self.virtual, self.emitter
        held: set[int] = set()

        def handle(event) -> None:
            if event.type == outputs.EV_KEY:
                chosen = mapping.get(event.code)
                if chosen is None:
                    virtual.relay(event.code, event.value)
                elif event.value == 1:
                    held.add(event.code)
                    emitter.send(chosen, True)
                elif event.value == 0 and event.code in held:     # 2 is the key repeating: the output stays held
                    held.discard(event.code)
                    emitter.send(chosen, False)
            elif event.type == EV_SYN and event.code == SYN_REPORT:
                virtual.sync("keyboard")

        self.grabbers.append(self.grabber(source, handle, lambda: self.on_lost()))
        log.info("%s grabbed (%d buttons)", name, len(mapping))

    def _grab_wheel(self, source, mapping) -> None:
        wheel = Wheel(mapping, self.emitter, self.device.wheel.up_value)
        virtual = self.virtual

        def handle(event) -> None:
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
                    virtual.key("mouse", event.code, bool(event.value))
            elif event.type == EV_SYN and event.code == SYN_REPORT:
                virtual.sync("mouse")

        self.wheel = wheel
        self.grabbers.append(self.grabber(source, handle, lambda: self.on_lost()))
        log.info("wheel grabbed")
