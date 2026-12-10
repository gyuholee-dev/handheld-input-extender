# SPDX-License-Identifier: GPL-3.0-only
"""Touch points to region presses. Pure rules:

  - a finger that comes down in a region holds that region until it is lifted, wherever it slides
  - fingers are independent; a region (or output) is released when the last finger on it lifts
  - a finger that comes down outside every region does nothing - unless a page is there to have it (an extension's)
  - a page region passes its fingers on (any number of them), each at its place, until it is lifted
  - a stick or a slider has one finger at most: the one that came down on it. It follows that finger wherever it slides (the
    value stops at the edge) and goes back to nothing when the finger lifts. A second finger on it does nothing
"""
from __future__ import annotations

import logging
from types import SimpleNamespace
from typing import Callable

from app.schemas import AnyRegion
from app.services.analog import scale

log = logging.getLogger(__name__)


def to_screen(u: float, v: float, rotation: int) -> tuple[float, float]:
    """From the touch panel's axes (as fractions) to the picture's."""
    return {0: (u, v), 90: (1 - v, u), 180: (1 - u, 1 - v), 270: (v, 1 - u)}[rotation]


def contains(region: AnyRegion, x: float, y: float) -> bool:
    """A stick is the circle (the ellipse) in its rectangle, the rest the rectangle."""
    if region.type == "stick":
        return ((x - region.x - region.w / 2) / (region.w / 2)) ** 2 + ((y - region.y - region.h / 2) / (region.h / 2)) ** 2 <= 1
    return region.x <= x < region.x + region.w and region.y <= y < region.y + region.h


def region_at(regions: list[AnyRegion], x: float, y: float) -> AnyRegion | None:
    return next((r for r in regions if contains(r, x, y)), None)


def analog_value(region: AnyRegion, x: float, y: float) -> tuple[float, float] | float:
    """What a finger at (x, y) makes of a stick (x, y from -1 to 1, up and left negative) or a slider (0 to 1)."""
    if region.type == "stick":
        sent = scale(((x - region.x - region.w / 2) / (region.w / 2), (y - region.y - region.h / 2) / (region.h / 2)), region.sensitivity)
        return (round(sent[0], 3), round(sent[1], 3))      # three digits: a finger does not hold still any better
    along = 1 - (y - region.y) / region.h if region.orientation == "vertical" else (x - region.x) / region.w
    return round(scale(max(0.0, min(1.0, along)), region.sensitivity), 3)


def at_rest(region: AnyRegion) -> tuple[float, float] | float:
    return (0.0, 0.0) if region.type == "stick" else 0.0


def side_of(region: AnyRegion) -> str:
    """Which motor a touch on this region uses."""
    if region.x + region.w <= 0.5:
        return "left"
    return "right" if region.x >= 0.5 else "both"


ANALOG = ("stick", "slider")
ELSEWHERE = SimpleNamespace(id="", type="page")      # all of the screen that no region takes, while a page has it


class TouchEngine:
    def __init__(self, regions: list[AnyRegion], press: Callable[[AnyRegion], None], release: Callable[[AnyRegion], None],
                 analog: Callable[[AnyRegion, tuple[float, float] | float], None] = lambda region, value: None,
                 page: Callable[[list[tuple[int, float, float]]], None] = lambda fingers: None,
                 elsewhere: Callable[[], bool] = lambda: False):
        self.regions = regions
        self.press = press
        self.release = release
        self.analog = analog
        self.page = page
        self.elsewhere = elsewhere
        self.on_page: dict[int, tuple[float, float]] = {}      # slot -> where it is, of the fingers the page has
        self.fingers: dict[int, AnyRegion | None] = {}     # slot -> the region it holds
        self.count: dict[str, int] = {}                    # region id -> fingers on it
        self.values: dict[str, tuple[float, float] | float] = {}      # sticks and sliders in use -> what they send

    def down(self, slot: int, x: float, y: float) -> None:
        if slot in self.fingers:
            self.up(slot)
        region = region_at(self.regions, x, y) or (ELSEWHERE if self.elsewhere() else None)
        if region and region.type in ANALOG and region.id in self.count:      # its finger is another one
            log.debug("finger %d on %s is ignored: it is held by another", slot, region.id)
            region = None
        self.fingers[slot] = region
        log.debug("finger %d down at (%.3f, %.3f): %s", slot, x, y, region.id if region else "no region")
        if region:
            self.count[region.id] = self.count.get(region.id, 0) + 1
            if region.type in ANALOG:
                self._set(region, analog_value(region, x, y))
            elif region.type == "page":
                self._pass_on(slot, (x, y))
            elif self.count[region.id] == 1:
                self.press(region)

    def move(self, slot: int, x: float, y: float) -> None:
        region = self.fingers.get(slot)
        if region and region.type in ANALOG:
            self._set(region, analog_value(region, x, y))
        elif region and region.type == "page":
            self._pass_on(slot, (x, y))

    def _pass_on(self, slot: int, at: tuple[float, float] | None) -> None:
        """The page is told all its fingers each time: who came, moved or left follows from that."""
        if at is None:
            self.on_page.pop(slot, None)
        else:
            self.on_page[slot] = (round(at[0], 4), round(at[1], 4))
        self.page([(slot, x, y) for slot, (x, y) in sorted(self.on_page.items())])

    def _set(self, region: AnyRegion, value: tuple[float, float] | float) -> None:
        if self.values.get(region.id) != value:
            self.values[region.id] = value
            self.analog(region, value)

    def up(self, slot: int) -> None:
        region = self.fingers.pop(slot, None)
        log.debug("finger %d up: %s", slot, region.id if region else "no region")
        if region and region.type == "page":
            self._pass_on(slot, None)
        if region:
            self.count[region.id] -= 1
            if not self.count[region.id]:
                del self.count[region.id]
                if region.type == "button":
                    self.release(region)
                elif region.type in ANALOG:
                    del self.values[region.id]
                    self.analog(region, at_rest(region))

    def up_all(self) -> None:
        for slot in list(self.fingers):
            self.up(slot)

    @property
    def pressed(self) -> list[str]:
        return sorted(region for region in self.count if region)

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
        self.moved: set[int] = set()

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
        self.moved.add(self.slot)

    def y(self, value: int) -> None:
        self.position.setdefault(self.slot, [0, 0])[1] = value
        self.moved.add(self.slot)

    def sync(self) -> None:
        for slot in self.left:
            self.engine.up(slot)
        for slot in self.arrived:
            x, y = self.position.get(slot, [0, 0])
            self.engine.down(slot, *to_screen(x / self.max_x, y / self.max_y, self.rotation))
        for slot in self.moved - self.arrived - self.left:
            x, y = self.position.get(slot, [0, 0])
            self.engine.move(slot, *to_screen(x / self.max_x, y / self.max_y, self.rotation))
        self.left.clear()
        self.arrived.clear()
        self.moved.clear()

    def reset(self) -> None:
        """Events were lost: let go of everything."""
        self.arrived.clear()
        self.left.clear()
        self.moved.clear()
        self.engine.up_all()
