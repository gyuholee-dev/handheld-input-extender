# SPDX-License-Identifier: GPL-3.0-only
"""The data that is stored and sent over the API: profiles and settings."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app import outputs

PASSTHROUGH_ID = "passthrough"
WHEEL_INPUTS = ("up", "down", "click")
# regions touching each other share an edge; this much overlap is rounding, not a second region on the same spot
OVERLAP_TOLERANCE = 1e-6


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Output(Strict):
    type: Literal["gamepad", "keyboard", "mouse", "system", "none"]
    key: str | None = None

    @model_validator(mode="after")
    def known(self) -> "Output":
        if not outputs.is_known(self.type, self.key):
            raise ValueError(f"unknown output: {self.type}/{self.key}")
        return self


class Region(Strict):
    """A rectangle of the screen, in fractions of its width and height."""

    id: str = Field(min_length=1, max_length=64)
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    w: float = Field(gt=0, le=1)
    h: float = Field(gt=0, le=1)
    output: Output
    label: str | None = Field(default=None, max_length=24)

    @model_validator(mode="after")
    def inside(self) -> "Region":
        if self.x + self.w > 1 + OVERLAP_TOLERANCE or self.y + self.h > 1 + OVERLAP_TOLERANCE:
            raise ValueError(f"region {self.id} leaves the screen")
        return self

    def overlaps(self, other: "Region") -> bool:
        across = min(self.x + self.w, other.x + other.w) - max(self.x, other.x)
        down = min(self.y + self.h, other.y + other.h) - max(self.y, other.y)
        return across > OVERLAP_TOLERANCE and down > OVERLAP_TOLERANCE


class OverlayLook(Strict):
    color: str = Field(default="#5c8df6", pattern=r"^#[0-9a-fA-F]{6}$")
    opacity: float = Field(default=0.35, ge=0.05, le=1)
    labels: bool = True


class ProfileBody(Strict):
    """Everything of a profile that a client edits. Only what differs from the original behaviour is stored."""

    name: str = Field(min_length=1, max_length=40)
    buttons: dict[str, Output] = Field(default_factory=dict)
    wheel: dict[Literal["up", "down", "click"], Output] = Field(default_factory=dict)
    regions: list[Region] = Field(default_factory=list)
    overlay: OverlayLook = Field(default_factory=OverlayLook)

    @model_validator(mode="after")
    def buttons_can_send(self) -> "ProfileBody":
        for source, output in self.buttons.items():
            if (output.type, output.key) in outputs.NOT_FOR_BUTTONS:
                raise ValueError(f"button {source} cannot send {output.type}/{output.key}")
        return self

    @model_validator(mode="after")
    def regions_apart(self) -> "ProfileBody":
        seen: list[Region] = []
        for region in self.regions:
            for other in seen:
                if region.id == other.id:
                    raise ValueError(f"two regions have the id {region.id}")
                if region.overlaps(other):
                    raise ValueError(f"regions {other.id} and {region.id} overlap")
            seen.append(region)
        return self


class Profile(ProfileBody):
    id: str = Field(pattern=r"^[a-z0-9-]{1,40}$")

    @property
    def builtin(self) -> bool:
        return self.id == PASSTHROUGH_ID


def passthrough() -> Profile:
    """The built-in profile that changes nothing."""
    return Profile(id=PASSTHROUGH_ID, name="통과")


class OverlaySettings(Strict):
    enabled: bool = True
    mode: Literal["always", "touch"] = "always"
    hide_delay_ms: int = Field(default=2000, ge=0, le=60000)


class HapticsSettings(Strict):
    enabled: bool = True
    strength: Literal["low", "mid", "high"] = "mid"


class Settings(Strict):
    default_profile: str = PASSTHROUGH_ID
    overlay: OverlaySettings = Field(default_factory=OverlaySettings)
    haptics: HapticsSettings = Field(default_factory=HapticsSettings)
    game_profiles: dict[str, str] = Field(default_factory=dict)  # Steam app id -> profile id
