# SPDX-License-Identifier: GPL-3.0-only
"""A transparent window that gamescope draws over the game (atom GAMESCOPE_EXTERNAL_OVERLAY). Linux only."""
from __future__ import annotations

from Xlib import X, Xatom, display

from app.overlay.model import Box
from app.overlay.render import draw_box, premultiplied_bgra

CHUNK = 200_000      # bytes of picture per request: an X request is limited in size


class OverlayWindow:
    def __init__(self, name: str | None = None):
        self.display = display.Display(name)
        screen = self.display.screen()
        self.width, self.height = screen.width_in_pixels, screen.height_in_pixels
        visual = next(v.visual_id for depth in screen.allowed_depths if depth.depth == 32 for v in depth.visuals)
        colormap = screen.root.create_colormap(visual, X.AllocNone)
        self.window = screen.root.create_window(0, 0, self.width, self.height, 0, 32, X.InputOutput, visual,
                                                background_pixel=0, border_pixel=0, colormap=colormap,
                                                override_redirect=True, event_mask=X.ExposureMask)
        atom = self.display.intern_atom("GAMESCOPE_EXTERNAL_OVERLAY")
        self.window.change_property(atom, Xatom.CARDINAL, 32, [1])
        self.window.set_wm_name("Handheld Input Extender overlay")
        self.window.map()
        self.gc = self.window.create_gc()
        self.drawn: dict[str, tuple] = {}         # region id -> (what was drawn, its rectangle)

    def show(self, boxes: list[Box], color: str, opacity: float, labels: bool) -> None:
        wanted = {}
        for box in boxes:
            rect = (round(box.x * self.width), round(box.y * self.height), max(1, round(box.w * self.width)), max(1, round(box.h * self.height)))
            wanted[box.id] = ((box, color, opacity, labels), rect)
        gone = [identifier for identifier, (_, rect) in self.drawn.items()
                if identifier not in wanted or wanted[identifier][1] != rect]
        for identifier in gone:
            self._erase(self.drawn.pop(identifier)[1])
        if gone:      # what stays may have overlapped what was erased
            self.redraw()
        for identifier, (what, rect) in wanted.items():
            if self.drawn.get(identifier) != (what, rect):
                self._put(what[0], rect, color, opacity, labels)
                self.drawn[identifier] = (what, rect)
        self.display.flush()

    def _put(self, box: Box, rect: tuple[int, int, int, int], color: str, opacity: float, labels: bool) -> None:
        self._image(rect, premultiplied_bgra(draw_box(box, rect[2], rect[3], color, opacity, labels)))

    def _erase(self, rect: tuple[int, int, int, int]) -> None:
        self._image(rect, bytes(rect[2] * rect[3] * 4))      # transparent pixels

    def _image(self, rect: tuple[int, int, int, int], data: bytes) -> None:
        x, y, width, height = rect
        rows = max(1, CHUNK // (width * 4))
        for top in range(0, height, rows):
            part = min(rows, height - top)
            self.window.put_image(self.gc, x, y + top, width, part, X.ZPixmap, 32, 0, data[top * width * 4:(top + part) * width * 4])

    def redraw(self) -> None:
        """Everything is drawn again at the next show(). Where it was drawn is remembered, so that it can be erased."""
        self.drawn = {identifier: (None, rect) for identifier, (_, rect) in self.drawn.items()}

    def exposed(self) -> bool:
        seen = False
        while self.display.pending_events():
            seen = self.display.next_event().type == X.Expose or seen
        return seen

    def close(self) -> None:
        self.window.destroy()
        self.display.close()
