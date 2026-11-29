# SPDX-License-Identifier: GPL-3.0-only
"""Touch points to region presses. Pure rules:

  - a finger that comes down in a region holds that region until it is lifted, wherever it slides
  - fingers are independent; a region (or output) is released when the last finger on it lifts
  - a finger that comes down outside every region does nothing
"""
from __future__ import annotations

from typing import Callable

from app.schemas import Region


def to_screen(u: float, v: float, rotation: int) -> tuple[float, float]:
    """From the touch panel's axes (as fractions) to the picture's."""
    return {0: (u, v), 90: (1 - v, u), 180: (1 - u, 1 - v), 270: (v, 1 - u)}[rotation]


def region_at(regions: list[Region], x: float, y: float) -> Region | None:
    return next((r for r in regions if r.x <= x < r.x + r.w and r.y <= y < r.y + r.h), None)


def side_of(region: Region) -> str:
    """Which motor a touch on this region uses."""
    if region.x + region.w <= 0.5:
        return "left"
    return "right" if region.x >= 0.5 else "both"


class TouchEngine:
    def __init__(self, regions: list[Region], press: Callable[[Region], None], release: Callable[[Region], None]):
        self.regions = regions
        self.press = press
        self.release = release
        self.fingers: dict[int, Region | None] = {}     # slot -> the region it holds
        self.count: dict[str, int] = {}                 # region id -> fingers on it

    def down(self, slot: int, x: float, y: float) -> None:
        if slot in self.fingers:
            self.up(slot)
        region = region_at(self.regions, x, y)
        self.fingers[slot] = region
        if region:
            self.count[region.id] = self.count.get(region.id, 0) + 1
            if self.count[region.id] == 1:
                self.press(region)

    def up(self, slot: int) -> None:
        region = self.fingers.pop(slot, None)
        if region:
            self.count[region.id] -= 1
            if not self.count[region.id]:
                del self.count[region.id]
                self.release(region)

    def up_all(self) -> None:
        for slot in list(self.fingers):
            self.up(slot)

    @property
    def pressed(self) -> list[str]:
        return sorted(self.count)

    @property
    def touching(self) -> bool:
        return bool(self.fingers)


class SlotTracker:
    """Linux multi-touch (type B) events to down/up calls, committed at each SYN_REPORT. Positions are fractions."""

    def __init__(self, engine: TouchEngine, max_x: int, max_y: int, rotation: int = 0):
        self.engine = engine
        self.max_x, self.max_y, self.rotation = max_x, max_y, rotation
        self.slot = 0
        self.position: dict[int, list[int]] = {}
        self.arrived: set[int] = set()
        self.left: set[int] = set()

    def set_slot(self, slot: int) -> None:
        self.slot = slot

    def tracking(self, identifier: int) -> None:
        if identifier < 0:
            self.left.add(self.slot)
            self.arrived.discard(self.slot)
        else:
            self.arrived.add(self.slot)

    def x(self, value: int) -> None:
        self.position.setdefault(self.slot, [0, 0])[0] = value

    def y(self, value: int) -> None:
        self.position.setdefault(self.slot, [0, 0])[1] = value

    def sync(self) -> None:
        for slot in self.left:
            self.engine.up(slot)
        for slot in self.arrived:
            x, y = self.position.get(slot, [0, 0])
            self.engine.down(slot, *to_screen(x / self.max_x, y / self.max_y, self.rotation))
        self.left.clear()
        self.arrived.clear()

    def reset(self) -> None:
        """Events were lost: let go of everything."""
        self.arrived.clear()
        self.left.clear()
        self.engine.up_all()
