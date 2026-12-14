# SPDX-License-Identifier: GPL-3.0-only
"""What the daemon reads itself: touch regions, the wheel and the buttons InputPlumber does not handle. The real devices
are grabbed only when the profile needs them, and what the mappings say goes to the virtual devices and to InputPlumber's
controller. Also does the special operations that body buttons ask for by signal, and the app's own functions.

While touch is switched off the touchscreen is not grabbed, only read along for the regions that switch it on again.

Each source (touchscreen, wheel, a keyboard, sticks and triggers) is a part of its own. When what it does changes, its
mapping is replaced while it keeps being read (a device is opened or let go only when it starts or stops being wanted), so
that no input waits and nothing of it reaches the system meanwhile. For the same reason what any layer of the profile reads
or sends to is kept while the profile is in use: where the layer in use maps nothing, the input is passed on as it is."""
from __future__ import annotations

import contextlib
import json
import logging
import threading
from typing import Callable, NamedTuple

from app import outputs
from app.devicedef import Device
from app.schemas import Output, Profile, Region, Settings
from app.services import session
from app.services.emitter import Emitter, devices_needed
from app.services import analog
from app.services.grabbers import Grabber, find
from app.services.haptics import Haptics
from app.services.inputplumber import PadEvents
from app.services.touch import ANALOG, SlotTracker, TouchEngine, side_of
from app.services.virtualdev import REL_HWHEEL, VirtualDevices
from app.services.wheel import Wheel

log = logging.getLogger(__name__)

EV_SYN, SYN_REPORT, SYN_DROPPED = 0, 0, 3
ABS_MT_SLOT, ABS_MT_POSITION_X, ABS_MT_POSITION_Y, ABS_MT_TRACKING_ID = 47, 53, 54, 57
REL_WHEEL_HI_RES = 11


class Part(NamedTuple):
    """One source being read."""

    signature: str                      # what it was set up to do
    grabber: object
    release: Callable[[], None]         # lets go of what it holds down
    change: Callable                    # another mapping, with the arguments it was started with


