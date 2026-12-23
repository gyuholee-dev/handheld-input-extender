# SPDX-License-Identifier: GPL-3.0-only
"""The data that is stored and sent over the API: profiles and settings.

A profile holds mappings (body buttons, the wheel, analog inputs), touch regions, and layers that change the mappings while
a body button is held. Every digital input has a list of outputs, all sent together (not a macro: no order, no gaps).
Profiles written before lists, region kinds and layers existed are read as they were: see Mappings.legacy and
ProfileBody.legacy.
"""
from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, PrivateAttr, model_validator

from app import outputs

PASSTHROUGH_ID = "passthrough"
CAPTURE_ID = "capture"      # in effect while a screen waits for a button to be pressed; never stored
CONTROL_ID = "control"      # in effect while the device's own app is worked with the controller; never stored
# regions touching each other share an edge; this much overlap is rounding, not a second region on the same spot
OVERLAP_TOLERANCE = 1e-6
MAX_OUTPUTS = 8       # outputs of one input
MAX_LAYERS = 8
ID_PATTERN = r"^[a-z0-9-]{1,40}$"

# the trigger as a button of the first version -> the output that meant "as it is"
TRIGGER_BUTTONS = {"LeftTrigger": "LT", "RightTrigger": "RT"}

Stick = Literal["LeftStick", "RightStick"]
Trigger = Literal["LeftTrigger", "RightTrigger"]
AnalogName = Literal["LeftStick", "RightStick", "LeftTrigger", "RightTrigger"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Output(Strict):
    """One output. value is how far a stick direction or a trigger is pushed (0.05 to 1, absent = all the way)."""

    type: Literal["gamepad", "keyboard", "mouse", "system", "app", "none"]
    key: str | None = None
    value: float | None = Field(default=None, ge=0.05, le=1)

    @model_validator(mode="after")
    def known(self) -> "Output":
        if not outputs.is_known(self.type, self.key):
            raise ValueError(f"unknown output: {self.type}/{self.key}")
        if self.value == 1:
            self.value = None
        if self.value is not None and not outputs.can_have_value(self.type, self.key):
            raise ValueError(f"{self.type}/{self.key} cannot be pushed part of the way")
        return self


def _distinct(chosen: list[Output]) -> list[Output]:
    keys = [(output.type, output.key) for output in chosen]
    if len(keys) != len(set(keys)):
        raise ValueError("the same output is listed twice")
    if len(chosen) > 1 and any(output.type == "none" for output in chosen):
        raise ValueError('"none" cannot be combined with other outputs')
    return chosen


# what one input sends: at least one output, none of them twice
Outputs = Annotated[list[Output], Field(min_length=1, max_length=MAX_OUTPUTS), AfterValidator(_distinct)]


def _listed(value: Any) -> Any:
    return value if isinstance(value, list) else [value]


# where one direction of a stick goes, when not to the same direction of its `output`: a trigger, a direction of a stick, nowhere
Direction = Literal["up", "down", "left", "right"]
DirectionTarget = Literal["none", "LeftTrigger", "RightTrigger", "LeftStick:up", "LeftStick:down", "LeftStick:left", "LeftStick:right",
                          "RightStick:up", "RightStick:down", "RightStick:left", "RightStick:right"]


class Analog(Strict):
    """An analog input (a stick or a trigger) sent to an analog output of the same kind. Each direction of a stick can also be
    sent elsewhere by itself (`directions`), how far it is pushed staying what is sent.

    sensitivity is the factor the deflection is multiplied by, the result held within the range of the output. The daemon
    does every analog mapping: the input's own value is taken out of InputPlumber's profile and sent again from here. So is
    the output's own input: LeftStick going to RightStick leaves the right stick itself sending nothing, unless it is mapped.
    """

    output: AnalogName
    sensitivity: float = Field(default=1.0, ge=0.1, le=4.0)
    directions: dict[Direction, DirectionTarget] = Field(default_factory=dict)

    def targets(self) -> set[str]:
        """The analog outputs something of this input goes to."""
        elsewhere = {target.partition(":")[0] for target in self.directions.values() if target != "none"}
        return ({self.output} if len(self.directions) < 4 else set()) | elsewhere


class AnalogButtons(Strict):
    """An analog input used as buttons: a stick has a button for each direction, a trigger one for being pulled. A button is
    held while the deflection is past `threshold` (a share of the full range). The daemon does it; the input's own analog
    value goes nowhere unless `analogs` maps it as well."""

    threshold: float = Field(default=0.5, ge=0.05, le=0.95)
    outputs: dict[Literal["up", "down", "left", "right", "pull"], Outputs] = Field(min_length=1)


class Mappings(Strict):
    """What the inputs of the device are mapped to. A profile has these, and so has each of its layers."""

    buttons: dict[str, Outputs] = Field(default_factory=dict)
    wheel: dict[Literal["up", "down", "click"], Outputs] = Field(default_factory=dict)
    analogs: dict[AnalogName, Analog] = Field(default_factory=dict)       # source -> where it goes
    analog_buttons: dict[AnalogName, AnalogButtons] = Field(default_factory=dict)

    @model_validator(mode="before")
    @classmethod
    def legacy(cls, data: Any) -> Any:
        """One output per input was stored as the output itself. A trigger pressed as a button was a button of its own: now it
        is the trigger being pulled, and a trigger that was only passed on as it is has no mapping."""
        if not isinstance(data, dict):
            return data
        data = dict(data)
        for field in ("buttons", "wheel"):
            if isinstance(data.get(field), dict):
                data[field] = {source: _listed(value) for source, value in data[field].items()}
        if isinstance(data.get("buttons"), dict):
            buttons = dict(data["buttons"])
            converted = dict(data.get("analog_buttons") or {})
            for source, as_is in TRIGGER_BUTTONS.items():
                chosen = buttons.pop(source, None)
                if chosen is None or source in converted:
                    continue
                if [(o.type, o.key) if isinstance(o, Output) else (o.get("type"), o.get("key")) for o in chosen] != [("gamepad", as_is)]:
                    converted[source] = {"outputs": {"pull": chosen}}
            data["buttons"] = buttons
            if converted:
                data["analog_buttons"] = converted
        return data

    def takes(self) -> set[str]:
        """The sticks and triggers whose own value does not simply reach the game."""
        return set(self.analogs) | {name for analog in self.analogs.values() for name in analog.targets()} | set(self.analog_buttons)

    def analog_sources(self) -> dict[str, "Analog"]:
        """The analog inputs the daemon sends on: those mapped, and each whose output a direction of a stick goes to. The latter
        goes on as it is, and what comes from the stick is put on top of it."""
        added = {target.partition(":")[0] for analog in self.analogs.values() for target in analog.directions.values() if target != "none"}
        return {**{name: Analog(output=name) for name in sorted(added - set(self.analogs) - set(self.analog_buttons))}, **self.analogs}

    @model_validator(mode="after")
    def analogs_match(self) -> "Mappings":
        for source, analog in self.analogs.items():
            if analog.directions and outputs.ANALOG[source] != "stick":
                raise ValueError(f"{source} has no directions")
            if outputs.ANALOG[source] != outputs.ANALOG[analog.output]:
                raise ValueError(f"{source} cannot go to {analog.output}: a stick goes to a stick, a trigger to a trigger")
        for source, converted in self.analog_buttons.items():
            wanted = {"up", "down", "left", "right"} if outputs.ANALOG[source] == "stick" else {"pull"}
            if set(converted.outputs) - wanted:
                raise ValueError(f"{source} has buttons {sorted(wanted)}, not {sorted(set(converted.outputs) - wanted)}")
        targets = [analog.output for analog in self.analogs.values()]
        if len(targets) != len(set(targets)):
            raise ValueError("two analog inputs go to the same output")
        return self


class Layer(Mappings):
    """While the body button `hold` is held, these mappings are used over the profile's own. An input that the layer does
    not map keeps the profile's mapping. The button that holds a layer does nothing else."""

    id: str = Field(pattern=ID_PATTERN)
    name: str = Field(min_length=1, max_length=40)
    hold: str = Field(min_length=1, max_length=64)

    @model_validator(mode="after")
    def not_own_holder(self) -> "Layer":
        if self.hold in self.buttons:
            raise ValueError(f"layer {self.id} maps its own button {self.hold}")
        return self


class RegionBase(Strict):
    """A rectangle of the screen, in fractions of its width and height. What a touch there does depends on the kind."""

    id: str = Field(min_length=1, max_length=64)
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    w: float = Field(gt=0, le=1)
    h: float = Field(gt=0, le=1)
    label: str | None = Field(default=None, max_length=24)

    @model_validator(mode="after")
    def inside(self) -> "RegionBase":
        if self.x + self.w > 1 + OVERLAP_TOLERANCE or self.y + self.h > 1 + OVERLAP_TOLERANCE:
            raise ValueError(f"region {self.id} leaves the screen")
        return self

    def switches_touch(self) -> bool:
        """Whether touching it switches touch off and on: it stays while touch is off."""
        return False

    def overlaps(self, other: "RegionBase") -> bool:
        across = min(self.x + self.w, other.x + other.w) - max(self.x, other.x)
        down = min(self.y + self.h, other.y + other.h) - max(self.y, other.y)
        return across > OVERLAP_TOLERANCE and down > OVERLAP_TOLERANCE


class Region(RegionBase):
    """A button: its outputs are held as long as a finger is on it."""

    type: Literal["button"] = "button"
    outputs: Outputs

    @model_validator(mode="before")
    @classmethod
    def legacy(cls, data: Any) -> Any:
        if isinstance(data, dict) and "output" in data and "outputs" not in data:
            data = {**data, "outputs": _listed(data["output"])}
            del data["output"]
        return data

    def switches_touch(self) -> bool:
        return any((o.type, o.key) == ("app", "TOUCH_TOGGLE") for o in self.outputs)


class StickRegion(RegionBase):
    """A stick: the finger that came down on it moves the stick, the rest are ignored."""

    type: Literal["stick"]
    stick: Stick
    sensitivity: float = Field(default=1.0, ge=0.1, le=4.0)


class SliderRegion(RegionBase):
    """A trigger: the position of the finger that came down on it, along its length, is the value."""

    type: Literal["slider"]
    trigger: Trigger
    orientation: Literal["horizontal", "vertical"] = "vertical"
    sensitivity: float = Field(default=1.0, ge=0.1, le=4.0)


class PageRegion(RegionBase):
    """The page of the built-in panel gets the fingers that come down here, as touches of its own. Nothing goes to the game;
    where there is no panel (the game on the built-in screen) it does nothing."""

    type: Literal["page"]


# a new kind is a new class here, with a type of its own
AnyRegion = Annotated[Region | StickRegion | SliderRegion | PageRegion, Field(discriminator="type")]


class OverlayLook(Strict):
    color: str = Field(default="#5c8df6", pattern=r"^#[0-9a-fA-F]{6}$")
    opacity: float = Field(default=0.35, ge=0.05, le=1)
    labels: bool = True


class ProfileBody(Mappings):
    """Everything of a profile that a client edits. Only what differs from the original behaviour is stored."""

    name: str = Field(min_length=1, max_length=40)
    regions: list[AnyRegion] = Field(default_factory=list)
    layers: list[Layer] = Field(default_factory=list, max_length=MAX_LAYERS)
    overlay: OverlayLook = Field(default_factory=OverlayLook)

    @model_validator(mode="before")
    @classmethod
    def legacy_regions(cls, data: Any) -> Any:
        """Regions were all buttons and had no type."""
        if isinstance(data, dict) and isinstance(data.get("regions"), list):
            data = {**data, "regions": [{"type": "button", **region} if isinstance(region, dict) and "type" not in region else region
                                        for region in data["regions"]]}
        return data

    @model_validator(mode="after")
    def regions_apart(self) -> "ProfileBody":
        seen: list[RegionBase] = []
        for region in self.regions:
            for other in seen:
                if region.id == other.id:
                    raise ValueError(f"two regions have the id {region.id}")
                if region.overlaps(other):
                    raise ValueError(f"regions {other.id} and {region.id} overlap")
            seen.append(region)
        return self

    @model_validator(mode="after")
    def layers_apart(self) -> "ProfileBody":
        holders = [layer.hold for layer in self.layers]
        if len({layer.id for layer in self.layers}) != len(self.layers):
            raise ValueError("two layers have the same id")
        if len(set(holders)) != len(holders):
            raise ValueError("two layers are held by the same button")
        for holder in holders:
            if holder in self.buttons or any(holder in layer.buttons for layer in self.layers):
                raise ValueError(f"{holder} holds a layer and is mapped as well")
        return self


class Profile(ProfileBody):
    id: str = Field(pattern=ID_PATTERN)
    _states: tuple = PrivateAttr(default=())      # of a profile in effect: see states()

    @property
    def builtin(self) -> bool:
        return self.id == PASSTHROUGH_ID

    def in_effect(self, held: str | None = None) -> "Profile":
        """The mappings to use while the layer `held` is held (none: the profile's own). The layer's mappings are put over
        the profile's, input by input.

        A stick or trigger that the profile or any of its layers takes is the daemon's all the time: where nothing is mapped
        it goes on as it is. Handing it back and forth would put it to the middle at every change."""
        layer = next((layer for layer in self.layers if layer.id == held), None)
        merged = {field: {**getattr(self, field), **(getattr(layer, field) if layer else {})}
                  for field in ("buttons", "wheel", "analogs", "analog_buttons")}
        taken = {name for state in self.states() for name in state.takes()}
        passed_on = taken - Mappings.model_construct(**merged).takes()
        if layer is None and not passed_on:
            return self
        merged["analogs"].update({name: Analog(output=name) for name in sorted(passed_on)})
        effective = self.model_copy(update=merged)      # not validated again: a layer may use an output that the profile does too
        effective._states = self.states()
        return effective

    def states(self) -> tuple[Mappings, ...]:
        """The profile's own mappings and those of its layers, also when this is the profile with a layer put over it."""
        return self._states or (self, *self.layers)


def passthrough() -> Profile:
    """The built-in profile that changes nothing."""
    return Profile(id=PASSTHROUGH_ID, name="통과")


def capturing() -> Profile:
    """The buttons tell the daemon that they are pressed and reach nothing else (services/inputplumber.py)."""
    return Profile(id=CAPTURE_ID, name="지정 대기")


def controlling() -> Profile:
    """The buttons work the device's own app and reach nothing else, but those that open Steam's menus."""
    return Profile(id=CONTROL_ID, name="앱 조작")


class OverlaySettings(Strict):
    enabled: bool = True
    mode: Literal["always", "touch"] = "always"
    hide_delay_ms: int = Field(default=300, ge=0, le=60000)


class HapticsSettings(Strict):
    enabled: bool = True
    strength: Literal["low", "mid", "high"] = "mid"


class TouchPanelSettings(Strict):
    enabled: bool = False      # the built-in screen as a touch controller while an external monitor shows the game


class AppControlSettings(Strict):
    """The sticks while the buttons work the device's own app. The right one moves the pointer and the left one scrolls,
    the other way round with swap_sticks. The speeds are in percent of those tuned by hand."""

    pointer_speed: int = Field(default=100, ge=50, le=200)
    scroll_speed: int = Field(default=100, ge=50, le=200)
    swap_sticks: bool = False


class Settings(Strict):
    default_profile: str = PASSTHROUGH_ID
    overlay: OverlaySettings = Field(default_factory=OverlaySettings)
    haptics: HapticsSettings = Field(default_factory=HapticsSettings)
    touch_panel: TouchPanelSettings = Field(default_factory=TouchPanelSettings)
    app_control: AppControlSettings = Field(default_factory=AppControlSettings)
    freeze_game: bool = False  # the running game is stopped while the app is over it (game mode)
    game_profiles: dict[str, str] = Field(default_factory=dict)  # Steam app id -> profile id