KEYBOARD_BUTTON = "North"      # X: opens Steam's on-screen keyboard while the buttons work the app, whatever its layout says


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
        self.parts: dict[str, Part] = {}
        self.held: dict[str, list[Output]] = {}         # signals held now -> what was pressed for them
        self.specials: dict[str, list[Output]] = {}     # signals of body buttons the profile in use may send -> what they do
        self.on_lost = lambda: None     # a grabbed device went away
        self.on_profile = lambda step: None                 # "next / previous profile"
        self.on_layer = lambda layer, pressed: None         # the button of a layer
        self.on_capture = lambda source, pressed: None      # a button, while a screen waits for one
        self.on_control = lambda source, pressed: None      # a button, while they work the app
        self.on_keyboard = session.open_steam_keyboard
        self.on_view = lambda touch_off, hidden: None       # what the overlay may show
        self.on_values = lambda values: None                # what the sticks and sliders of the screen send
        self.on_page = lambda fingers: None                 # the fingers the page of the built-in panel has
        self.page_open = False                              # a page of an extension is there: what no region takes is its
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
        states = profile.states()
        specials, keys = self._buttons(profile.buttons)
        every = [self._buttons(state.buttons) for state in states]
        for _, also in every:
            for name in also:
                keys.setdefault(name, {})      # read for another layer: everything is passed on here
        wheel_read = bool(self.device.wheel) and any(state.wheel for state in states)
        analog_read = bool(self.device.analog) and any(state.takes() for state in states)
        analogs = profile.analog_sources() if self.device.analog else {}
        converted = profile.analog_buttons if self.device.analog else {}
        dump = lambda chosen: [o.model_dump() for o in chosen]
        sign = lambda value: json.dumps(value, sort_keys=True)

        # part -> (what it is to do, how its source is found, how reading it starts, with what)
        wanted: dict[str, tuple[str, Callable, Callable, tuple]] = {}
        if wheel_read:
            wanted["wheel"] = (sign({k: dump(v) for k, v in wheel.items()}), lambda: self.finder(self.device.wheel.source_device),
                               self._grab_wheel, (wheel,))
        if regions or self.exclusive:
            grab = self.exclusive or not self.touch_off
            wanted["touch"] = (sign([[r.model_dump() for r in regions], grab]),
                               lambda: self.finder(self.device.touchscreen.name, ABS_MT_POSITION_X), self._grab_touch, (regions, grab))
        for name, mapping in keys.items():
            wanted[f"keys {name}"] = (sign({code: dump(o) for code, o in mapping.items()}), lambda name=name: self.finder(name),
                                      self._grab_keys, (name, mapping))
        if analog_read:
            wanted["analog"] = (sign([{k: v.model_dump() for k, v in analogs.items()}, {k: v.model_dump() for k, v in converted.items()}]),
                                lambda: self.hidraw(self.device.analog), self._grab_analog, (analogs, converted))

        chosen = [o for region in regions if region.type == "button" for o in region.outputs]
        for state, (also_specials, also_keys) in zip(states, every):
            chosen += [o for v in state.wheel.values() for o in v] + [o for c in state.analog_buttons.values() for v in c.outputs.values() for o in v] \
                + [o for m in also_keys.values() for v in m.values() for o in v] + [o for many in also_specials.values() for o in many]
        needed = devices_needed(chosen)
        if wheel_read:
            needed.add("mouse")   # whatever else the grabbed mouse sends goes out here
        if keys:
            needed.add("keyboard")   # likewise the other keys of a grabbed keyboard
        if analog_read or any(region.type in ANALOG for region in regions):
            needed.add("gamepad")

        dead = [name for name, part in self.parts.items() if not part.grabber.alive]
        unwanted = [name for name in self.parts if name not in wanted and name not in dead]
        with self._quiet():
            for name in dead:
                self._drop(name)
            for signal, pressed in list(self.held.items()):
                if specials.get(signal) != pressed and self.held.pop(signal, None) is not None:      # (it may just have been let go)
                    self.emitter.send(pressed, False)

        # every source is looked up before a virtual device is made: a failure then changes nothing in /dev/input, whose
        # changes would make the daemon try again at once, over and over
        sources: dict[str, object] = {}
        try:
            for name, (_, find_source, _start, _args) in wanted.items():
                if name not in self.parts:
                    sources[name] = find_source()
            self.virtual.ensure(needed)
            with self._quiet():
                for name, (signature, _, _start, args) in wanted.items():
                    part = self.parts.get(name)
                    if part and part.signature != signature:
                        part.change(*args)
                        self.parts[name] = part._replace(signature=signature)
            for name, (signature, _, start, args) in wanted.items():
                if name in sources:
                    grabber, release, change = start(sources[name], *args)
                    del sources[name]
                    self.parts[name] = Part(signature, grabber, release, change)
            with self._quiet():      # last: letting go of a device takes a moment, which the others do not wait for
                for name in unwanted:
                    self._drop(name)
        except OSError:
            if "analog" in sources:      # no reader took it over; the other sources close themselves
                sources["analog"].close()
            self.close()
            raise
        self.specials = specials

    def _buttons(self, buttons: dict[str, list[Output]]):
        """The body buttons the daemon does something for: signal -> outputs (what InputPlumber leaves to the daemon: all of an
        input with several, else those it cannot do), and keys it reads itself: device name -> key code -> outputs."""
        specials: dict[str, list[Output]] = {}
        keys: dict[str, dict[int, list[Output]]] = {}
        for source, chosen in buttons.items():
            button = self.device.button(source)
            if button and button.key:
                keys.setdefault(button.key.device, {})[button.key.code] = chosen
            elif len(chosen) > 1:
                specials[outputs.many_signal(source)] = chosen
            elif (signal := outputs.signal_of(chosen[0].type, chosen[0].key, chosen[0].value)):
                specials[signal] = chosen
        return specials, keys

    def special(self, name: str, pressed: bool) -> None:
        """A body button was pressed or let go whose output the daemon does."""
        if name.startswith(outputs.CAPTURE_SIGNAL):
            self.on_capture(name.removeprefix(outputs.CAPTURE_SIGNAL), pressed)
            return
        if name.startswith(outputs.CONTROL_SIGNAL):
            source = name.removeprefix(outputs.CONTROL_SIGNAL)
            if source != KEYBOARD_BUTTON:
                self.on_control(source, pressed)
            elif not pressed:
                # When it is let go: the keyboard takes the controller over to Steam, and a button still down then reaches Steam
                # too, whose layout may close the keyboard with it again.
                self.on_keyboard()
            return
        if name.startswith(outputs.layer_signal("")):
            self.on_layer(name.removeprefix(outputs.layer_signal("")), pressed)
            return
        chosen = self.specials.get(name) if pressed else self.held.pop(name, None)      # let go of what was pressed
        if chosen is None:
            return
        if pressed:
            self.held[name] = chosen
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
            if key == "KEYBOARD":
                self.on_keyboard()
                return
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
        return all(part.grabber.alive for part in self.parts.values())

    # ----

    @contextlib.contextmanager
    def _quiet(self):
        """Letting go because of a change here is not the user asking for an app function."""
        before, self.closing = self.closing, True
        try:
            yield
        finally:
            self.closing = before

    def close(self) -> None:
        with self._quiet():
            self._close()

    def _drop(self, name: str) -> None:
        part = self.parts.pop(name)
        part.grabber.close()      # first: nothing more is read
        part.release()

    def _close(self) -> None:
        self.specials = {}
        self.held = {}
        for name in list(self.parts):
            self._drop(name)
        self.emitter.release_all()
        self.virtual.ensure(set())
        self.on_touch([], False)
        self.on_values({})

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
